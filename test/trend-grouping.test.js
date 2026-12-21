const assert = require('node:assert/strict');
const test = require('node:test');

const {
  groupIssuesByPeriod,
  isValidResolutionDate,
  medianRatioForPeriod,
} = require('../src/frontend/trend-grouping');

test('isValidResolutionDate accepts valid ISO date strings', () => {
  assert.equal(isValidResolutionDate('2026-12-15T10:00:00.000Z'), true);
  assert.equal(isValidResolutionDate('2026-12-15T10:00:00Z'), true);
  assert.equal(isValidResolutionDate('2026-12-15'), true);
});

test('isValidResolutionDate rejects null, undefined, and empty string', () => {
  assert.equal(isValidResolutionDate(null), false);
  assert.equal(isValidResolutionDate(undefined), false);
  assert.equal(isValidResolutionDate(''), false);
});

test('isValidResolutionDate rejects invalid date strings', () => {
  assert.equal(isValidResolutionDate('not-a-date'), false);
  assert.equal(isValidResolutionDate('2026-13-99'), false);
});

test('groupIssuesByPeriod groups valid resolution dates by month', () => {
  const result = groupIssuesByPeriod([
    { key: 'KAN-1', resolutiondate: '2026-11-15T10:00:00.000Z' },
    { key: 'KAN-2', resolutiondate: '2026-11-20T14:30:00.000Z' },
    { key: 'KAN-3', resolutiondate: '2026-12-05T08:00:00.000Z' },
  ]);

  assert.equal(result.periods.length, 2);
  assert.equal(result.excludedCount, 0);

  const nov = result.periods.find(([m]) => m === '2026-11');
  const dec = result.periods.find(([m]) => m === '2026-12');
  assert.ok(nov);
  assert.equal(nov[1].length, 2);
  assert.ok(dec);
  assert.equal(dec[1].length, 1);
});

test('groupIssuesByPeriod excludes issues with missing resolution date', () => {
  const result = groupIssuesByPeriod([
    { key: 'KAN-1', resolutiondate: '2026-11-15T10:00:00.000Z' },
    { key: 'KAN-2' },
    { key: 'KAN-3', resolutiondate: null },
    { key: 'KAN-4', resolutiondate: '' },
  ]);

  assert.equal(result.periods.length, 1);
  assert.equal(result.excludedCount, 3);
  assert.equal(result.periods[0][1][0].key, 'KAN-1');
});

test('groupIssuesByPeriod excludes issues with invalid resolution date', () => {
  const result = groupIssuesByPeriod([
    { key: 'KAN-1', resolutiondate: '2026-11-15T10:00:00.000Z' },
    { key: 'KAN-2', resolutiondate: 'not-a-date' },
    { key: 'KAN-3', resolutiondate: '2026-13-99' },
  ]);

  assert.equal(result.periods.length, 1);
  assert.equal(result.excludedCount, 2);
  assert.equal(result.periods[0][0], '2026-11');
  assert.equal(result.periods[0][1].length, 1);
});

test('groupIssuesByPeriod uses resolutiondate not updated when they differ', () => {
  const result = groupIssuesByPeriod([
    {
      key: 'KAN-1',
      updated: '2026-11-15T10:00:00.000Z',
      resolutiondate: '2026-12-05T08:00:00.000Z',
    },
  ]);

  assert.equal(result.periods.length, 1);
  assert.equal(result.periods[0][0], '2026-12');
  assert.equal(result.periods[0][1][0].key, 'KAN-1');
  assert.equal(result.excludedCount, 0);
});

test('groupIssuesByPeriod handles empty dataset', () => {
  const result = groupIssuesByPeriod([]);

  assert.equal(result.periods.length, 0);
  assert.equal(result.excludedCount, 0);
});

test('medianRatioForPeriod uses the true median for an even-sized period', () => {
  assert.equal(
    medianRatioForPeriod([
      { originalEstimateSeconds: 100, timeSpentSeconds: 100 },
      { originalEstimateSeconds: 100, timeSpentSeconds: 120 },
    ]),
    1.1,
  );
});

test('medianRatioForPeriod keeps a single period observation unchanged', () => {
  assert.equal(
    medianRatioForPeriod([{ originalEstimateSeconds: 100, timeSpentSeconds: 120 }]),
    1.2,
  );
});
