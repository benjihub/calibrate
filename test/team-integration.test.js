const assert = require('node:assert/strict');
const test = require('node:test');

const { analyzeHistoricalIssues } = require('../src/analysis/calibration-engine');
const { createTeam } = require('../src/configuration/team-configuration');
const { EMPTY_PROFILE_CONFIGURATION } = require('../src/analysis/work-profiles');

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

test('team configuration flows through to team calibration in engine', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Platform Team',
    members: [{ accountId: 'acct-1' }],
    projects: [{ key: 'KAN' }],
  });
  const team = config.teams[0];

  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, 150),
    issue('KAN-3', 'KAN', 'acct-1', 100, 300),
  ];

  const result = analyzeHistoricalIssues(issues, {
    profileConfiguration: EMPTY_PROFILE_CONFIGURATION,
    teamConfiguration: { teams: [team] },
  });

  assert.ok(result.teamCalibration);
  assert.equal(result.teamCalibration.status, 'available');
  assert.equal(result.teamCalibration.profiles.length, 1);
  assert.equal(result.teamCalibration.profiles[0].team.name, 'Platform Team');
  assert.equal(result.teamCalibration.profiles[0].validSampleCount, 3);
  assert.equal(result.teamCalibration.profiles[0].medianRatio, 2);
});

test('team calibration respects team membership boundaries', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: 'acct-1' }],
    projects: [{ key: 'KAN' }],
  });
  const team = config.teams[0];

  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-2', 100, 200), // Not in team
  ];

  const result = analyzeHistoricalIssues(issues, {
    profileConfiguration: EMPTY_PROFILE_CONFIGURATION,
    teamConfiguration: { teams: [team] },
  });

  assert.equal(result.teamCalibration.profiles[0].validSampleCount, 1);
});

test('team calibration respects project boundaries', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: 'acct-1' }],
    projects: [{ key: 'KAN' }],
  });
  const team = config.teams[0];

  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('PROJ-1', 'PROJ', 'acct-1', 100, 200), // Not in configured project
  ];

  const result = analyzeHistoricalIssues(issues, {
    profileConfiguration: EMPTY_PROFILE_CONFIGURATION,
    teamConfiguration: { teams: [team] },
  });

  assert.equal(result.teamCalibration.profiles[0].validSampleCount, 1);
});

test('team calibration project breakdown preserves provenance', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Multi Team',
    members: [{ accountId: 'acct-1' }],
    projects: [
      { key: 'KAN', name: 'Kanban' },
      { key: 'PROJ', name: 'Project' },
    ],
  });
  const team = config.teams[0];

  const issues = [
    issue('KAN-1', 'KAN', 'acct-1', 100, 200),
    issue('KAN-2', 'KAN', 'acct-1', 100, 150),
    issue('PROJ-1', 'PROJ', 'acct-1', 100, 300),
  ];

  const result = analyzeHistoricalIssues(issues, {
    profileConfiguration: EMPTY_PROFILE_CONFIGURATION,
    teamConfiguration: { teams: [team] },
  });

  const breakdown = result.teamCalibration.profiles[0].projectBreakdown;
  assert.equal(breakdown.length, 2);
  const kan = breakdown.find((p) => p.key === 'KAN');
  const proj = breakdown.find((p) => p.key === 'PROJ');
  assert.equal(kan.issueCount, 2);
  assert.equal(proj.issueCount, 1);
});

test('team configuration persistence survives configuration round-trip', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Persistence Team',
    members: [{ accountId: 'acct-1', active: true }],
    projects: [{ id: '10001', key: 'KAN', name: 'Kanban' }],
    active: true,
  });
  const teamId = created.teams[0].id;

  // Simulate save and reload by normalizing twice
  const first = created;
  const second = require('../src/configuration/team-configuration').normaliseTeamConfiguration(first);

  assert.equal(second.teams.length, 1);
  assert.equal(second.teams[0].id, teamId);
  assert.equal(second.teams[0].name, 'Persistence Team');
  assert.equal(second.teams[0].active, true);
  assert.equal(second.teams[0].members.length, 1);
  assert.equal(second.teams[0].projects.length, 1);
  assert.equal(second.teams[0].projects[0].key, 'KAN');
});
