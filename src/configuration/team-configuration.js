const PROFILE_SCHEMA_VERSION = '1';

const EMPTY_TEAM_CONFIGURATION = Object.freeze({
  version: PROFILE_SCHEMA_VERSION,
  teams: [],
});

const asTrimmedString = (value) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || null;
};

const normaliseDate = (value) => {
  const date = asTrimmedString(value);
  if (!date) return null;
  return Number.isNaN(Date.parse(date)) ? null : date;
};

const normaliseMember = (member) => ({
  accountId: asTrimmedString(member?.accountId),
  addedAt: normaliseDate(member?.addedAt) || new Date().toISOString(),
  active: member?.active !== false,
});

const normaliseProject = (project) => ({
  id: asTrimmedString(project?.id),
  key: asTrimmedString(project?.key)?.toUpperCase(),
  name: asTrimmedString(project?.name) ?? '',
  addedAt: normaliseDate(project?.addedAt) || new Date().toISOString(),
});

const normaliseTeam = (team) => ({
  id: asTrimmedString(team?.id),
  name: asTrimmedString(team?.name) ?? 'Unnamed team',
  description: asTrimmedString(team?.description) ?? '',
  active: team?.active !== false,
  members: (Array.isArray(team?.members) ? team.members : [])
    .map(normaliseMember)
    .filter((member) => member.accountId),
  projects: (Array.isArray(team?.projects) ? team.projects : [])
    .map(normaliseProject)
    .filter((project) => project.key),
  createdAt: normaliseDate(team?.createdAt) || new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

const normaliseTeamConfiguration = (configuration) => ({
  version: PROFILE_SCHEMA_VERSION,
  teams: (Array.isArray(configuration?.teams) ? configuration.teams : [])
    .map(normaliseTeam)
    .filter((team) => team.id),
});

const withId = (entity, prefix) => ({
  ...entity,
  id: asTrimmedString(entity?.id) || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
});

const replaceById = (items, item) => items.map((current) => (
  current.id === item.id ? item : current
));

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

const createTeam = (configuration, team) => {
  const current = normaliseTeamConfiguration(configuration);
  const next = withId({
    id: team?.id,
    name: cleanText(team?.name),
    description: cleanText(team?.description),
    active: team?.active !== false,
    members: Array.isArray(team?.members) ? team.members : [],
    projects: Array.isArray(team?.projects) ? team.projects : [],
    createdAt: team?.createdAt,
    updatedAt: team?.updatedAt,
  }, 'team');
  return normaliseTeamConfiguration({ ...current, version: PROFILE_SCHEMA_VERSION, teams: [...current.teams, next] });
};

const updateTeam = (configuration, team) => {
  const current = normaliseTeamConfiguration(configuration);
  const next = withId({
    ...(current.teams.find((item) => item.id === team?.id) ?? {}),
    ...team,
    name: cleanText(team?.name),
    description: cleanText(team?.description),
    members: Array.isArray(team?.members) ? team.members : [],
    projects: Array.isArray(team?.projects) ? team.projects : [],
    updatedAt: new Date().toISOString(),
  }, 'team');
  return normaliseTeamConfiguration({ ...current, teams: replaceById(current.teams, next) });
};

const setTeamActive = (configuration, teamId, active) => {
  const current = normaliseTeamConfiguration(configuration);
  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? { ...team, active: Boolean(active), updatedAt: new Date().toISOString() }
      : team),
  });
};

const removeTeam = (configuration, teamId) => {
  const current = normaliseTeamConfiguration(configuration);
  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.filter((team) => team.id !== teamId),
  });
};

const setTeamMembers = (configuration, teamId, members) => {
  const current = normaliseTeamConfiguration(configuration);
  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? { ...team, members: (Array.isArray(members) ? members : []).map(normaliseMember), updatedAt: new Date().toISOString() }
      : team),
  });
};

const setTeamProjects = (configuration, teamId, projects) => {
  const current = normaliseTeamConfiguration(configuration);
  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? { ...team, projects: (Array.isArray(projects) ? projects : []).map(normaliseProject), updatedAt: new Date().toISOString() }
      : team),
  });
};

const addTeamMember = (configuration, teamId, member) => {
  const current = normaliseTeamConfiguration(configuration);
  const normalized = normaliseMember(member);
  if (!normalized.accountId) return current;

  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? {
          ...team,
          members: team.members.some((m) => m.accountId === normalized.accountId)
            ? team.members.map((m) => m.accountId === normalized.accountId ? normalized : m)
            : [...team.members, normalized],
          updatedAt: new Date().toISOString(),
        }
      : team),
  });
};

const removeTeamMember = (configuration, teamId, accountId) => {
  const current = normaliseTeamConfiguration(configuration);
  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? { ...team, members: team.members.filter((m) => m.accountId !== accountId), updatedAt: new Date().toISOString() }
      : team),
  });
};

const addTeamProject = (configuration, teamId, project) => {
  const current = normaliseTeamConfiguration(configuration);
  const normalized = normaliseProject(project);
  if (!normalized.key) return current;

  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? {
          ...team,
          projects: team.projects.some((p) => p.key === normalized.key)
            ? team.projects.map((p) => p.key === normalized.key ? normalized : p)
            : [...team.projects, normalized],
          updatedAt: new Date().toISOString(),
        }
      : team),
  });
};

const removeTeamProject = (configuration, teamId, projectKey) => {
  const current = normaliseTeamConfiguration(configuration);
  const key = asTrimmedString(projectKey)?.toUpperCase();
  if (!key) return current;

  return normaliseTeamConfiguration({
    ...current,
    teams: current.teams.map((team) => team.id === teamId
      ? { ...team, projects: team.projects.filter((p) => p.key !== key), updatedAt: new Date().toISOString() }
      : team),
  });
};

module.exports = {
  EMPTY_TEAM_CONFIGURATION,
  PROFILE_SCHEMA_VERSION,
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
};
