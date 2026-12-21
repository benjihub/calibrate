const assert = require('node:assert/strict');
const test = require('node:test');

const {
  analyzeTeamCalibrations,
  normalizeIssuesWithProject,
  filterIssuesByTeamMembers,
  issueEligibleForCalibration,
  sufficiencyFor,
  projectBreakdown,
} = require('../src/analysis/team-calibration');
const { createTeam } = require('../src/configuration/team-configuration');

const issue = (key, projectKey, accountId, estimate, actual, overrides = {}) => ({
  key,
  projectKey,
  issueType: 'Story',
  assigneeAccountId: accountId,
  originalEstimateSeconds: estimate,
  timeSpentSeconds: actual,
  status: 'Done',
  statusCategory: 'done',
  resolutiondate: '2026-03-01',
  ...overrides,
});

const teamWith = (name, members = [], projects = [], active = true) => {
  const config = createTeam({ teams: [] }, { name, members, projects, active });
  return config.teams[0];
};

const teamsInput = (teams) => ({ teams });

test('team calibration returns empty when no teams configured', () => {
  const result = analyzeTeamCalibrations(teamsInput([]), []);
  assert.equal(result.status, 'empty');
  assert.deepEqual(result.profiles, []);
});

test('team calibration returns empty when no active teams', () => {
  const inactiveTeam = teamWith('Inactive Team', [], [], false);
  const result = analyzeTeamCalibrations(teamsInput([inactiveTeam]), []);
  assert.equal(result.status, 'empty');
  assert.deepEqual(result.profiles, []);
});

test('team calibration computes median ratio from eligible issues', () => {
  const team = teamWith('Platform Team', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, 150),
    issue('KAN-3', 'KAN', 'acct-1', 100, 300),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.status, 'available');
  assert.equal(result.profiles.length, 1);
  assert.equal(result.profiles[0].team.name, 'Platform Team');
  assert.equal(result.profiles[0].eligibleIssueCount, 3);
  assert.equal(result.profiles[0].validSampleCount, 3);
  assert.equal(result.profiles[0].medianRatio, 2);
  assert.equal(result.profiles[0].sufficiency, 'sufficient');
});

test('team calibration excludes issues from unconfigured projects', () => {
  const team = teamWith('Platform Team', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('PROJ-1', 'PROJ', 'acct-1', 100, 200),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].eligibleIssueCount, 1);
  assert.equal(result.profiles[0].validSampleCount, 1);
});

test('team calibration excludes issues from unassigned team members', () => {
  const team = teamWith('Platform Team', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-2', 100, 200),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].eligibleIssueCount, 1);
});

test('team calibration preserves project provenance', () => {
  const team = teamWith('Multi-Project Team', [{ accountId: 'acct-1' }], [
    { key: 'KAN', name: 'Kanban' },
    { key: 'PROJ', name: 'Project' },
  ]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, 150),
    issue('PROJ-1', 'PROJ', 'acct-1', 100, 300),
    issue('PROJ-2', 'PROJ', 'acct-1', 100, 100),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  const profile = result.profiles[0];
  assert.equal(profile.projectBreakdown.length, 2);

  const kanProject = profile.projectBreakdown.find((p) => p.key === 'KAN');
  const projProject = profile.projectBreakdown.find((p) => p.key === 'PROJ');
  assert.ok(kanProject);
  assert.ok(projProject);
  assert.equal(kanProject.issueCount, 2);
  assert.equal(projProject.issueCount, 2);
});

test('team calibration deduplicates issues by key', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-1', 'KAN', 'acct-1', 100, 200), // duplicate
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].eligibleIssueCount, 1);
  assert.equal(result.profiles[0].validSampleCount, 1);
});

test('team calibration reports insufficient samples', () => {
  const team = teamWith('Small Team', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, 150),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].validSampleCount, 2);
  assert.equal(result.profiles[0].sufficiency, 'preliminary');
  assert.equal(result.profiles[0].medianRatio, null);
});

test('team calibration excludes non-completed issues', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200, { status: 'Done', statusCategory: 'done' }),
    issue('KAN-2', 'KAN', 'acct-1', 100, 200, { status: 'In Progress', statusCategory: 'in progress' }),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].eligibleIssueCount, 1);
});

test('team calibration excludes issues with missing estimates', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', null, 200),
    issue('KAN-3', 'KAN', 'acct-1', 0, 200),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].eligibleIssueCount, 1);
  assert.equal(result.profiles[0].validSampleCount, 1);
});

test('team calibration excludes issues with missing actual time', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, null),
  ];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues);
  assert.equal(result.profiles[0].eligibleIssueCount, 1);
});

test('team calibration reports retrieval truncation', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [issue('KAN-1', 'KAN', 'acct-1', 100, 200)];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues, { truncated: true });
  assert.equal(result.profiles[0].truncated, true);
  assert.ok(result.profiles[0].retrievalCompleteness.includes('may be incomplete'));
});

test('team calibration reports complete retrieval', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const issues = [issue('KAN-1', 'KAN', 'acct-1', 100, 200)];

  const result = analyzeTeamCalibrations(teamsInput([team]), issues, { truncated: false });
  assert.equal(result.profiles[0].truncated, false);
  assert.ok(result.profiles[0].retrievalCompleteness.includes('Complete'));
});

test('normalizeIssuesWithProject filters by configured project keys', () => {
  const team = teamWith('Team A', [], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('PROJ-1', 'PROJ', 'acct-1', 100, 200),
  ];

  const result = normalizeIssuesWithProject(issues, team);
  assert.equal(result.length, 1);
  assert.equal(result[0]._sourceProjectKey, 'KAN');
});

test('filterIssuesByTeamMembers filters by active members', () => {
  const team = teamWith('Team A', [{ accountId: 'acct-1', active: true }], [{ key: 'KAN' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-2', 100, 200),
  ];

  const result = filterIssuesByTeamMembers(issues, team);
  assert.equal(result.length, 1);
  assert.equal(result[0].key, 'KAN-1');
});

test('issueEligibleForCalibration identifies valid records', () => {
  assert.equal(issueEligibleForCalibration({ originalEstimateSeconds: 100, timeSpentSeconds: 200 }), true);
  assert.equal(issueEligibleForCalibration({ originalEstimateSeconds: null, timeSpentSeconds: 200 }), false);
  assert.equal(issueEligibleForCalibration({ originalEstimateSeconds: 0, timeSpentSeconds: 200 }), false);
  assert.equal(issueEligibleForCalibration({ originalEstimateSeconds: 100, timeSpentSeconds: null }), false);
});

test('sufficiencyFor classifies sample sizes', () => {
  assert.equal(sufficiencyFor(0, 3), 'insufficient');
  assert.equal(sufficiencyFor(1, 3), 'preliminary');
  assert.equal(sufficiencyFor(2, 3), 'preliminary');
  assert.equal(sufficiencyFor(3, 3), 'sufficient');
  assert.equal(sufficiencyFor(10, 3), 'sufficient');
});

test('projectBreakdown returns empty for no issues', () => {
  const team = teamWith('Team A', [], [{ key: 'KAN' }]);
  const result = projectBreakdown([], team);
  assert.deepEqual(result, []);
});

test('projectBreakdown counts issues per project', () => {
  const team = teamWith('Team A', [], [{ key: 'KAN' }, { key: 'PROJ' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, 200),
    issue('PROJ-1', 'PROJ', 'acct-1', 100, 200),
  ];

  const result = projectBreakdown(issues, team);
  assert.equal(result.length, 2);
  const kan = result.find((p) => p.key === 'KAN');
  const proj = result.find((p) => p.key === 'PROJ');
  assert.equal(kan.issueCount, 2);
  assert.equal(proj.issueCount, 1);
});

test('multiple teams are calculated independently', () => {
  const teamA = teamWith('Team A', [{ accountId: 'acct-1' }], [{ key: 'KAN' }]);
  const teamB = teamWith('Team B', [{ accountId: 'acct-2' }], [{ key: 'PROJ' }]);
  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('PROJ-1', 'PROJ', 'acct-2', 100, 100),
  ];

  const result = analyzeTeamCalibrations(teamsInput([teamA, teamB]), issues);
  assert.equal(result.profiles.length, 2);
  assert.equal(result.profiles[0].team.name, 'Team A');
  assert.equal(result.profiles[1].team.name, 'Team B');
});
