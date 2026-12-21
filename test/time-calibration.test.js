const assert = require('node:assert/strict');
const test = require('node:test');

const { analyzeTimeCalibration } = require('../src/analysis/time-calibration');

const issue = (key, originalEstimateSeconds, timeSpentSeconds) => ({
  key,
  originalEstimateSeconds,
  timeSpentSeconds,
  remainingEstimateSeconds: 0,
});

test('calculates accurate ratios, errors, median, and completion percentiles', () => {
  const result = analyzeTimeCalibration([
    issue('CAL-1', 100, 100),
    issue('CAL-2', 200, 400),
    issue('CAL-3', 300, 150),
  ]);

  assert.equal(result.status, 'verified');
  assert.equal(result.metrics.actualToEstimatedRatio.value, 1);
  assert.equal(result.metrics.estimationError.value.medianRelative, 0);
  assert.equal(result.completionEstimates.p50ActualSeconds.value, 150);
  assert.equal(result.completionEstimates.p80ActualSeconds.value, 300);
  assert.equal(result.metrics.actualToEstimatedRatio.evidence.status, 'Verified');
});

test('identifies underestimation and overestimation patterns', () => {
  const result = analyzeTimeCalibration([
    issue('CAL-1', 100, 200),
    issue('CAL-2', 200, 100),
    issue('CAL-3', 100, 100),
  ]);

  assert.equal(result.patterns.underestimation.count, 1);
  assert.equal(result.patterns.overestimation.count, 1);
  assert.equal(result.patterns.accurate.count, 1);
  assert.deepEqual(result.patterns.underestimation.evidence.supportingIssueKeys, ['CAL-1']);
  assert.deepEqual(result.patterns.overestimation.evidence.supportingIssueKeys, ['CAL-2']);
});

test('classifies using the raw ratio rather than a rounded display value', () => {
  const result = analyzeTimeCalibration([
    issue('CAL-1', 100000, 100001),
    issue('CAL-2', 100, 100),
    issue('CAL-3', 200, 200),
  ]);

  assert.equal(result.perIssue[0].actualToEstimatedRatio, 1.00001);
  assert.equal(result.patterns.underestimation.count, 1);
  assert.equal(result.patterns.accurate.count, 2);
});

test('excludes zero and missing original estimates from ratio calculations', () => {
  const result = analyzeTimeCalibration([
    issue('CAL-1', 0, 100),
    issue('CAL-2', null, 200),
    issue('CAL-3', 100, 100),
  ]);

  assert.equal(result.exclusions.zeroOriginalEstimate, 1);
  assert.equal(result.exclusions.missingOriginalEstimate, 1);
  assert.equal(result.perIssue[0].actualToEstimatedRatio, null);
  assert.equal(result.perIssue[1].actualToEstimatedRatio, null);
  assert.equal(result.perIssue[2].actualToEstimatedRatio, 1);
  assert.equal(result.metrics.actualToEstimatedRatio.value, null);
  assert.equal(result.status, 'insufficient-data');
});

test('does not treat missing or zero actual time as the same value', () => {
  const result = analyzeTimeCalibration([
    issue('CAL-1', 100, null),
    issue('CAL-2', 100, 0),
    issue('CAL-3', 100, 100),
  ]);

  assert.equal(result.exclusions.missingTimeSpent, 1);
  assert.equal(result.perIssue[0].timeSpentSeconds, null);
  assert.equal(result.perIssue[0].actualToEstimatedRatio, null);
  assert.equal(result.perIssue[1].timeSpentSeconds, 0);
  assert.equal(result.perIssue[1].actualToEstimatedRatio, 0);
});

test('returns explicit insufficient-data results for small samples', () => {
  const result = analyzeTimeCalibration([issue('CAL-1', 100, 200)]);

  assert.equal(result.status, 'insufficient-data');
  assert.equal(result.metrics.actualToEstimatedRatio.value, null);
  assert.equal(result.completionEstimates.p50ActualSeconds.value, null);
  assert.equal(result.metrics.actualToEstimatedRatio.evidence.status, 'Unknown');
  assert.equal(result.metrics.actualToEstimatedRatio.evidence.confidenceLevel, 'Insufficient');
});
