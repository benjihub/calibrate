const assert = require('node:assert/strict');
const test = require('node:test');

const {
  extractStoryPoints,
  formatStoryPoints,
  summarizeStoryPoints,
} = require('../src/frontend/story-points');

test('extracts and displays a populated Story Points value', () => {
  const issue = { fields: { customfield_10031: 5 } };

  const value = extractStoryPoints(issue, 'customfield_10031');

  assert.equal(value, 5);
  assert.equal(formatStoryPoints(value), '5');
});

test('displays Missing for an absent or null Story Points value', () => {
  const absent = extractStoryPoints({ fields: {} }, 'customfield_10031');
  const nullValue = extractStoryPoints(
    { fields: { customfield_10031: null } },
    'customfield_10031',
  );

  assert.equal(formatStoryPoints(absent), 'Missing');
  assert.equal(formatStoryPoints(nullValue), 'Missing');
  assert.deepEqual(
    summarizeStoryPoints([
      { storyPointsValue: absent },
      { storyPointsValue: nullValue },
    ]),
    { available: 0, missing: 2 },
  );
});

test('preserves zero Story Points as a real value', () => {
  const value = extractStoryPoints(
    { fields: { customfield_10031: 0 } },
    'customfield_10031',
  );

  assert.equal(value, 0);
  assert.equal(formatStoryPoints(value), '0');
  assert.deepEqual(summarizeStoryPoints([{ storyPointsValue: value }]), {
    available: 1,
    missing: 0,
  });
});

test('extracts Story Points from a dynamically discovered field (customfield_10016, Story point estimate)', () => {
  const issue = { fields: { customfield_10016: 2 } };

  const value = extractStoryPoints(issue, 'customfield_10016');

  assert.equal(value, 2);
  assert.equal(formatStoryPoints(value), '2');
  assert.deepEqual(summarizeStoryPoints([{ storyPointsValue: value }]), {
    available: 1,
    missing: 0,
  });
});

test('normalizes a numeric string Story Points value into a number', () => {
  const issue = { fields: { customfield_10016: '2' } };

  const value = extractStoryPoints(issue, 'customfield_10016');

  assert.equal(value, 2);
  assert.equal(typeof value, 'number');
  assert.equal(formatStoryPoints(value), '2');
});

test('uses a different dynamically discovered field ID without hardcoding', () => {
  const issue = { fields: { customfield_10099: 8 } };

  const value = extractStoryPoints(issue, 'customfield_10099');

  assert.equal(value, 8);
  assert.equal(formatStoryPoints(value), '8');
  assert.deepEqual(summarizeStoryPoints([{ storyPointsValue: value }]), {
    available: 1,
    missing: 0,
  });
});

test('treats an invalid string Story Points value as missing', () => {
  const nonNumeric = extractStoryPoints(
    { fields: { customfield_10016: 'abc' } },
    'customfield_10016',
  );
  const negative = extractStoryPoints(
    { fields: { customfield_10016: '-3' } },
    'customfield_10016',
  );
  const emptyString = extractStoryPoints(
    { fields: { customfield_10016: '' } },
    'customfield_10016',
  );

  assert.equal(nonNumeric, null);
  assert.equal(negative, null);
  assert.equal(emptyString, null);
  assert.equal(formatStoryPoints(nonNumeric), 'Missing');
  assert.equal(formatStoryPoints(negative), 'Missing');
  assert.equal(formatStoryPoints(emptyString), 'Missing');
  assert.deepEqual(
    summarizeStoryPoints([
      { storyPointsValue: nonNumeric },
      { storyPointsValue: negative },
      { storyPointsValue: emptyString },
    ]),
    { available: 0, missing: 3 },
  );
});

test('reports missing Story Points when the custom field is absent from issue.fields', () => {
  const issue = { key: 'KAN-1', fields: { summary: 'No story points' } };

  const value = extractStoryPoints(issue, 'customfield_10016');

  assert.equal(value, null);
  assert.equal(formatStoryPoints(value), 'Missing');
  assert.deepEqual(summarizeStoryPoints([{ storyPointsValue: value }]), {
    available: 0,
    missing: 1,
  });
});
