const assert = require('node:assert/strict');
const test = require('node:test');

const {
  extractTimeTracking,
  formatDuration,
} = require('../src/frontend/time-tracking');

test('maps populated Jira time fields from seconds and formats them', () => {
  const tracking = extractTimeTracking({
    timeoriginalestimate: 427500,
    timespent: 3600,
    timeestimate: 28800,
  });

  assert.deepEqual(tracking, {
    originalEstimateSeconds: 427500,
    timeSpentSeconds: 3600,
    remainingEstimateSeconds: 28800,
    originalEstimate: '2w 4d 6h 45m',
    timeSpent: '1h',
    remainingEstimate: '1d',
  });
});

test('preserves zero time values instead of treating them as missing', () => {
  const tracking = extractTimeTracking({
    timeoriginalestimate: 0,
    timespent: 0,
    timeestimate: 0,
  });

  assert.equal(tracking.originalEstimateSeconds, 0);
  assert.equal(tracking.timeSpentSeconds, 0);
  assert.equal(tracking.remainingEstimateSeconds, 0);
  assert.equal(tracking.originalEstimate, '0m');
  assert.equal(tracking.timeSpent, '0m');
  assert.equal(tracking.remainingEstimate, '0m');
});

test('displays Missing when Jira does not return time-tracking fields', () => {
  const tracking = extractTimeTracking({});

  assert.equal(tracking.originalEstimateSeconds, null);
  assert.equal(tracking.timeSpentSeconds, null);
  assert.equal(tracking.remainingEstimateSeconds, null);
  assert.equal(tracking.originalEstimate, 'Missing');
  assert.equal(tracking.timeSpent, 'Missing');
  assert.equal(tracking.remainingEstimate, 'Missing');
  assert.equal(formatDuration(null), 'Missing');
});

test('supports Jira responses that return time values inside timetracking', () => {
  const tracking = extractTimeTracking({
    timetracking: {
      originalEstimate: '2w 4d 6h 45m',
      originalEstimateSeconds: 427500,
      timeSpent: '1h',
      timeSpentSeconds: 3600,
      remainingEstimate: '0m',
      remainingEstimateSeconds: 0,
    },
  });

  assert.equal(tracking.originalEstimateSeconds, 427500);
  assert.equal(tracking.originalEstimate, '2w 4d 6h 45m');
  assert.equal(tracking.timeSpentSeconds, 3600);
  assert.equal(tracking.timeSpent, '1h');
  assert.equal(tracking.remainingEstimateSeconds, 0);
  assert.equal(tracking.remainingEstimate, '0m');
});
