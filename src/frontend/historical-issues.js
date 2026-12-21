const {
  extractStoryPoints,
  formatStoryPoints,
} = require('./story-points');
const { extractTimeTracking } = require('./time-tracking');

const ISSUE_FIELDS = [
  'summary',
  'issuetype',
  'assignee',
  'project',
  'components',
  'labels',
  'status',
  'created',
  'updated',
  'resolutiondate',
  'timeoriginalestimate',
  'timespent',
  'timeestimate',
  'timetracking',
];

const DEFAULT_PAGE_SIZE = 20;
const MAX_RETRIEVED_ISSUES = 20;
const MAX_RETRY_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 100;

const escapeJqlValue = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

const getResponseError = (response, action) => {
  if (response.status === 401 || response.status === 403) {
    return `Jira denied permission to ${action}. Confirm you can browse the project and that the app has been upgraded with read:jira-work.`;
  }

  return `Jira could not ${action} (HTTP ${response.status}). Try again or check the Forge tunnel logs.`;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fetchWithRetry = async (request, path, options, maxRetries = MAX_RETRY_ATTEMPTS) => {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await request(path, options);

      if (
        (response.status === 429 || (response.status >= 500 && response.status < 600))
        && attempt < maxRetries
      ) {
        const retryAfter = response.headers?.get?.('Retry-After');
        const delay = retryAfter ? parseInt(retryAfter, 10) * 1000 : BASE_BACKOFF_MS * (2 ** attempt);
        await sleep(delay);
        continue;
      }

      return response;
    } catch (error) {
      if (attempt < maxRetries) {
        await sleep(BASE_BACKOFF_MS * (2 ** attempt));
        continue;
      }
      throw error;
    }
  }
  throw new Error('Request failed after maximum retry attempts');
};

const findStoryPointsField = async (projectId, request) => {
  const params = new URLSearchParams({
    type: 'custom',
    query: 'Story Point',
    maxResults: '50',
  });

  if (projectId) {
    params.set('projectIds', projectId);
  }

  const response = await fetchWithRetry(
    request,
    `/rest/api/3/field/search?${params.toString()}`,
    { headers: { Accept: 'application/json' } },
  );

  if (!response.ok) {
    return {
      field: null,
      warning: getResponseError(response, 'identify the Story Points field'),
    };
  }

  const payload = await response.json();
  const candidates = (payload.values ?? []).filter((field) => {
    const name = String(field.name ?? '').trim().toLowerCase();
    return name === 'story points' || name === 'story point estimate';
  });
  const exactMatches = candidates.filter(
    (field) => String(field.name ?? '').trim().toLowerCase() === 'story points',
  );
  const selected = exactMatches.length === 1
    ? exactMatches[0]
    : exactMatches.length === 0 && candidates.length === 1
      ? candidates[0]
      : null;

  return {
    field: selected ? { id: selected.id, name: selected.name } : null,
    warning: selected || candidates.length === 0
      ? null
      : 'More than one possible Story Points field was found, so no custom field ID was assumed.',
  };
};

const normalizeIssue = (issue, storyPointsFieldId) => {
  const fields = issue.fields ?? {};
  const storyPointsValue = extractStoryPoints(issue, storyPointsFieldId);
  const timeTracking = extractTimeTracking(fields);
  const components = Array.isArray(fields.components)
    ? fields.components.map((c) => c?.name).filter(Boolean)
    : [];
  const labels = Array.isArray(fields.labels)
    ? fields.labels.filter(Boolean)
    : [];

  return {
    key: issue.key,
    summary: fields.summary ?? 'Missing summary',
    issueType: fields.issuetype?.name ?? null,
    assigneeAccountId: fields.assignee?.accountId ?? null,
    assigneeDisplayName: fields.assignee?.displayName ?? null,
    status: fields.status?.name ?? 'Missing status',
    statusCategory: fields.status?.statusCategory?.key ?? null,
    projectKey: fields.project?.key ?? null,
    resolutiondate: fields.resolutiondate ?? null,
    components,
    labels,
    storyPointsValue,
    storyPoints: formatStoryPoints(storyPointsValue),
    ...timeTracking,
  };
};

const buildIssueDiagnostic = (issue, fieldId) => {
  const fields = issue.fields ?? {};
  const fieldExists = fieldId ? Object.prototype.hasOwnProperty.call(fields, fieldId) : false;
  const value = fieldId && fieldExists ? fields[fieldId] : null;
  const extracted = fieldId ? extractStoryPoints(issue, fieldId) : null;

  return {
    issueKey: issue.key ?? null,
    fieldExists,
    valueType: fieldId && fieldExists ? typeof value : 'undefined',
    rawValue: value,
    extractedValue: extracted,
  };
};

const retrieveSingleIssue = async ({ project, request, issueKey }) => {
  const fieldLookup = await findStoryPointsField(project.id, request);
  const fields = fieldLookup.field
    ? [...ISSUE_FIELDS, fieldLookup.field.id]
    : ISSUE_FIELDS;

  const encodedKey = encodeURIComponent(issueKey);
  const response = await fetchWithRetry(
    request,
    `/rest/api/3/issue/${encodedKey}?fields=${fields.join(',')}`,
    { headers: { Accept: 'application/json' } },
  );

  if (!response.ok) {
    throw new Error(getResponseError(response, 'retrieve current issue'));
  }

  const payload = await response.json();
  const issue = payload.issues ?? payload;
  const rawIssues = await mergeStoryPointsFromIssueEndpoint(
    [issue],
    fieldLookup.field?.id,
    request,
  );

  return {
    issue: rawIssues.length ? normalizeIssue(rawIssues[0], fieldLookup.field?.id) : null,
    storyPointsField: fieldLookup.field,
    diagnostic: {
      requestSucceeded: true,
      issuesCount: rawIssues.length,
      storyPointsFieldId: fieldLookup.field?.id ?? null,
      issueDiagnostics: rawIssues.map((issue) =>
        buildIssueDiagnostic(issue, fieldLookup.field?.id)),
    },
  };
};

const mergeStoryPointsFromIssueEndpoint = async (issues, fieldId, request) => {
  if (!fieldId) {
    return issues;
  }

  const missingFieldIssues = issues.filter((issue) => (
    !Object.prototype.hasOwnProperty.call(issue.fields ?? {}, fieldId)
    || issue.fields?.[fieldId] === null
    || issue.fields?.[fieldId] === undefined
  ));

  if (missingFieldIssues.length === 0) {
    return issues;
  }

  const encodedFieldId = encodeURIComponent(fieldId);
  const recovered = await Promise.all(missingFieldIssues.map(async (issue) => {
    const encodedKey = encodeURIComponent(issue.key);
    const response = await fetchWithRetry(
      request,
      `/rest/api/3/issue/${encodedKey}?fields=${encodedFieldId}`,
      { headers: { Accept: 'application/json' } },
    );

    if (!response.ok) {
      return null;
    }

    const payload = await response.json();
    const fallbackFields = payload.fields ?? {};

    if (!Object.prototype.hasOwnProperty.call(fallbackFields, fieldId)) {
      return null;
    }

    return {
      key: issue.key,
      value: fallbackFields[fieldId],
    };
  }));

  const recoveredByKey = new Map(
    recovered.filter(Boolean).map(({ key, value }) => [key, value]),
  );

  return issues.map((issue) => {
    if (!recoveredByKey.has(issue.key)) {
      return issue;
    }

    return {
      ...issue,
      fields: {
        ...(issue.fields ?? {}),
        [fieldId]: recoveredByKey.get(issue.key),
      },
    };
  });
};

const isCompletedIssue = (issue) => {
  const category = String(issue?.fields?.status?.statusCategory?.key ?? '').toLowerCase();
  const status = String(issue?.fields?.status?.name ?? '').toLowerCase();
  return category === 'done' || status === 'done';
};

const retrieveIssueSet = async ({ project, request, fields, jql, action }) => {
  const allIssues = [];
  const seenKeys = new Set();
  let nextPageToken = null;
  let totalAvailable = null;
  let pagesFetched = 0;
  let truncated = false;
  let isLastPage = false;

  while (true) {
    const remaining = MAX_RETRIEVED_ISSUES - allIssues.length;
    if (remaining <= 0) {
      truncated = true;
      break;
    }

    const searchBody = {
      jql,
      maxResults: Math.min(DEFAULT_PAGE_SIZE, remaining),
      fields,
    };

    if (nextPageToken) {
      searchBody.nextPageToken = nextPageToken;
    }

    const response = await fetchWithRetry(
      request,
      '/rest/api/3/search/jql',
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(searchBody),
      },
    );

    if (!response.ok) {
      throw new Error(getResponseError(response, action));
    }

    const payload = await response.json();
    if (totalAvailable === null && Number.isFinite(payload.total)) {
      totalAvailable = payload.total;
    }

    const pageIssues = payload.issues ?? [];
    pagesFetched++;
    isLastPage = payload.isLast === true;

    for (const issue of pageIssues) {
      if (!seenKeys.has(issue.key)) {
        seenKeys.add(issue.key);
        allIssues.push(issue);
      }
    }

    if (isLastPage || pageIssues.length === 0) {
      break;
    }

    if (!payload.nextPageToken || payload.nextPageToken === nextPageToken) {
      break;
    }

    nextPageToken = payload.nextPageToken;
  }

  if (totalAvailable === null) {
    totalAvailable = allIssues.length;
  }

  if (!isLastPage && allIssues.length >= MAX_RETRIEVED_ISSUES) {
    truncated = true;
  }

  return {
    issues: allIssues,
    pagesFetched,
    totalAvailable,
    truncated,
  };
};

const retrieveHistoricalIssues = async ({ project, request, includeCurrentWork = false }) => {
  const fieldLookup = await findStoryPointsField(project.id, request);
  const fields = fieldLookup.field
    ? [...ISSUE_FIELDS, fieldLookup.field.id]
    : ISSUE_FIELDS;

  const historicalJql = `project = ${escapeJqlValue(project.key)} AND statusCategory = Done ORDER BY updated DESC`;
  const historical = await retrieveIssueSet({
    project,
    request,
    fields,
    jql: historicalJql,
    action: 'retrieve completed issues',
  });

  const rawIssues = await mergeStoryPointsFromIssueEndpoint(
    historical.issues,
    fieldLookup.field?.id,
    request,
  );

  const issueDiagnostics = rawIssues.map((issue) =>
    buildIssueDiagnostic(issue, fieldLookup.field?.id),
  );

  let currentRawIssues = [];
  let current = {
    pagesFetched: 0,
    totalAvailable: 0,
    truncated: false,
  };
  if (includeCurrentWork) {
    const currentJql = `project = ${escapeJqlValue(project.key)} AND statusCategory != Done ORDER BY updated DESC`;
    current = await retrieveIssueSet({
      project,
      request,
      fields,
      jql: currentJql,
      action: 'retrieve current work issues',
    });
    currentRawIssues = current.issues.filter((issue) => !isCompletedIssue(issue));
    currentRawIssues = await mergeStoryPointsFromIssueEndpoint(
      currentRawIssues,
      fieldLookup.field?.id,
      request,
    );
  }

  return {
    issues: rawIssues.map((issue) => normalizeIssue(issue, fieldLookup.field?.id)),
    currentIssues: currentRawIssues.map((issue) => normalizeIssue(issue, fieldLookup.field?.id)),
    warning: fieldLookup.warning,
    storyPointsField: fieldLookup.field,
    diagnostic: {
      requestSucceeded: true,
      issuesCount: rawIssues.length,
      currentIssuesCount: currentRawIssues.length,
      storyPointsFieldId: fieldLookup.field?.id ?? null,
      pagesFetched: historical.pagesFetched,
      totalAvailable: historical.totalAvailable,
      truncated: historical.truncated,
      issueDiagnostics,
      current: {
        pagesFetched: current.pagesFetched,
        totalAvailable: current.totalAvailable,
        truncated: current.truncated,
        issueDiagnostics: currentRawIssues.map((issue) =>
          buildIssueDiagnostic(issue, fieldLookup.field?.id)),
      },
    },
  };
};

module.exports = {
  ISSUE_FIELDS,
  escapeJqlValue,
  findStoryPointsField,
  getResponseError,
  mergeStoryPointsFromIssueEndpoint,
  normalizeIssue,
  buildIssueDiagnostic,
  fetchWithRetry,
  isCompletedIssue,
  retrieveIssueSet,
  retrieveSingleIssue,
  DEFAULT_PAGE_SIZE,
  MAX_RETRIEVED_ISSUES,
  retrieveHistoricalIssues,
};
