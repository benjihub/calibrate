const { readNullableNumber } = require('./data-validation');
const { makeEvidence } = require('./evidence');
const { analyzeTimeCalibration } = require('./time-calibration');

const PROFILE_SCHEMA_VERSION = '1';
const DEFAULT_MINIMUM_SAMPLE_SIZE = 3;

const EMPTY_PROFILE_CONFIGURATION = Object.freeze({
  version: PROFILE_SCHEMA_VERSION,
  roles: [],
  categories: [],
});

const asTrimmedString = (value) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || null;
};

const asStringList = (value) => (
  Array.isArray(value)
    ? [...new Set(value.map(asTrimmedString).filter(Boolean))]
    : []
);

const normaliseDate = (value) => {
  const date = asTrimmedString(value);
  if (!date) return null;
  return Number.isNaN(Date.parse(date)) ? null : date;
};

const normaliseAssignment = (assignment) => ({
  accountId: asTrimmedString(assignment?.accountId),
  effectiveFrom: normaliseDate(assignment?.effectiveFrom),
  effectiveTo: normaliseDate(assignment?.effectiveTo),
});

const normaliseRole = (role) => ({
  id: asTrimmedString(role?.id),
  name: asTrimmedString(role?.name) ?? 'Unnamed role',
  description: asTrimmedString(role?.description) ?? '',
  active: role?.active !== false,
  assignments: (Array.isArray(role?.assignments) ? role.assignments : [])
    .map(normaliseAssignment)
    .filter((assignment) => assignment.accountId),
});

const normaliseRules = (rules) => ({
  projectKeys: asStringList(rules?.projectKeys).map((value) => value.toUpperCase()),
  issueTypes: asStringList(rules?.issueTypes),
  labels: asStringList(rules?.labels),
  components: asStringList(rules?.components),
});

const normaliseCategory = (category) => ({
  id: asTrimmedString(category?.id),
  name: asTrimmedString(category?.name) ?? 'Unnamed category',
  description: asTrimmedString(category?.description) ?? '',
  active: category?.active !== false,
  rules: normaliseRules(category?.rules),
});

const normaliseProfileConfiguration = (configuration) => ({
  version: PROFILE_SCHEMA_VERSION,
  roles: (Array.isArray(configuration?.roles) ? configuration.roles : [])
    .map(normaliseRole)
    .filter((role) => role.id),
  categories: (Array.isArray(configuration?.categories) ? configuration.categories : [])
    .map(normaliseCategory)
    .filter((category) => category.id),
});

const activeCategories = (configuration) => (
  normaliseProfileConfiguration(configuration).categories.filter((category) => category.active)
);

const ruleCount = (rules) => Object.values(rules ?? {})
  .reduce((count, values) => count + (Array.isArray(values) ? values.length : 0), 0);

const issueMatchesCategory = (issue, category) => {
  const rules = category.rules;
  if (ruleCount(rules) === 0) return false;

  const issueProject = String(issue?.projectKey ?? '').toUpperCase();
  const issueType = String(issue?.issueType ?? '').trim();
  const labels = Array.isArray(issue?.labels) ? issue.labels : [];
  const components = Array.isArray(issue?.components) ? issue.components : [];

  const matches = [];
  if (rules.projectKeys.length) matches.push(rules.projectKeys.includes(issueProject));
  if (rules.issueTypes.length) matches.push(rules.issueTypes.includes(issueType));
  if (rules.labels.length) matches.push(rules.labels.some((label) => labels.includes(label)));
  if (rules.components.length) matches.push(rules.components.some((component) => components.includes(component)));

  return matches.length > 0 && matches.every(Boolean);
};

const classifyIssue = (issue, configuration) => {
  const matches = activeCategories(configuration).filter((category) => issueMatchesCategory(issue, category));

  if (matches.length === 1) {
    return {
      status: 'classified',
      categoryId: matches[0].id,
      categoryName: matches[0].name,
      matchingCategoryIds: [matches[0].id],
      reasons: ['Matched administrator-configured Jira fields.'],
    };
  }

  if (matches.length > 1) {
    return {
      status: 'ambiguous',
      categoryId: null,
      categoryName: null,
      matchingCategoryIds: matches.map((category) => category.id),
      reasons: ['More than one active work category matched the configured fields.'],
    };
  }

  return {
    status: 'unclassified',
    categoryId: null,
    categoryName: null,
    matchingCategoryIds: [],
    reasons: ['No active work category matched the configured fields.'],
  };
};

const classifyHistoricalIssues = (issues, configuration) => (
  (Array.isArray(issues) ? issues : []).map((issue) => {
    const classification = classifyIssue(issue, configuration);
    return {
      ...issue,
      workCategoryId: classification.categoryId,
      workCategoryName: classification.categoryName,
      workCategoryStatus: classification.status,
      workCategoryMatchReasons: classification.reasons,
      matchingCategoryIds: classification.matchingCategoryIds,
    };
  })
);

const issueDate = (issue) => issue?.resolutiondate ?? issue?.updated ?? issue?.created ?? null;

const assignmentApplies = (assignment, issue) => {
  if (!assignment?.accountId || assignment.accountId !== issue?.assigneeAccountId) return false;
  const date = Date.parse(issueDate(issue) ?? '');
  const from = assignment.effectiveFrom ? Date.parse(assignment.effectiveFrom) : null;
  const to = assignment.effectiveTo ? Date.parse(assignment.effectiveTo) : null;

  if (Number.isNaN(date)) return !assignment.effectiveFrom && !assignment.effectiveTo;
  if (from !== null && !Number.isNaN(from) && date < from) return false;
  if (to !== null && !Number.isNaN(to) && date > to) return false;
  return true;
};

const rolesForIssue = (issue, configuration) => (
  normaliseProfileConfiguration(configuration).roles
    .filter((role) => role.active && role.assignments.some((assignment) => assignmentApplies(assignment, issue)))
);

const exclusionReasons = (issue, categoryId) => {
  const reasons = [];
  if (issue?.workCategoryStatus !== 'classified') {
    reasons.push(issue?.workCategoryStatus === 'ambiguous' ? 'Ambiguous work category' : 'Unclassified work category');
  } else if (issue.workCategoryId !== categoryId) {
    reasons.push('Different work category');
  }
  const estimate = readNullableNumber(issue, 'originalEstimateSeconds');
  const actual = readNullableNumber(issue, 'timeSpentSeconds');
  if (estimate === null) reasons.push('Missing or invalid original estimate');
  else if (estimate <= 0) reasons.push('Zero original estimate');
  if (actual === null) reasons.push('Missing or invalid time spent');
  return reasons;
};

const sufficiencyFor = (sampleSize, minimumSampleSize) => {
  if (sampleSize === 0) return 'insufficient';
  if (sampleSize < minimumSampleSize) return 'preliminary';
  return 'sufficient';
};

const analyzeRoleCalibrations = (issues, configuration, options = {}) => {
  const minimumSampleSize = options.minimumSampleSize ?? DEFAULT_MINIMUM_SAMPLE_SIZE;
  const classifiedIssues = classifyHistoricalIssues(issues, configuration);
  const normalized = normaliseProfileConfiguration(configuration);
  const activeRoles = normalized.roles.filter((role) => role.active);
  const categories = normalized.categories.filter((category) => category.active);
  const profiles = [];

  for (const role of activeRoles) {
    for (const category of categories) {
      const roleIssues = classifiedIssues.filter((issue) => role.assignments
        .some((assignment) => assignment.accountId === issue?.assigneeAccountId));
      const assignedRoleIssues = roleIssues.filter((issue) => rolesForIssue(issue, normalized)
        .some((candidateRole) => candidateRole.id === role.id));
      const eligibleCategoryIssues = assignedRoleIssues.filter((issue) => (
        issue.workCategoryStatus === 'classified' && issue.workCategoryId === category.id
      ));
      const eligibleIssues = eligibleCategoryIssues.filter((issue) => (
        issue.workCategoryStatus === 'classified'
        && issue.workCategoryId === category.id
        && readNullableNumber(issue, 'originalEstimateSeconds') !== null
        && readNullableNumber(issue, 'originalEstimateSeconds') > 0
        && readNullableNumber(issue, 'timeSpentSeconds') !== null
      ));
      const calibration = analyzeTimeCalibration(eligibleIssues, { minimumSampleSize: 1 });
      const validSampleCount = calibration.metrics.actualToEstimatedRatio.evidence.sampleSize;
      const supportingIssueKeys = calibration.metrics.actualToEstimatedRatio.evidence.supportingIssueKeys;
      const medianRatio = validSampleCount > 0
        ? calibration.metrics.actualToEstimatedRatio.value
        : null;
      const excludedRecords = roleIssues
        .filter((issue) => !eligibleIssues.includes(issue))
        .map((issue) => ({
          issueKey: issue.key ?? null,
          reasons: [
            ...(assignedRoleIssues.includes(issue) ? [] : ['No active role assignment for issue date']),
            ...exclusionReasons(issue, category.id),
          ],
        }));
      const evidence = makeEvidence({
        sampleSize: validSampleCount,
        totalSampleSize: roleIssues.length,
        supportingIssueKeys,
        minimumSampleSize,
        limitations: [
          'Role attribution uses the issue assignee and the role assignment effective on the issue date.',
          'Role calibration is limited to the selected work category and does not rank people.',
        ],
        statusWhenSufficient: 'Verified',
      });

      profiles.push({
        role: { id: role.id, name: role.name, description: role.description },
        category: { id: category.id, name: category.name, description: category.description },
        totalRecords: roleIssues.length,
        eligibleIssueCount: eligibleCategoryIssues.length,
        validSampleCount,
        sufficiency: sufficiencyFor(validSampleCount, minimumSampleSize),
        medianRatio,
        evidence,
        supportingIssueKeys,
        excludedRecords,
      });
    }
  }

  return {
    status: profiles.length ? 'available' : 'empty',
    minimumSampleSize,
    profiles,
    classifiedIssues,
    limitations: [
      'Categories are optional and only use explicit administrator-configured Jira fields.',
      'Unclassified and ambiguous issues are excluded from role calibration rather than assigned automatically.',
      'Role membership uses current Jira account IDs and effective dates; it does not identify who performed the work.',
    ],
  };
};

module.exports = {
  EMPTY_PROFILE_CONFIGURATION,
  PROFILE_SCHEMA_VERSION,
  normaliseProfileConfiguration,
  classifyIssue,
  classifyHistoricalIssues,
  issueMatchesCategory,
  assignmentApplies,
  rolesForIssue,
  analyzeRoleCalibrations,
  sufficiencyFor,
};
