const assert = require('node:assert/strict');
const test = require('node:test');

const {
  analyzeIndividualTimeCalibration,
  exclusionReasons,
} = require('../src/analysis/individual-time-calibration');

const issue = (key, accountId, displayName, estimate, actual) => ({
  key,
  assigneeAccountId: accountId,
  assigneeDisplayName: displayName,
  originalEstimateSeconds: estimate,
  timeSpentSeconds: actual,
});

test('groups completed issues by stable assignee account ID and calculates median ratios', () => {
  const result = analyzeIndividualTimeCalibration([
    issue('KAN-1', 'acct-alice', 'Alice', 100, 100),
    issue('KAN-2', 'acct-alice', 'Alice', 100, 200),
    issue('KAN-3', 'acct-bob', 'Bob', 100, 300),
    issue('KAN-4', 'acct-bob', 'Changed Bob name', 100, 400),
    issue('KAN-5', null, null, 100, 100),
  ]);

  assert.deepEqual(
    result.assignees.map((group) => group.assignee.accountId),
    ['acct-alice', 'acct-bob', null],
  );
  assert.equal(result.assignees[0].validSampleCount, 2);
  assert.equal(result.assignees[0].medianRatio, 1.5);
  assert.equal(result.assignees[0].sufficiency, 'preliminary');
  assert.equal(result.assignees[1].validSampleCount, 2);
  assert.equal(result.assignees[1].medianRatio, 3.5);
  assert.equal(result.assignees[2].assignee.displayName, null);
  assert.equal(result.assignees[2].medianRatio, 1);
});

test('uses existing three-record threshold for sufficient evidence', () => {
  const result = analyzeIndividualTimeCalibration([
    issue('KAN-1', 'acct-alice', 'Alice', 100, 100),
    issue('KAN-2', 'acct-alice', 'Alice', 100, 200),
    issue('KAN-3', 'acct-alice', 'Alice', 100, 300),
  ]);

  const group = result.assignees[0];
  assert.equal(group.validSampleCount, 3);
  assert.equal(group.sufficiency, 'sufficient');
  assert.equal(group.evidence.status, 'Verified');
  assert.deepEqual(group.supportingIssueKeys, ['KAN-1', 'KAN-2', 'KAN-3']);
});

test('keeps preliminary and insufficient evidence distinct without changing evidence status rules', () => {
  const result = analyzeIndividualTimeCalibration([
    issue('KAN-1', 'acct-preliminary', 'Preliminary', 100, 200),
    issue('KAN-2', 'acct-empty', 'Empty', null, 200),
  ]);

  const preliminary = result.assignees.find((group) => group.assignee.accountId === 'acct-preliminary');
  const empty = result.assignees.find((group) => group.assignee.accountId === 'acct-empty');

  assert.equal(preliminary.sufficiency, 'preliminary');
  assert.equal(preliminary.medianRatio, 2);
  assert.equal(preliminary.evidence.status, 'Unknown');
  assert.equal(empty.sufficiency, 'insufficient');
  assert.equal(empty.medianRatio, null);
  assert.equal(empty.evidence.status, 'Unknown');
});

test('reports exclusion reasons and keeps zero actual time valid', () => {
  const result = analyzeIndividualTimeCalibration([
    issue('KAN-1', 'acct-a', 'A', 0, 100),
    issue('KAN-2', 'acct-a', 'A', 100, null),
    issue('KAN-3', 'acct-a', 'A', 100, 0),
  ]);

  const group = result.assignees[0];
  assert.equal(group.validSampleCount, 1);
  assert.equal(group.medianRatio, 0);
  assert.deepEqual(group.excludedRecords, [
    { issueKey: 'KAN-1', reasons: ['Zero original estimate'] },
    { issueKey: 'KAN-2', reasons: ['Missing time spent'] },
  ]);
  assert.deepEqual(exclusionReasons(issue('KAN-4', 'acct-a', 'A', 'bad', 100)), ['Invalid original estimate']);
});
