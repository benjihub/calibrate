const assert = require('node:assert/strict');
const test = require('node:test');

const {
  PROFILE_CONFIGURATION_KEY,
  getStoredProfileConfiguration,
  saveStoredProfileConfiguration,
} = require('../src/resolvers');

const adminApi = (hasPermission) => ({
  asUser: () => ({
    requestJira: async () => ({
      ok: true,
      json: async () => ({ permissions: { ADMINISTER: { havePermission: hasPermission } } }),
    }),
  }),
});

test('persists profile configuration through the installation-scoped storage boundary', async () => {
  let stored;
  const storage = {
    get: async (key) => key === PROFILE_CONFIGURATION_KEY ? stored : undefined,
    set: async (key, value) => { stored = key === PROFILE_CONFIGURATION_KEY ? value : stored; },
  };
  const configuration = await saveStoredProfileConfiguration({
    storage,
    jiraApi: adminApi(true),
    context: { accountId: 'admin-account' },
    payload: {
      roles: [{ id: 'role-a', name: 'Analyst', assignments: [] }],
      categories: [],
    },
  });
  const loaded = await getStoredProfileConfiguration(storage);

  assert.equal(configuration.roles[0].id, 'role-a');
  assert.deepEqual(loaded, configuration);
});

test('rejects configuration writes when the calling Jira user is not an administrator', async () => {
  const storage = { set: async () => { throw new Error('write should not occur'); } };

  await assert.rejects(
    saveStoredProfileConfiguration({
      storage,
      jiraApi: adminApi(false),
      context: { accountId: 'ordinary-account' },
      payload: { roles: [], categories: [] },
    }),
    /Only Jira administrators/,
  );
});
