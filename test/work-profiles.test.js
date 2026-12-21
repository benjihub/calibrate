const assert = require('node:assert/strict');
const test = require('node:test');

const {
  analyzeRoleCalibrations,
  classifyIssue,
  classifyHistoricalIssues,
} = require('../src/analysis/work-profiles');
const {
  createCategory,
  createRole,
  removeCategory,
  setCategoryActive,
  setRoleAssignment,
  updateRole,
} = require('../src/configuration/profile-configuration');
const { analyzeHistoricalIssues } = require('../src/analysis/calibration-engine');

const configuration = {
  roles: [{
    id: 'role-analyst',
    name: 'Analyst',
    description: 'Analysis work',
    assignments: [
      { accountId: 'acct-a', effectiveFrom: '2026-01-01', effectiveTo: '2026-06-30' },
      { accountId: 'acct-b', effectiveFrom: '2026-07-01', effectiveTo: null },
    ],
  }],
  categories: [{
    id: 'category-reporting',
    name: 'Reporting',
    description: 'Reporting work',
    rules: { projectKeys: ['KAN'], issueTypes: ['Task'], labels: ['reporting'], components: [] },
  }],
};

const issue = (key, accountId, estimate, actual, overrides = {}) => ({
  key,
  projectKey: 'KAN',
  issueType: 'Task',
  labels: ['reporting'],
  components: [],
  assigneeAccountId: accountId,
  originalEstimateSeconds: estimate,
  timeSpentSeconds: actual,
  status: 'Done',
  statusCategory: 'done',
  resolutiondate: '2026-03-01',
  ...overrides,
});

test('creates and edits roles and preserves stable member assignments', () => {
  const created = createRole({ roles: [], categories: [] }, {
    id: 'role-a',
    name: 'Analyst',
    description: 'Initial description',
    assignments: [{ accountId: 'acct-a', effectiveFrom: '2026-01-01' }],
  });
  const updated = updateRole(created, {
    id: 'role-a',
    name: 'Senior analyst',
    description: 'Updated description',
    assignments: [{ accountId: 'acct-a', effectiveFrom: '2026-02-01' }],
  });

  assert.equal(updated.roles[0].id, 'role-a');
  assert.equal(updated.roles[0].name, 'Senior analyst');
  assert.equal(updated.roles[0].assignments[0].accountId, 'acct-a');
  assert.equal(updated.roles[0].assignments[0].effectiveFrom, '2026-02-01');
});

test('assigns members using effective dates and leaves unrelated periods out', () => {
  const classified = classifyHistoricalIssues([
    issue('KAN-1', 'acct-a', 100, 200),
    issue('KAN-2', 'acct-b', 100, 100, { resolutiondate: '2026-08-01' }),
    issue('KAN-3', 'acct-b', 100, 100, { resolutiondate: '2026-03-01' }),
  ], configuration);
  const result = analyzeRoleCalibrations(classified, configuration);

  assert.equal(result.profiles.length, 1);
  assert.equal(result.profiles[0].validSampleCount, 2);
  assert.deepEqual(result.profiles[0].supportingIssueKeys, ['KAN-1', 'KAN-2']);
  assert.ok(result.profiles[0].excludedRecords.some((record) => record.issueKey === 'KAN-3'));
});

test('classifies configured fields and marks unknown and ambiguous categories explicitly', () => {
  const unknown = classifyIssue(issue('KAN-1', 'acct-a', 100, 100, { labels: [] }), configuration);
  const ambiguous = classifyIssue(issue('KAN-1', 'acct-a', 100, 100), {
    categories: [
      configuration.categories[0],
      { id: 'category-two', name: 'Second', rules: { projectKeys: ['KAN'] } },
    ],
  });

  assert.equal(unknown.status, 'unclassified');
  assert.equal(unknown.categoryId, null);
  assert.equal(ambiguous.status, 'ambiguous');
  assert.equal(ambiguous.categoryId, null);
});

test('keeps categories optional and does not alter team or Story Point analysis', () => {
  const historical = [
    issue('KAN-1', 'acct-a', 100, 200, { storyPointsValue: 3 }),
    issue('KAN-2', 'acct-a', 100, 100, { storyPointsValue: 5 }),
    issue('KAN-3', 'acct-a', 100, 100, { storyPointsValue: null }),
  ];
  const withoutProfiles = analyzeHistoricalIssues(historical);
  const withProfiles = analyzeHistoricalIssues(historical, { profileConfiguration: configuration });

  assert.equal(withProfiles.time.metrics.actualToEstimatedRatio.value, withoutProfiles.time.metrics.actualToEstimatedRatio.value);
  assert.deepEqual(withProfiles.storyPoints.distribution.frequencies, withoutProfiles.storyPoints.distribution.frequencies);
  assert.equal(withProfiles.roleCalibration.profiles[0].category.name, 'Reporting');
});

test('reports insufficient role evidence instead of falling back to team evidence', () => {
  const result = analyzeRoleCalibrations([issue('KAN-1', 'acct-a', 100, 200)], configuration);

  assert.equal(result.profiles[0].sufficiency, 'preliminary');
  assert.equal(result.profiles[0].medianRatio, 2);
  assert.equal(result.profiles[0].evidence.status, 'Unknown');
  assert.equal(result.profiles[0].evidence.sampleSize, 1);
});

test('supports multiple members in one role without creating employee rankings', () => {
  const result = analyzeRoleCalibrations([
    issue('KAN-1', 'acct-a', 100, 100),
    issue('KAN-2', 'acct-b', 100, 200, { resolutiondate: '2026-08-01' }),
    issue('KAN-3', 'acct-a', 100, null),
  ], configuration);

  assert.equal(result.profiles[0].validSampleCount, 2);
  assert.equal(result.profiles[0].medianRatio, 1.5);
  assert.equal(Object.hasOwn(result.profiles[0], 'ranking'), false);
  assert.ok(result.profiles[0].excludedRecords.some((record) => record.issueKey === 'KAN-3'));
});

test('supports adding a role assignment without changing the role identity', () => {
  const updated = setRoleAssignment(configuration, 'role-analyst', {
    accountId: 'acct-c',
    effectiveFrom: '2026-09-01',
    effectiveTo: null,
  });

  assert.equal(updated.roles[0].id, 'role-analyst');
  assert.ok(updated.roles[0].assignments.some((assignment) => assignment.accountId === 'acct-c'));
});

test('creates, deactivates and removes categories without changing issue data', () => {
  const created = createCategory({ roles: [], categories: [] }, {
    id: 'category-a',
    name: 'Research',
    description: 'Research work',
    rules: { labels: ['research'] },
  });
  const inactive = setCategoryActive(created, 'category-a', false);
  const removed = removeCategory(inactive, 'category-a');

  assert.equal(inactive.categories[0].active, false);
  assert.equal(inactive.categories[0].rules.labels[0], 'research');
  assert.deepEqual(removed.categories, []);
});
