const assert = require('node:assert/strict');
const test = require('node:test');

const {
  analyzeRetrievedHistoricalIssues,
  fingerprintHistoricalIssues,
  hasTimeTrackingData,
  filterHistoricalIssuesForIndividualCalibration,
  analyzeIndividualTimeCalibration,
} = require('../src/frontend/historical-analysis');

const issues = [
  { key: 'CAL-1', issueType: 'Story', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 1 },
  { key: 'CAL-2', issueType: 'Story', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 2 },
  { key: 'CAL-3', issueType: 'Story', originalEstimateSeconds: 100, timeSpentSeconds: 150, storyPointsValue: null },
];

test('validates retrieved issues and connects them to both calibration analyses', () => {
  const result = analyzeRetrievedHistoricalIssues(issues);

  assert.equal(result.error, null);
  assert.equal(result.validation.totalCount, 3);
  assert.equal(result.validation.invalidIssues.length, 0);
  assert.equal(result.analysis.time.sampleSize, 3);
  assert.equal(result.analysis.storyPoints.populatedCount, 2);
  assert.equal(result.analysis.time.metrics.actualToEstimatedRatio.evidence.status, 'Verified');
  assert.equal(result.analysis.storyPoints.variation.evidence.status, 'Unknown');
});

test('preserves available information while reporting insufficient samples', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: null, timeSpentSeconds: null, storyPointsValue: 3 },
  ]);

  assert.equal(result.analysis.time.status, 'insufficient-data');
  assert.equal(result.analysis.time.metrics.actualToEstimatedRatio.value, null);
  assert.equal(result.analysis.storyPoints.status, 'insufficient-data');
  assert.deepEqual(result.analysis.storyPoints.distribution.frequencies, [{ value: 3, count: 1 }]);
});

test('returns an understandable analysis error when the engine fails', () => {
  const result = analyzeRetrievedHistoricalIssues(issues, () => {
    throw new Error('test engine failure');
  });

  assert.equal(result.analysis, null);
  assert.equal(result.error, 'Historical analysis failed: test engine failure');
  assert.equal(result.validation.invalidIssues.length, 0);
});

test('uses the same fingerprint when retrieved analysis data is reordered', () => {
  assert.equal(
    fingerprintHistoricalIssues(issues),
    fingerprintHistoricalIssues([...issues].reverse()),
  );
});

test('changes the analysis fingerprint when current assignee attribution changes', () => {
  const assigned = [{ ...issues[0], assigneeAccountId: 'acct-a', assigneeDisplayName: 'A' }];
  const reassigned = [{ ...assigned[0], assigneeAccountId: 'acct-b', assigneeDisplayName: 'B' }];

  assert.notEqual(
    fingerprintHistoricalIssues(assigned),
    fingerprintHistoricalIssues(reassigned),
  );
});

test('distinguishes absent time-tracking data from real zero values', () => {
  assert.equal(hasTimeTrackingData([{ key: 'CAL-1' }]), false);
  assert.equal(hasTimeTrackingData([{ key: 'CAL-1', timeSpentSeconds: 0 }]), true);
  assert.equal(hasTimeTrackingData([{ key: 'CAL-1', remainingEstimateSeconds: 0 }]), true);
});

test('individual calibration excludes the current completed issue from its evidence sample', () => {
  const historical = [
    { key: 'KAN-1', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'KAN-2', originalEstimateSeconds: 100, timeSpentSeconds: 120 },
    { key: 'KAN-3', originalEstimateSeconds: 100, timeSpentSeconds: 130 },
    { key: 'KAN-4', originalEstimateSeconds: 100, timeSpentSeconds: 1000 },
  ];

  assert.deepEqual(
    filterHistoricalIssuesForIndividualCalibration(historical, 'KAN-4').map((issue) => issue.key),
    ['KAN-1', 'KAN-2', 'KAN-3'],
  );

  const individualTime = analyzeIndividualTimeCalibration(historical, 'KAN-4');
  assert.equal(individualTime.metrics.actualToEstimatedRatio.value, 1.2);
  assert.deepEqual(
    individualTime.metrics.actualToEstimatedRatio.evidence.supportingIssueKeys,
    ['KAN-1', 'KAN-2', 'KAN-3'],
  );
});

test('analysis output includes individual issue feedback array instead of null', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
  ]);

  assert.equal(result.error, null);
  assert.ok(Array.isArray(result.analysis.individualIssueFeedback));
  assert.equal(result.analysis.individualIssueFeedback.length, 3);
});

test('individual issue feedback includes enriched issue fields', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', summary: 'Test story', issueType: 'Story', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
  ]);

  const feedback = result.analysis.individualIssueFeedback[0];
  assert.equal(feedback.issueKey, 'CAL-1');
  assert.equal(feedback.issueSummary, 'Test story');
  assert.equal(feedback.issueType, 'Story');
  assert.equal(feedback.recordedActualSeconds, 200);
});

test('historical outcomes remain separate from projected sprint risk', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 50 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100 },
  ], undefined, [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100 },
    { key: 'KAN-14', status: 'In Progress', originalEstimateSeconds: 100 },
  ]);

  assert.deepEqual(
    result.analysis.individualIssueFeedback.map((feedback) => feedback.time.observedOutcome),
    ['underestimated', 'overestimated', 'accurate'],
  );
  assert.deepEqual(
    result.analysis.individualIssueFeedback.map((feedback) => feedback.recordedActualSeconds),
    [200, 50, 100],
  );
  assert.deepEqual(
    result.analysis.currentWorkRisk.risks.map((risk) => risk.risk),
    ['balanced', 'balanced'],
  );
  assert.deepEqual(result.analysis.currentWorkRisk.supportingIssueKeys, ['KAN-13', 'KAN-14']);
  assert.equal(result.analysis.currentWorkRisk.summary.underestimationRiskCount, 0);
  assert.equal(result.analysis.currentWorkRisk.summary.overestimationRiskCount, 0);
});

test('historical metrics use KAN-1 through KAN-12, not current KAN-13 through KAN-15', () => {
  const historicalIssues = Array.from({ length: 12 }, (_, index) => ({
    key: `KAN-${index + 1}`,
    status: 'Done',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 110,
  }));
  const currentIssues = [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100, timeSpentSeconds: 5 },
    { key: 'KAN-14', status: 'In Progress', originalEstimateSeconds: 100, timeSpentSeconds: 5 },
    { key: 'KAN-15', status: 'In Progress', originalEstimateSeconds: 100, timeSpentSeconds: 5 },
  ];
  const result = analyzeRetrievedHistoricalIssues(historicalIssues, undefined, currentIssues);

  assert.equal(result.analysis.time.sampleSize, 12);
  assert.equal(result.analysis.time.metrics.actualToEstimatedRatio.value, 1.1);
  assert.deepEqual(
    result.analysis.time.metrics.actualToEstimatedRatio.evidence.supportingIssueKeys,
    historicalIssues.map((issue) => issue.key),
  );
  assert.deepEqual(result.analysis.currentWorkRisk.supportingIssueKeys, ['KAN-13', 'KAN-14', 'KAN-15']);
  assert.equal(result.analysis.currentWorkRisk.risks[0].risk, 'underestimation-risk');
});

test('individual issue feedback handles missing optional fields gracefully', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200 },
  ]);

  const feedback = result.analysis.individualIssueFeedback[0];
  assert.equal(feedback.issueSummary, null);
  assert.equal(feedback.issueType, null);
  // Aggregate history is insufficient, but this issue has a valid observed outcome.
  assert.equal(feedback.status, 'available');
  assert.equal(feedback.evidenceStatus, 'Verified');
  assert.equal(feedback.time.observedOutcome, 'underestimated');
  assert.equal(feedback.time.actualTimeSeconds, 200);
  assert.equal(feedback.requiresDeveloperApproval, true);
});

test('analysis output includes current-work risk object instead of null', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
  ], undefined, [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100 },
  ]);

  assert.equal(result.error, null);
  assert.ok(result.analysis.currentWorkRisk);
  assert.equal(result.analysis.currentWorkRisk.status, 'available');
  assert.equal(result.analysis.currentWorkRisk.evidenceStatus, 'Estimate');
  assert.equal(result.analysis.currentWorkRisk.requiresDeveloperApproval, true);
});

test('current-work risk includes summary counts and per-issue risks', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 250, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 3 },
    { key: 'CAL-4', originalEstimateSeconds: 0, timeSpentSeconds: 50, storyPointsValue: null },
  ], undefined, [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100 },
    { key: 'KAN-14', status: 'In Progress', originalEstimateSeconds: 100 },
    { key: 'KAN-15', status: 'In Progress', originalEstimateSeconds: 100 },
    { key: 'KAN-16', status: 'In Progress', originalEstimateSeconds: 0 },
  ]);

  const risk = result.analysis.currentWorkRisk;
  assert.equal(risk.issueCount, 4);
  assert.equal(risk.summary.knownRiskCount, 3);
  assert.equal(risk.summary.unknownRiskCount, 1);
  assert.equal(risk.summary.underestimationRiskCount, 3);
  assert.equal(risk.summary.overestimationRiskCount, 0);
  assert.equal(risk.risks.length, 4);
});

test('current-work risk keeps Story Points separate from time metrics', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 5 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 250, storyPointsValue: 3 },
  ], undefined, [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100, storyPointsValue: 5 },
    { key: 'KAN-14', status: 'In Progress', originalEstimateSeconds: 100, storyPointsValue: 3 },
  ]);

  const risk = result.analysis.currentWorkRisk;
  assert.deepEqual(risk.storyPoints.values, [5, 3]);
  assert.match(risk.storyPoints.note, /not converted/);
  assert.equal(risk.storyPoints.evidence.status, 'Assumption');
});

test('individual issue feedback reports insufficient data when evidence is missing', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 0, timeSpentSeconds: 100, storyPointsValue: null },
    { key: 'CAL-2', originalEstimateSeconds: null, timeSpentSeconds: 200, storyPointsValue: null },
  ]);

  result.analysis.individualIssueFeedback.forEach((feedback) => {
    assert.equal(feedback.status, 'insufficient-data');
    assert.equal(feedback.evidenceStatus, 'Unknown');
    assert.equal(feedback.time.feedback, null);
    assert.equal(feedback.requiresDeveloperApproval, true);
  });
});

test('current-work risk reports insufficient data when no historical ratio exists', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: null, timeSpentSeconds: null },
  ], undefined, [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100 },
  ]);

  assert.equal(result.analysis.currentWorkRisk.status, 'insufficient-data');
  assert.equal(result.analysis.currentWorkRisk.evidenceStatus, 'Unknown');
});

test('empty issues array produces no analysis errors and empty feedback', () => {
  const result = analyzeRetrievedHistoricalIssues([]);

  assert.equal(result.error, null);
  assert.equal(result.validation.totalCount, 0);
  assert.equal(result.validation.invalidIssues.length, 0);
  assert.equal(result.analysis.time.status, 'insufficient-data');
  assert.equal(result.analysis.storyPoints.status, 'insufficient-data');
  assert.deepEqual(result.analysis.individualIssueFeedback, []);
  assert.equal(result.analysis.currentWorkRisk.issueCount, 0);
});

test('single issue with valid time data produces insufficient-data evidence', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
  ]);

  assert.equal(result.analysis.time.status, 'insufficient-data');
  assert.equal(result.analysis.time.metrics.actualToEstimatedRatio.value, null);
  assert.equal(result.analysis.storyPoints.status, 'insufficient-data');
  assert.equal(result.analysis.storyPoints.populatedCount, 1);
  assert.equal(result.analysis.individualIssueFeedback[0].status, 'available');
  assert.equal(result.analysis.individualIssueFeedback[0].time.observedOutcome, 'underestimated');
});

test('two issues with valid time data still produce insufficient-data evidence', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 150, storyPointsValue: 2 },
  ]);

  assert.equal(result.analysis.time.status, 'insufficient-data');
  assert.equal(result.analysis.time.metrics.actualToEstimatedRatio.value, null);
  assert.equal(result.analysis.storyPoints.status, 'insufficient-data');
});

test('three issues with valid time data produce verified evidence', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
  ]);

  assert.equal(result.analysis.time.status, 'verified');
  assert.equal(result.analysis.time.metrics.actualToEstimatedRatio.value, 2);
  assert.equal(result.analysis.storyPoints.status, 'verified');
  assert.equal(result.analysis.storyPoints.populatedCount, 3);
});

test('individual issue feedback remains functional with mixed valid and insufficient issues', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
    { key: 'CAL-4', originalEstimateSeconds: 0, timeSpentSeconds: 50, storyPointsValue: null },
  ]);

  assert.equal(result.analysis.individualIssueFeedback.length, 4);
  const validFeedback = result.analysis.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  const insufficientFeedback = result.analysis.individualIssueFeedback.find((f) => f.issueKey === 'CAL-4');

  assert.equal(validFeedback.evidenceStatus, 'Estimate');
  assert.equal(insufficientFeedback.status, 'insufficient-data');
  assert.equal(insufficientFeedback.evidenceStatus, 'Unknown');
  assert.equal(insufficientFeedback.time.feedback, null);
});

test('current-work risk remains functional with mixed valid and insufficient issues', () => {
  const result = analyzeRetrievedHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
    { key: 'CAL-4', originalEstimateSeconds: 0, timeSpentSeconds: 50, storyPointsValue: null },
  ], undefined, [
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100, storyPointsValue: 1 },
    { key: 'KAN-14', status: 'In Progress', originalEstimateSeconds: 100, storyPointsValue: 2 },
    { key: 'KAN-15', status: 'In Progress', originalEstimateSeconds: 100, storyPointsValue: 3 },
    { key: 'KAN-16', status: 'In Progress', originalEstimateSeconds: 0 },
  ]);

  const risk = result.analysis.currentWorkRisk;
  assert.equal(risk.issueCount, 4);
  assert.equal(risk.summary.knownRiskCount, 3);
  assert.equal(risk.summary.unknownRiskCount, 1);
  assert.equal(risk.summary.underestimationRiskCount, 3);
  assert.equal(risk.summary.overestimationRiskCount, 0);
  assert.deepEqual(risk.storyPoints.values, [1, 2, 3]);
});
