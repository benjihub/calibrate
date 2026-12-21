const assert = require('node:assert/strict');
const test = require('node:test');

const {
  analyzeHistoricalIssues,
  buildIndividualIssueFeedback,
  buildCurrentWorkRiskReport,
  buildSprintEstimationRiskReport,
  classifyObservedOutcome,
  classifyTimeRisk,
} = require('../src/analysis/calibration-engine');

const historicalIssues = [
  { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
  { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 2 },
  { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
];

test('returns a structured calibration result with completeness and evidence', () => {
  const result = analyzeHistoricalIssues(historicalIssues);

  assert.equal(result.schemaVersion, '1.0');
  assert.equal(result.resultType, 'historical-calibration');
  assert.equal(result.time.sampleSize, 3);
  assert.equal(result.time.dataCompleteness.ratio, 1);
  assert.equal(result.time.metrics.actualToEstimatedRatio.evidence.status, 'Verified');
  assert.equal(result.storyPoints.distribution.evidence.status, 'Verified');
  assert.ok(Array.isArray(result.individualIssueFeedback));
  assert.equal(result.individualIssueFeedback.length, 3);
  assert.ok(result.currentWorkRisk);
  assert.equal(result.currentWorkRisk.status, 'empty');
  assert.equal(result.currentWorkRisk.issueCount, 0);
});

test('returns individual calibration separately without changing team calibration', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', assigneeAccountId: 'acct-a', assigneeDisplayName: 'A', originalEstimateSeconds: 100, timeSpentSeconds: 200 },
    { key: 'CAL-2', assigneeAccountId: 'acct-a', assigneeDisplayName: 'A', originalEstimateSeconds: 100, timeSpentSeconds: 100 },
    { key: 'CAL-3', assigneeAccountId: 'acct-a', assigneeDisplayName: 'A', originalEstimateSeconds: 100, timeSpentSeconds: 100 },
  ]);

  assert.equal(result.time.metrics.actualToEstimatedRatio.value, 1);
  assert.equal(result.time.sampleSize, 3);
  assert.equal(result.individualTimeCalibration.assignees.length, 1);
  assert.equal(result.individualTimeCalibration.assignees[0].assignee.accountId, 'acct-a');
  assert.equal(result.individualTimeCalibration.assignees[0].medianRatio, 1);
  assert.equal(result.individualTimeCalibration.assignees[0].validSampleCount, 3);
});

test('individual feedback records the historical outcome and preserves projection evidence', () => {
  const analysis = analyzeHistoricalIssues(historicalIssues);
  const feedback = buildIndividualIssueFeedback({
    issue: { key: 'CAL-4', originalEstimateSeconds: 100, timeSpentSeconds: 150, storyPointsValue: 5 },
    historicalAnalysis: analysis,
  });

  assert.equal(feedback.status, 'available');
  assert.equal(feedback.evidenceStatus, 'Estimate');
  assert.equal(feedback.time.observedOutcome, 'underestimated');
  assert.equal(feedback.time.originalEstimateSeconds, 100);
  assert.equal(feedback.time.actualTimeSeconds, 150);
  assert.equal(feedback.time.observedOutcomeEvidence.status, 'Verified');
  assert.equal(feedback.time.expectedActualSeconds.value, 200);
  assert.equal(feedback.time.expectedActualSeconds.evidence.status, 'Estimate');
  assert.equal(feedback.requiresDeveloperApproval, true);
});

test('individual feedback is explicitly insufficient without a valid estimate or history', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200 },
  ]);
  const feedback = buildIndividualIssueFeedback({
    issue: { key: 'CAL-2', originalEstimateSeconds: 0, storyPointsValue: null },
    historicalAnalysis: analysis,
  });

  assert.equal(feedback.status, 'insufficient-data');
  assert.equal(feedback.evidenceStatus, 'Unknown');
  assert.equal(feedback.time.feedback, null);
  assert.equal(feedback.requiresDeveloperApproval, true);
});

test('current-work risk reports preserve separate Story Point data and approval boundaries', () => {
  const analysis = analyzeHistoricalIssues(historicalIssues);
  const report = buildSprintEstimationRiskReport({
    issues: [
      { key: 'CAL-5', originalEstimateSeconds: 200, storyPointsValue: 5 },
      { key: 'CAL-6', originalEstimateSeconds: 0, storyPointsValue: 3 },
    ],
    historicalAnalysis: analysis,
  });

  assert.equal(report.status, 'available');
  assert.equal(report.summary.underestimationRiskCount, 1);
  assert.equal(report.summary.unknownRiskCount, 1);
  assert.deepEqual(report.storyPoints.values, [5, 3]);
  assert.equal(report.requiresDeveloperApproval, true);
  assert.match(report.storyPoints.note, /not converted/);
});

test('analyzeHistoricalIssues returns individual issue feedback for all issues', () => {
  const result = analyzeHistoricalIssues(historicalIssues);

  assert.equal(result.individualIssueFeedback.length, 3);

  result.individualIssueFeedback.forEach((feedback, index) => {
    const issue = historicalIssues[index];
    assert.equal(feedback.issueKey, issue.key);
    assert.equal(feedback.issueSummary, issue.summary ?? null);
    assert.equal(feedback.issueType, issue.issueType ?? null);
    assert.equal(feedback.evidenceStatus, 'Estimate');
    assert.equal(feedback.requiresDeveloperApproval, true);
    assert.equal(feedback.time.originalEstimateSeconds, issue.originalEstimateSeconds);
    assert.equal(feedback.time.actualTimeSeconds, issue.timeSpentSeconds);
    assert.equal(feedback.recordedActualSeconds, issue.timeSpentSeconds);
    assert.ok(feedback.time.historicalMedianRatio);
    assert.ok(feedback.time.expectedActualSeconds);
    assert.ok(feedback.time.observedOutcome);
    assert.equal(feedback.time.observedOutcomeEvidence.status, 'Verified');
    assert.ok(Array.isArray(feedback.limitations));
    assert.ok(feedback.limitations.length > 0);
  });
});

test('individual feedback classifies observed underestimation, overestimation, and accurate outcomes', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 50, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
  ]);

  assert.deepEqual(
    result.individualIssueFeedback.map((feedback) => feedback.time.observedOutcome),
    ['underestimated', 'overestimated', 'accurate'],
  );
});

test('uses the shared projected risk rule for current work at a 1.10 ratio', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
  ]);
  const sprint = buildSprintEstimationRiskReport({
    issues: [{ key: 'CAL-5', originalEstimateSeconds: 100 }],
    historicalAnalysis: analysis,
  });

  assert.equal(analysis.time.metrics.actualToEstimatedRatio.value, 1.1);
  assert.equal(sprint.risks[0].risk, 'underestimation-risk');
});

test('classifies projected current-work risk consistently above, below, and at the estimate', () => {
  assert.equal(classifyTimeRisk(1.01), 'underestimation-risk');
  assert.equal(classifyTimeRisk(0.99), 'overestimation-risk');
  assert.equal(classifyTimeRisk(1), 'balanced');
  assert.equal(classifyObservedOutcome(100, 110), 'underestimated');
  assert.equal(classifyObservedOutcome(100, 90), 'overestimated');
  assert.equal(classifyObservedOutcome(100, 100), 'accurate');

  [
    { ratio: 1.1, risk: 'underestimation-risk' },
    { ratio: 0.9, risk: 'overestimation-risk' },
    { ratio: 1, risk: 'balanced' },
  ].forEach(({ ratio, risk }) => {
    const analysis = analyzeHistoricalIssues([
      { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 100 * ratio },
      { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 100 * ratio },
      { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100 * ratio },
    ]);
    const sprint = buildSprintEstimationRiskReport({
      issues: [{ key: 'CAL-4', originalEstimateSeconds: 100 }],
      historicalAnalysis: analysis,
    });
    assert.equal(sprint.risks[0].risk, risk);
  });
});

test('historical outcome counts remain independent from projected sprint risk', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 90 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100 },
  ]);

  assert.equal(result.time.metrics.actualToEstimatedRatio.value, 1);
  assert.equal(result.time.patterns.underestimation.count, 1);
  assert.equal(result.time.patterns.overestimation.count, 1);
  assert.equal(result.time.patterns.accurate.count, 1);
  assert.deepEqual(
    result.individualIssueFeedback.map((feedback) => feedback.time.observedOutcome),
    ['underestimated', 'overestimated', 'accurate'],
  );
  assert.deepEqual(result.currentWorkRisk.risks, []);
});

test('current-work risk uses only non-Done issues and cites current keys', () => {
  const historical = analyzeHistoricalIssues([
    { key: 'KAN-1', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'KAN-2', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'KAN-12', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
  ]);
  const risk = buildCurrentWorkRiskReport({
    historicalAnalysis: historical,
    currentIssues: [
      { key: 'KAN-1', status: 'Done', originalEstimateSeconds: 100 },
      { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100, timeSpentSeconds: 20 },
      { key: 'KAN-14', status: 'To Do', originalEstimateSeconds: 100 },
      { key: 'KAN-15', status: 'In Progress', originalEstimateSeconds: 0 },
    ],
  });

  assert.deepEqual(risk.supportingIssueKeys, ['KAN-13', 'KAN-14', 'KAN-15']);
  assert.deepEqual(risk.risks.map((item) => item.issueKey), ['KAN-13', 'KAN-14', 'KAN-15']);
  assert.equal(risk.issueCount, 3);
  assert.equal(risk.risks[0].risk, 'underestimation-risk');
  assert.equal(risk.risks[0].actualTimeSeconds, 20);
  assert.ok(Math.abs(risk.risks[0].projectedExpectedActualSeconds - 110) < 1e-9);
  assert.equal(risk.risks[2].risk, 'unknown');
  assert.equal(historical.time.sampleSize, 3);
  assert.deepEqual(historical.time.metrics.actualToEstimatedRatio.evidence.supportingIssueKeys, ['KAN-1', 'KAN-2', 'KAN-12']);
});

test('historical analysis excludes explicit current-work statuses', () => {
  const result = analyzeHistoricalIssues([
    { key: 'KAN-1', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'KAN-2', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'KAN-3', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100, timeSpentSeconds: 500 },
  ]);

  assert.equal(result.time.sampleSize, 3);
  assert.deepEqual(
    result.individualIssueFeedback.map((feedback) => feedback.issueKey),
    ['KAN-1', 'KAN-2', 'KAN-3'],
  );
});

test('current-work risk is empty without current issues and unsupported without history', () => {
  const historical = analyzeHistoricalIssues([
    { key: 'KAN-1', originalEstimateSeconds: null, timeSpentSeconds: null },
  ]);
  const empty = buildCurrentWorkRiskReport({ historicalAnalysis: historical, currentIssues: [] });
  const unsupported = buildCurrentWorkRiskReport({
    historicalAnalysis: historical,
    currentIssues: [{ key: 'KAN-13', status: 'In Progress', originalEstimateSeconds: 100 }],
  });

  assert.equal(empty.status, 'empty');
  assert.equal(empty.issueCount, 0);
  assert.equal(unsupported.status, 'insufficient-data');
  assert.equal(unsupported.risks[0].risk, 'unknown');
  assert.equal(unsupported.evidenceStatus, 'Unknown');
});

test('missing and zero estimates remain unknown for both feedback paths', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 110 },
  ]);
  const issues = [
    { key: 'CAL-4', originalEstimateSeconds: null },
    { key: 'CAL-5', originalEstimateSeconds: 0 },
  ];

  issues.forEach((issue) => {
    const individual = buildIndividualIssueFeedback({
      issue,
      historicalAnalysis: analysis,
    });
    assert.equal(individual.time.risk, 'unknown');
    assert.equal(individual.evidenceStatus, 'Unknown');
  });

  const sprint = buildSprintEstimationRiskReport({
    issues,
    historicalAnalysis: analysis,
  });
  assert.deepEqual(sprint.risks.map((risk) => risk.risk), ['unknown', 'unknown']);
  assert.deepEqual(sprint.risks.map((risk) => risk.evidenceStatus), ['Unknown', 'Unknown']);
});

test('individual feedback is insufficient-data for missing or zero estimates', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 0, timeSpentSeconds: 100, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: null, timeSpentSeconds: 200, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: null, storyPointsValue: 3 },
  ]);

  const zeroEstimate = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  const missingEstimate = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-2');
  const missingActual = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-3');

  assert.equal(zeroEstimate.status, 'insufficient-data');
  assert.equal(zeroEstimate.evidenceStatus, 'Unknown');
  assert.equal(zeroEstimate.time.feedback, null);

  assert.equal(missingEstimate.status, 'insufficient-data');
  assert.equal(missingEstimate.time.feedback, null);

  assert.equal(missingActual.status, 'insufficient-data');
  assert.equal(missingActual.time.feedback, null);
});

test('individual feedback includes expected actual time only when statistically defensible', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
    { key: 'CAL-4', originalEstimateSeconds: 0, timeSpentSeconds: 100, storyPointsValue: 4 },
  ]);

  const valid = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  const invalid = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-4');

  assert.ok(valid.time.expectedActualSeconds);
  assert.equal(valid.time.expectedActualSeconds.value, 200);
  assert.equal(valid.time.expectedActualSeconds.evidence.status, 'Estimate');

  assert.equal(invalid.time.expectedActualSeconds, undefined);
});

test('current-work risk includes total issues analyzed and risk counts', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 250, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 3 },
    { key: 'CAL-4', originalEstimateSeconds: 0, timeSpentSeconds: 50, storyPointsValue: null },
  ]);

  const risk = buildCurrentWorkRiskReport({
    currentIssues: [
      { key: 'CAL-5', originalEstimateSeconds: 100 },
      { key: 'CAL-6', originalEstimateSeconds: 100 },
      { key: 'CAL-7', originalEstimateSeconds: 100 },
      { key: 'CAL-8', originalEstimateSeconds: 0 },
    ],
    historicalAnalysis: analysis,
  });
  assert.equal(risk.issueCount, 4);
  assert.equal(risk.status, 'available');
  assert.equal(risk.evidenceStatus, 'Estimate');
  assert.equal(risk.summary.knownRiskCount, 3);
  assert.equal(risk.summary.unknownRiskCount, 1);
  assert.equal(risk.summary.underestimationRiskCount, 3);
  assert.equal(risk.summary.overestimationRiskCount, 0);
});

test('current-work risk classifies unknown risk for issues without estimates', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200 },
    { key: 'CAL-2', originalEstimateSeconds: null, timeSpentSeconds: 100 },
  ]);

  const risk = buildCurrentWorkRiskReport({
    currentIssues: [
      { key: 'CAL-1', originalEstimateSeconds: 100 },
      { key: 'CAL-2', originalEstimateSeconds: null },
    ],
    historicalAnalysis: analysis,
  });
  const unknownRisk = risk.risks.find((r) => r.issueKey === 'CAL-2');
  assert.equal(unknownRisk.risk, 'unknown');
  assert.equal(unknownRisk.evidenceStatus, 'Unknown');
});

test('current-work risk keeps Story Points separate from time-based metrics', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5 },
    { key: 'CAL-2', originalEstimateSeconds: 200, timeSpentSeconds: 100, storyPointsValue: 3 },
  ]);

  const risk = buildCurrentWorkRiskReport({
    currentIssues: [
      { key: 'CAL-5', originalEstimateSeconds: 100, storyPointsValue: 5 },
      { key: 'CAL-6', originalEstimateSeconds: 100, storyPointsValue: 3 },
    ],
    historicalAnalysis: analysis,
  });
  assert.deepEqual(risk.storyPoints.values, [5, 3]);
  assert.match(risk.storyPoints.note, /not converted/);
  assert.equal(risk.storyPoints.evidence.status, 'Assumption');
});

test('current-work risk returns insufficient-data when no historical ratio exists', () => {
  const analysis = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: null, timeSpentSeconds: null },
  ]);

  const risk = buildCurrentWorkRiskReport({
    currentIssues: [{ key: 'CAL-2', originalEstimateSeconds: 100 }],
    historicalAnalysis: analysis,
  });
  assert.equal(risk.status, 'insufficient-data');
  assert.equal(risk.evidenceStatus, 'Unknown');
});

test('individual feedback includes supporting issue references in evidence', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 150, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
  ]);

  result.individualIssueFeedback.forEach((feedback) => {
    const ratioEvidence = feedback.time.historicalMedianRatio.evidence;
    assert.ok(Array.isArray(ratioEvidence.supportingIssueKeys));
    assert.ok(ratioEvidence.supportingIssueKeys.length >= 3);
    assert.ok(ratioEvidence.supportingIssueKeys.includes(feedback.issueKey));
    assert.ok(ratioEvidence.confidenceLevel);
    assert.ok(typeof ratioEvidence.sampleSize === 'number');
  });
});

test('individual issue feedback preserves evidence integrity statuses', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 1 },
    { key: 'CAL-2', originalEstimateSeconds: 100, timeSpentSeconds: 300, storyPointsValue: 2 },
    { key: 'CAL-3', originalEstimateSeconds: 100, timeSpentSeconds: 100, storyPointsValue: 3 },
  ]);

  const feedback = result.individualIssueFeedback[0];
  assert.equal(feedback.evidenceStatus, 'Estimate');
  assert.equal(feedback.time.expectedActualSeconds.evidence.status, 'Estimate');
  assert.equal(feedback.storyPoints.evidenceStatus, 'Verified');
  assert.equal(feedback.requiresDeveloperApproval, true);
});

test('backward compatibility: existing time and storyPoints output unchanged', () => {
  const result = analyzeHistoricalIssues(historicalIssues);

  assert.equal(result.schemaVersion, '1.0');
  assert.equal(result.resultType, 'historical-calibration');
  assert.equal(result.time.status, 'verified');
  assert.equal(result.time.metrics.actualToEstimatedRatio.value, 2);
  assert.equal(result.time.metrics.actualToEstimatedRatio.evidence.status, 'Verified');
  assert.equal(result.storyPoints.status, 'verified');
  assert.equal(result.storyPoints.populatedCount, 3);
  assert.deepEqual(result.storyPoints.distribution.frequencies, [
    { value: 1, count: 1 },
    { value: 2, count: 1 },
    { value: 3, count: 1 },
  ]);
});
