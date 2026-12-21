const { default: Resolver } = require('@forge/resolver');
const { kvs } = require('@forge/kvs');
const api = require('@forge/api');
const { normaliseProfileConfiguration } = require('../analysis/work-profiles');
const { normaliseTeamConfiguration } = require('../configuration/team-configuration');

const PROFILE_CONFIGURATION_KEY = 'calibrate:profile-configuration:v1';
const TEAM_CONFIGURATION_KEY = 'calibrate:team-configuration:v1';

const isAdministrator = async (context, jiraApi = api) => {
  if (!context?.accountId) return false;

  const response = await jiraApi.asUser().requestJira(
    '/rest/api/3/mypermissions?permissions=ADMINISTER',
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) return false;

  const payload = await response.json();
  return payload?.permissions?.ADMINISTER?.havePermission === true;
};

const requireAdministrator = async (context, jiraApi = api) => {
  if (!(await isAdministrator(context, jiraApi))) {
    throw new Error('Only Jira administrators can change Calibrate role and category configuration.');
  }
};

const getStoredProfileConfiguration = async (storage = kvs) => {
  const stored = await storage.get(PROFILE_CONFIGURATION_KEY);
  return normaliseProfileConfiguration(stored);
};

const saveStoredProfileConfiguration = async ({ payload, context, storage = kvs, jiraApi = api }) => {
  await requireAdministrator(context, jiraApi);
  const configuration = normaliseProfileConfiguration(payload?.configuration ?? payload);
  await storage.set(PROFILE_CONFIGURATION_KEY, configuration);
  return configuration;
};

const getStoredTeamConfiguration = async (storage = kvs) => {
  const stored = await storage.get(TEAM_CONFIGURATION_KEY);
  return normaliseTeamConfiguration(stored);
};

const saveStoredTeamConfiguration = async ({ payload, context, storage = kvs, jiraApi = api }) => {
  await requireAdministrator(context, jiraApi);
  const configuration = normaliseTeamConfiguration(payload?.configuration ?? payload);
  await storage.set(TEAM_CONFIGURATION_KEY, configuration);
  return configuration;
};

const createResolver = ({ storage = kvs, jiraApi = api } = {}) => {
  const resolver = new Resolver();
  resolver.define('getProfileConfiguration', async () => getStoredProfileConfiguration(storage));
  resolver.define('saveProfileConfiguration', async ({ payload, context }) => (
    saveStoredProfileConfiguration({ payload, context, storage, jiraApi })
  ));
  resolver.define('checkProfileAdministrator', async ({ context }) => ({
    isAdministrator: await isAdministrator(context, jiraApi),
  }));
  resolver.define('getTeamConfiguration', async () => getStoredTeamConfiguration(storage));
  resolver.define('saveTeamConfiguration', async ({ payload, context }) => (
    saveStoredTeamConfiguration({ payload, context, storage, jiraApi })
  ));
  return resolver;
};

const handler = createResolver().getDefinitions();

module.exports = {
  handler,
  PROFILE_CONFIGURATION_KEY,
  TEAM_CONFIGURATION_KEY,
  isAdministrator,
  getStoredProfileConfiguration,
  saveStoredProfileConfiguration,
  getStoredTeamConfiguration,
  saveStoredTeamConfiguration,
  createResolver,
};
