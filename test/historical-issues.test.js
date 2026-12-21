const assert = require('node:assert/strict');
const test = require('node:test');

const {
  retrieveHistoricalIssues,
  retrieveSingleIssue,
  normalizeIssue,
} = require('../src/frontend/historical-issues');

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test('retrieves and normalizes historical issues with the discovered Story Points field', async () => {
  const requests = [];
  const request = async (path, options) => {
    requests.push({ path, options });

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({
      issues: [{
        key: 'SSP-23',
        fields: {
          summary: 'Historical story',
          issuetype: { name: 'Story' },
          assignee: { accountId: 'acct-alice', displayName: 'Alice' },
          status: { name: 'Done' },
          customfield_10016: 2,
          timeoriginalestimate: 14400,
          timespent: 18000,
          timeestimate: 0,
        },
      }],
    });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'SSP' },
    request,
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[1].path, '/rest/api/3/search/jql');
  assert.equal(requests[1].options.method, 'POST');
  const searchBody = JSON.parse(requests[1].options.body);
  assert.equal(searchBody.maxResults, 20);
  assert.equal(Object.hasOwn(searchBody, 'startAt'), false);
  const requestedFields = searchBody.fields;
  assert.ok(requestedFields.includes('assignee'));
  assert.ok(requestedFields.includes('timeoriginalestimate'));
  assert.ok(requestedFields.includes('timespent'));
  assert.ok(requestedFields.includes('timeestimate'));
  assert.ok(requestedFields.includes('customfield_10016'));
  assert.deepEqual(result.storyPointsField, { id: 'customfield_10016', name: 'Story point estimate' });
  assert.equal(result.issues[0].storyPointsValue, 2);
  assert.equal(result.issues[0].originalEstimateSeconds, 14400);
  assert.equal(result.issues[0].timeSpentSeconds, 18000);
  assert.equal(result.issues[0].remainingEstimateSeconds, 0);
  assert.equal(result.issues[0].assigneeAccountId, 'acct-alice');
  assert.equal(result.issues[0].assigneeDisplayName, 'Alice');
});

test('reports Jira retrieval permission failures without fabricating results', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [] });
    }

    return response({ errorMessages: ['Forbidden'] }, 403);
  };

  await assert.rejects(
    retrieveHistoricalIssues({ project: { id: '10000', key: 'SSP' }, request }),
    /read:jira-work/,
  );
});

test('recovers Story Points when enhanced search omits the discovered custom field', async () => {
  const requests = [];
  const request = async (path, options) => {
    requests.push({ path, options });

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    if (path === '/rest/api/3/search/jql') {
      return response({
        issues: [{
          key: 'KAN-1',
          fields: {
            summary: 'Historical issue',
            status: { name: 'Done' },
            timeoriginalestimate: 7200,
            timespent: 10800,
            timeestimate: 3600,
          },
        }],
      });
    }

    assert.equal(path, '/rest/api/3/issue/KAN-1?fields=customfield_10016');
    return response({ fields: { customfield_10016: 2 } });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(requests.length, 3);
  assert.equal(result.issues[0].storyPointsValue, 2);
  assert.equal(result.issues[0].originalEstimateSeconds, 7200);
  assert.equal(result.issues[0].timeSpentSeconds, 10800);
});

test('recovers Story Points when enhanced search returns the field as null', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    if (path === '/rest/api/3/search/jql') {
      return response({
        issues: [{ key: 'KAN-1', fields: { customfield_10016: null } }],
      });
    }

    return response({ fields: { customfield_10016: 0 } });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.issues[0].storyPointsValue, 0);
  assert.equal(result.issues[0].storyPoints, '0');
});

test('diagnostic reports request succeeded, issue count, and discovered field ID', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({
      issues: [{ key: 'KAN-1', fields: { summary: 'Test', status: { name: 'Done' }, customfield_10016: 2 } }],
    });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.diagnostic.issuesCount, 1);
  assert.equal(result.diagnostic.storyPointsFieldId, 'customfield_10016');
  assert.equal(result.diagnostic.issueDiagnostics.length, 1);
});

test('diagnostic shows per-issue field existence, value type, raw value, and extracted value', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({
      issues: [{
        key: 'KAN-1',
        fields: { summary: 'Test', status: { name: 'Done' }, customfield_10016: 2 },
      }],
    });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  const diag = result.diagnostic.issueDiagnostics[0];
  assert.equal(diag.issueKey, 'KAN-1');
  assert.equal(diag.fieldExists, true);
  assert.equal(diag.valueType, 'number');
  assert.equal(diag.rawValue, 2);
  assert.equal(diag.extractedValue, 2);
});

test('diagnostic reports missing field when customfield_10016 is absent from issue.fields', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({
      issues: [{ key: 'KAN-1', fields: { summary: 'Test', status: { name: 'Done' } } }],
    });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  const diag = result.diagnostic.issueDiagnostics[0];
  assert.equal(diag.issueKey, 'KAN-1');
  assert.equal(diag.fieldExists, false);
  assert.equal(diag.valueType, 'undefined');
  assert.equal(diag.rawValue, null);
  assert.equal(diag.extractedValue, null);
});

test('diagnostic reports null field value with correct type and null extraction', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({
      issues: [{ key: 'KAN-1', fields: { summary: 'Test', status: { name: 'Done' }, customfield_10016: null } }],
    });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  const diag = result.diagnostic.issueDiagnostics[0];
  assert.equal(diag.fieldExists, true);
  assert.equal(diag.valueType, 'object'); // typeof null === 'object'
  assert.equal(diag.rawValue, null);
  assert.equal(diag.extractedValue, null);
});

test('diagnostic uses a different dynamically discovered field ID without hardcoding', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10099', name: 'Story Points' }] });
    }

    return response({
      issues: [{ key: 'KAN-1', fields: { summary: 'Test', status: { name: 'Done' }, customfield_10099: 8 } }],
    });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.storyPointsFieldId, 'customfield_10099');
  const diag = result.diagnostic.issueDiagnostics[0];
  assert.equal(diag.fieldExists, true);
  assert.equal(diag.valueType, 'number');
  assert.equal(diag.rawValue, 8);
  assert.equal(diag.extractedValue, 8);
});

test('retrieveHistoricalIssues returns empty issues array when Jira returns no completed issues', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({ issues: [] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.diagnostic.issuesCount, 0);
  assert.deepEqual(result.issues, []);
  assert.equal(result.warning, null);
});

test('retrieveHistoricalIssues propagates Jira search failures without fabricating results', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({ errorMessages: ['Internal Server Error'] }, 500);
  };

  await assert.rejects(
    retrieveHistoricalIssues({ project: { id: '10000', key: 'KAN' }, request }),
    /retrieve completed issues/
  );
});

test('retrieveHistoricalIssues handles field search failure gracefully', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ errorMessages: ['Forbidden'] }, 403);
    }

    return response({ issues: [] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.diagnostic.storyPointsFieldId, null);
  assert.equal(result.warning, 'Jira denied permission to identify the Story Points field. Confirm you can browse the project and that the app has been upgraded with read:jira-work.');
  assert.deepEqual(result.issues, []);
});

test('retrieves multiple pages of completed issues with pagination', async () => {
  const requests = [];
  const request = async (path, options) => {
    requests.push({ path, options });

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    const body = JSON.parse(options.body);
    const pageToken = body.nextPageToken || null;

    if (!pageToken) {
      return response({
        isLast: false,
        nextPageToken: 'page-2',
        issues: [
          { key: 'KAN-1', fields: { summary: 'Issue 1', status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 } },
          { key: 'KAN-2', fields: { summary: 'Issue 2', status: { name: 'Done' }, customfield_10016: 2, timeoriginalestimate: 7200, timespent: 3600, timeestimate: 0 } },
        ],
      });
    }

    if (pageToken === 'page-2') {
      return response({
        isLast: true,
        issues: [
          { key: 'KAN-3', fields: { summary: 'Issue 3', status: { name: 'Done' }, customfield_10016: 3, timeoriginalestimate: 10800, timespent: 5400, timeestimate: 0 } },
        ],
      });
    }

    return response({ isLast: true, issues: [] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.diagnostic.pagesFetched, 2);
  assert.equal(result.diagnostic.totalAvailable, 3);
  assert.equal(result.diagnostic.truncated, false);
  assert.equal(result.issues.length, 3);
  assert.equal(result.issues[0].key, 'KAN-1');
  assert.equal(result.issues[1].key, 'KAN-2');
  assert.equal(result.issues[2].key, 'KAN-3');
});

test('removes duplicate issues across pages', async () => {
  const requests = [];
  const request = async (path, options) => {
    requests.push({ path, options });

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    const body = JSON.parse(options.body);
    const pageToken = body.nextPageToken || null;

    if (!pageToken) {
      return response({
        isLast: false,
        nextPageToken: 'page-2',
        issues: [
          { key: 'KAN-1', fields: { summary: 'Issue 1', status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 } },
          { key: 'KAN-2', fields: { summary: 'Issue 2', status: { name: 'Done' }, customfield_10016: 2, timeoriginalestimate: 7200, timespent: 3600, timeestimate: 0 } },
        ],
      });
    }

    if (pageToken === 'page-2') {
      return response({
        isLast: true,
        issues: [
          { key: 'KAN-1', fields: { summary: 'Issue 1 (duplicate)', status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 } },
          { key: 'KAN-3', fields: { summary: 'Issue 3', status: { name: 'Done' }, customfield_10016: 3, timeoriginalestimate: 10800, timespent: 5400, timeestimate: 0 } },
        ],
      });
    }

    return response({ isLast: true, issues: [] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.pagesFetched, 2);
  assert.equal(result.issues.length, 3);
  const keys = result.issues.map((issue) => issue.key);
  assert.ok(keys.includes('KAN-1'));
  assert.ok(keys.includes('KAN-2'));
  assert.ok(keys.includes('KAN-3'));
  assert.equal(keys.filter((k) => k === 'KAN-1').length, 1);
});

test('enforces maximum retrieval limit', async () => {
  const requests = [];
  const request = async (path, options) => {
    requests.push({ path, options });

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    const body = JSON.parse(options.body);
    const pageToken = body.nextPageToken || null;

    if (!pageToken) {
      return response({
        isLast: false,
        nextPageToken: 'page-2',
        issues: Array.from({ length: 20 }, (_, i) => ({
          key: `KAN-${i + 1}`,
          fields: { summary: `Issue ${i + 1}`, status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 },
        })),
      });
    }

    return response({ isLast: true, issues: [] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.truncated, true);
  assert.equal(result.diagnostic.totalAvailable, 20);
  assert.equal(result.issues.length, 20);
});

test('handles API failure during pagination honestly without presenting incomplete data', async () => {
  let callCount = 0;
  const request = async (path, options) => {
    callCount++;

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    const body = JSON.parse(options.body);
    const pageToken = body.nextPageToken || null;

    if (!pageToken) {
      return response({
        isLast: false,
        nextPageToken: 'page-2',
        issues: Array.from({ length: 5 }, (_, i) => ({
          key: `KAN-${i + 1}`,
          fields: { summary: `Issue ${i + 1}`, status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 },
        })),
      });
    }

    if (pageToken === 'page-2') {
      return response({ errorMessages: ['Internal Server Error'] }, 500);
    }

    return response({ total: 10, issues: [] });
  };

  await assert.rejects(
    retrieveHistoricalIssues({ project: { id: '10000', key: 'KAN' }, request }),
    /retrieve completed issues/
  );
});

test('retries on rate-limit (429) response and eventually succeeds', async () => {
  let searchJqlCallCount = 0;
  const request = async (path, options) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }
    searchJqlCallCount++;
    if (searchJqlCallCount === 2) {
      return response({
        total: 1,
        issues: [{ key: 'KAN-1', fields: { summary: 'Issue 1', status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 } }],
      });
    }
    return response({ errorMessages: ['Rate limited'] }, 429);
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.issues.length, 1);
  assert.equal(searchJqlCallCount, 2);
});

test('retries on transient server error (5xx) and eventually succeeds', async () => {
  let searchJqlCallCount = 0;
  const request = async (path, options) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }
    searchJqlCallCount++;
    if (searchJqlCallCount === 3) {
      return response({
        total: 1,
        issues: [{ key: 'KAN-1', fields: { summary: 'Issue 1', status: { name: 'Done' }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 1800, timeestimate: 0 } }],
      });
    }
    return response({ errorMessages: ['Internal Server Error'] }, 500);
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.issues.length, 1);
  assert.equal(searchJqlCallCount, 3);
});

test('handles empty results from Jira search', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({ total: 0, issues: [] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.diagnostic.issuesCount, 0);
  assert.equal(result.diagnostic.totalAvailable, 0);
  assert.equal(result.diagnostic.pagesFetched, 1);
  assert.deepEqual(result.issues, []);
});

test('retrieves current non-Done issues separately from completed history', async () => {
  const searches = [];
  const request = async (path, options) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    const body = JSON.parse(options.body);
    searches.push(body.jql);
    if (body.jql.includes('statusCategory = Done')) {
      return response({ isLast: true, total: 12, issues: Array.from({ length: 12 }, (_, index) => ({
        key: `KAN-${index + 1}`,
        fields: {
          status: { name: 'Done', statusCategory: { key: 'done' } },
          customfield_10016: 1,
          timeoriginalestimate: 3600,
          timespent: 3960,
        },
      })) });
    }

    return response({ isLast: true, total: 4, issues: [
      { key: 'KAN-13', fields: { status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } }, customfield_10016: 1, timeoriginalestimate: 3600, timespent: 600 } },
      { key: 'KAN-14', fields: { status: { name: 'To Do', statusCategory: { key: 'new' } }, customfield_10016: 2, timeoriginalestimate: 7200 } },
      { key: 'KAN-15', fields: { status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } }, customfield_10016: 3, timeoriginalestimate: 1800, timespent: 0 } },
      { key: 'KAN-99', fields: { status: { name: 'Done', statusCategory: { key: 'done' } }, customfield_10016: 4, timeoriginalestimate: 1800 } },
    ] });
  };

  const result = await retrieveHistoricalIssues({
    project: { id: '10000', key: 'KAN' },
    request,
    includeCurrentWork: true,
  });

  assert.equal(searches.length, 2);
  assert.match(searches[0], /statusCategory = Done/);
  assert.match(searches[1], /statusCategory != Done/);
  assert.deepEqual(result.issues.map((issue) => issue.key), Array.from({ length: 12 }, (_, index) => `KAN-${index + 1}`));
  assert.deepEqual(result.currentIssues.map((issue) => issue.key), ['KAN-13', 'KAN-14', 'KAN-15']);
  assert.equal(result.currentIssues[2].timeSpentSeconds, 0);
  assert.equal(result.diagnostic.currentIssuesCount, 3);
  assert.deepEqual(result.diagnostic.current.issueDiagnostics.map((item) => item.issueKey), ['KAN-13', 'KAN-14', 'KAN-15']);
});

test('retrieveSingleIssue fetches a single issue with full fields', async () => {
  const requests = [];
  const request = async (path, options) => {
    requests.push({ path, options });

    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    if (path.startsWith('/rest/api/3/issue/')) {
      return response({
        key: 'KAN-13',
        fields: {
          summary: 'Current issue',
          issuetype: { name: 'Story' },
          status: { name: 'In Progress' },
          customfield_10016: 5,
          timeoriginalestimate: 7200,
          timespent: 3600,
          timeestimate: 3600,
        },
      });
    }

    return response({ issues: [] });
  };

  const result = await retrieveSingleIssue({
    project: { id: '10000', key: 'KAN' },
    request,
    issueKey: 'KAN-13',
  });

  assert.equal(result.diagnostic.requestSucceeded, true);
  assert.equal(result.issue.key, 'KAN-13');
  assert.equal(result.issue.summary, 'Current issue');
  assert.equal(result.issue.originalEstimateSeconds, 7200);
  assert.equal(result.issue.timeSpentSeconds, 3600);
  assert.equal(result.issue.storyPointsValue, 5);
  assert.deepEqual(result.storyPointsField, { id: 'customfield_10016', name: 'Story point estimate' });
});

test('retrieveSingleIssue reports failures without fabricating results', async () => {
  const request = async (path) => {
    if (path.startsWith('/rest/api/3/field/search')) {
      return response({ values: [{ id: 'customfield_10016', name: 'Story point estimate' }] });
    }

    return response({ errorMessages: ['Not found'] }, 404);
  };

  await assert.rejects(
    retrieveSingleIssue({ project: { id: '10000', key: 'KAN' }, request, issueKey: 'KAN-99' }),
    /retrieve current issue/
  );
});

test('normalizeIssue includes resolutiondate from Jira response', () => {
  const issue = normalizeIssue(
    {
      key: 'KAN-1',
      fields: {
        summary: 'Completed issue',
        status: { name: 'Done', statusCategory: { key: 'done' } },
        resolutiondate: '2026-12-15T10:00:00.000Z',
        timeoriginalestimate: 3600,
        timespent: 1800,
        timeestimate: 0,
      },
    },
    null
  );

  assert.equal(issue.resolutiondate, '2026-12-15T10:00:00.000Z');
});

test('normalizeIssue sets resolutiondate to null when absent', () => {
  const issue = normalizeIssue(
    {
      key: 'KAN-1',
      fields: {
        summary: 'Completed issue',
        status: { name: 'Done', statusCategory: { key: 'done' } },
        timeoriginalestimate: 3600,
        timespent: 1800,
        timeestimate: 0,
      },
    },
    null
  );

  assert.equal(issue.resolutiondate, null);
});

test('normalizeIssue keeps unassigned issues separate from assigned issues', () => {
  const issue = normalizeIssue(
    {
      key: 'KAN-2',
      fields: {
        status: { name: 'Done' },
        assignee: null,
        timeoriginalestimate: 3600,
        timespent: 3600,
      },
    },
    null,
  );

  assert.equal(issue.assigneeAccountId, null);
  assert.equal(issue.assigneeDisplayName, null);
});
