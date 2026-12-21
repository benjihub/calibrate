const assert = require('node:assert/strict');
const test = require('node:test');

const {
  EMPTY_TEAM_CONFIGURATION,
  normaliseTeamConfiguration,
  createTeam,
  updateTeam,
  setTeamActive,
  removeTeam,
  setTeamMembers,
  setTeamProjects,
  addTeamMember,
  removeTeamMember,
  addTeamProject,
  removeTeamProject,
} = require('../src/configuration/team-configuration');

test('empty team configuration has no teams', () => {
  const config = normaliseTeamConfiguration(EMPTY_TEAM_CONFIGURATION);
  assert.deepEqual(config.teams, []);
});

test('create team with stable id and fields', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Platform Team',
    description: 'Backend platform team',
    active: true,
    members: [{ accountId: 'acct-1', active: true }],
    projects: [{ id: '10001', key: 'KAN', name: 'Kanban' }],
  });

  assert.equal(config.teams.length, 1);
  assert.equal(config.teams[0].name, 'Platform Team');
  assert.equal(config.teams[0].description, 'Backend platform team');
  assert.equal(config.teams[0].active, true);
  assert.equal(config.teams[0].members.length, 1);
  assert.equal(config.teams[0].members[0].accountId, 'acct-1');
  assert.equal(config.teams[0].projects.length, 1);
  assert.equal(config.teams[0].projects[0].key, 'KAN');
  assert.ok(config.teams[0].id.startsWith('team-'));
  assert.ok(config.teams[0].createdAt);
  assert.ok(config.teams[0].updatedAt);
});

test('create team generates id when not provided', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Team A',
  });
  assert.ok(config.teams[0].id);
  assert.notEqual(config.teams[0].id, '');
});

test('update team preserves id and updates fields', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Original Name',
    description: 'Original desc',
    members: [{ accountId: 'acct-1' }],
    projects: [{ key: 'KAN' }],
  });
  const teamId = created.teams[0].id;

  const updated = updateTeam(created, {
    id: teamId,
    name: 'Updated Name',
    description: 'Updated desc',
    members: [{ accountId: 'acct-2' }],
    projects: [{ key: 'PROJ' }],
  });

  assert.equal(updated.teams[0].id, teamId);
  assert.equal(updated.teams[0].name, 'Updated Name');
  assert.equal(updated.teams[0].description, 'Updated desc');
  assert.equal(updated.teams[0].members.length, 1);
  assert.equal(updated.teams[0].members[0].accountId, 'acct-2');
  assert.equal(updated.teams[0].projects.length, 1);
  assert.equal(updated.teams[0].projects[0].key, 'PROJ');
  assert.notEqual(updated.teams[0].updatedAt, created.teams[0].updatedAt);
});

test('set team active toggles active flag', () => {
  const created = createTeam({ teams: [] }, { name: 'Team A', active: true });
  const teamId = created.teams[0].id;

  const deactivated = setTeamActive(created, teamId, false);
  assert.equal(deactivated.teams[0].active, false);

  const activated = setTeamActive(deactivated, teamId, true);
  assert.equal(activated.teams[0].active, true);
});

test('remove team removes by id', () => {
  const created = createTeam({ teams: [] }, { name: 'Team A' });
  const teamId = created.teams[0].id;

  const removed = removeTeam(created, teamId);
  assert.equal(removed.teams.length, 0);
});

test('set team members replaces member list', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: 'acct-1' }],
  });
  const teamId = created.teams[0].id;

  const updated = setTeamMembers(created, teamId, [
    { accountId: 'acct-2', active: true },
    { accountId: 'acct-3', active: false },
  ]);

  assert.equal(updated.teams[0].members.length, 2);
  assert.equal(updated.teams[0].members[0].accountId, 'acct-2');
  assert.equal(updated.teams[0].members[1].accountId, 'acct-3');
  assert.equal(updated.teams[0].members[1].active, false);
});

test('set team projects replaces project list', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    projects: [{ key: 'KAN' }],
  });
  const teamId = created.teams[0].id;

  const updated = setTeamProjects(created, teamId, [
    { id: '10001', key: 'PROJ', name: 'Project' },
    { key: 'KAN', name: 'Kanban' },
  ]);

  assert.equal(updated.teams[0].projects.length, 2);
  assert.equal(updated.teams[0].projects[0].key, 'PROJ');
  assert.equal(updated.teams[0].projects[1].key, 'KAN');
});

test('add team member adds new member', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: 'acct-1' }],
  });
  const teamId = created.teams[0].id;

  const updated = addTeamMember(created, teamId, { accountId: 'acct-2' });
  assert.equal(updated.teams[0].members.length, 2);
  assert.ok(updated.teams[0].members.find((m) => m.accountId === 'acct-2'));
});

test('add team member does not duplicate existing member', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: 'acct-1', active: true }],
  });
  const teamId = created.teams[0].id;

  const updated = addTeamMember(created, teamId, { accountId: 'acct-1', active: false });
  assert.equal(updated.teams[0].members.length, 1);
  assert.equal(updated.teams[0].members[0].active, false);
});

test('remove team member removes by account id', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: 'acct-1' }, { accountId: 'acct-2' }],
  });
  const teamId = created.teams[0].id;

  const updated = removeTeamMember(created, teamId, 'acct-1');
  assert.equal(updated.teams[0].members.length, 1);
  assert.equal(updated.teams[0].members[0].accountId, 'acct-2');
});

test('add team project adds new project', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    projects: [{ key: 'KAN' }],
  });
  const teamId = created.teams[0].id;

  const updated = addTeamProject(created, teamId, { key: 'PROJ', name: 'Project' });
  assert.equal(updated.teams[0].projects.length, 2);
  assert.ok(updated.teams[0].projects.find((p) => p.key === 'PROJ'));
});

test('add team project does not duplicate existing project', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    projects: [{ key: 'KAN' }],
  });
  const teamId = created.teams[0].id;

  const updated = addTeamProject(created, teamId, { key: 'KAN', name: 'Kanban' });
  assert.equal(updated.teams[0].projects.length, 1);
});

test('remove team project removes by project key', () => {
  const created = createTeam({ teams: [] }, {
    name: 'Team A',
    projects: [{ key: 'KAN' }, { key: 'PROJ' }],
  });
  const teamId = created.teams[0].id;

  const updated = removeTeamProject(created, teamId, 'kan');
  assert.equal(updated.teams[0].projects.length, 1);
  assert.equal(updated.teams[0].projects[0].key, 'PROJ');
});

test('team configuration normalizes project keys to uppercase', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Team A',
    projects: [{ key: 'kan' }],
  });
  assert.equal(config.teams[0].projects[0].key, 'KAN');
});

test('team configuration filters inactive members without account ids', () => {
  const config = createTeam({ teams: [] }, {
    name: 'Team A',
    members: [{ accountId: '' }, { accountId: null }, { accountId: 'acct-1' }],
  });
  assert.equal(config.teams[0].members.length, 1);
  assert.equal(config.teams[0].members[0].accountId, 'acct-1');
});
