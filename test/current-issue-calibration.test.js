const assert = require('node:assert/strict');
const test = require('node:test');

const { buildCurrentIssueCalibrationModel } = require('../src/frontend/current-issue-calibration');

const historicalIssue = (key, actualTimeSeconds) => ({
  key,
  issueType: 'Story',
  status: 'Done',
  originalEstimateSeconds: 100,
  timeSpentSeconds: actualTimeSeconds,
  storyPointsValue: 3,
});

test('individual model excludes the current issue from portfolio and comparable evidence', () => {
  const model = buildCurrentIssueCalibrationModel({
    currentIssueKey: 'KAN-3',
    currentIssueData: historicalIssue('KAN-3', 1000),
    issues: [
      historicalIssue('KAN-1', 110),
      historicalIssue('KAN-2', 120),
      historicalIssue('KAN-3', 1000),
      historicalIssue('KAN-4', 130),
    ],
  });

  assert.deepEqual(
    model.individualHistoricalIssues.map((issue) => issue.key),
    ['KAN-1', 'KAN-2', 'KAN-4'],
  );
  assert.deepEqual(
    model.portfolioEstimate.historicalMedianRatio.evidence.supportingIssueKeys,
    ['KAN-1', 'KAN-2', 'KAN-4'],
  );
  assert.equal(
    model.comparableMatches.matches.some((match) => match.issueKey === 'KAN-3'),
    false,
  );
});

test('exclusions recalculate the model without retrieving Jira data', () => {
  const base = {
    currentIssueKey: 'KAN-9',
    currentIssueData: historicalIssue('KAN-9', 100),
    issues: [
      historicalIssue('KAN-1', 100),
      historicalIssue('KAN-2', 200),
      historicalIssue('KAN-3', 300),
      historicalIssue('KAN-4', 400),
    ],
  };
  const included = buildCurrentIssueCalibrationModel(base);
  const excluded = buildCurrentIssueCalibrationModel({
    ...base,
    excludedIssueKeys: ['KAN-4'],
  });

  assert.notEqual(
    included.comparableEstimate.estimatedActualSeconds,
    excluded.comparableEstimate.estimatedActualSeconds,
  );
  assert.equal(excluded.comparableEstimate.evidence.supportingIssueKeys.includes('KAN-4'), false);
});
