const {
  makeAssumptionEvidence,
  makeIndividualEvidence,
  makeEstimateEvidence,
  makeEvidence,
} = require('./evidence');
const { analyzeStoryPointCalibration } = require('./story-point-calibration');
const { analyzeTimeCalibration } = require('./time-calibration');
const { analyzeIndividualTimeCalibration } = require('./individual-time-calibration');
const { readNullableNumber, readStoryPoints } = require('./data-validation');
const { matchComparableIssues } = require('./comparable-matching');
const { analyzeRoleCalibrations } = require('./work-profiles');
const { analyzeTeamCalibrations } = require('./team-calibration');
const { CALIBRATION_SCHEMA_VERSION } = require('./schemas');

const classifyTimeRisk = (ratio) => {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    return 'unknown';
  }

  if (ratio > 1) {
    return 'underestimation-risk';
  }

  if (ratio < 1) {
    return 'overestimation-risk';
  }

  return 'balanced';
};

const classifyObservedOutcome = (originalEstimateSeconds, actualTimeSeconds) => {
  if (
    typeof originalEstimateSeconds !== 'number'
    || !Number.isFinite(originalEstimateSeconds)
    || originalEstimateSeconds <= 0
    || typeof actualTimeSeconds !== 'number'
    || !Number.isFinite(actualTimeSeconds)
    || actualTimeSeconds < 0
  ) {
    return 'unknown';
  }

  if (actualTimeSeconds > originalEstimateSeconds) {
    return 'underestimated';
  }

  if (actualTimeSeconds < originalEstimateSeconds) {
    return 'overestimated';
  }

  return 'accurate';
};

const observedOutcomeRisk = (outcome) => {
  switch (outcome) {
    case 'underestimated':
      return 'underestimation-risk';
    case 'overestimated':
      return 'overestimation-risk';
    case 'accurate':
      return 'balanced';
    case 'unknown':
    default:
      return 'unknown';
  }
};

const isHistoricalCompletedIssue = (issue) => {
  const category = String(issue?.statusCategory ?? '').toLowerCase();
  const status = String(issue?.status ?? '').toLowerCase();
  // Older normalized fixtures may not carry status metadata. They remain
  // eligible when no status was supplied; explicit non-Done work does not.
  if (!category && (!status || status === 'missing status')) {
    return true;
  }
  return category === 'done' || status === 'done';
};

const analyzeHistoricalIssues = (issues, options = {}) => {
  const issueList = (Array.isArray(issues) ? issues : []).filter(isHistoricalCompletedIssue);
  const time = analyzeTimeCalibration(issueList, options);
  const storyPoints = analyzeStoryPointCalibration(issueList, options);
  const individualTimeCalibration = analyzeIndividualTimeCalibration(issueList, options);
  const roleCalibration = analyzeRoleCalibrations(
    issueList,
    options.profileConfiguration,
    options,
  );
  const teamCalibration = analyzeTeamCalibrations(
    { teams: options.teamConfiguration?.teams ?? [] },
    issueList,
    options,
  );
  const historicalAnalysis = { time, storyPoints, teamCalibration };

  const individualIssueFeedback = issueList.map((issue) => {
    const feedback = buildIndividualIssueFeedback({ issue, historicalAnalysis });
    const comparableMatches = matchComparableIssues(issue, issueList);
    return {
      ...feedback,
      issueSummary: issue?.summary ?? null,
      issueType: issue?.issueType ?? null,
      recordedActualSeconds: readNullableNumber(issue, 'timeSpentSeconds'),
      comparableMatches,
    };
  });

  const currentWorkRisk = buildCurrentWorkRiskReport({
    currentIssues: options.currentIssues,
    historicalAnalysis,
  });

  return {
    schemaVersion: CALIBRATION_SCHEMA_VERSION,
    resultType: 'historical-calibration',
    time,
    storyPoints,
    individualTimeCalibration,
    roleCalibration,
    teamCalibration,
    individualIssueFeedback,
    currentWorkRisk,
    // Compatibility alias for existing consumers. It now contains only the
    // explicitly supplied current-work report, never historical issues.
    sprintEstimationRisk: currentWorkRisk,
  };
};

const buildIndividualIssueFeedback = ({ issue, historicalAnalysis }) => {
  const estimateSeconds = readNullableNumber(issue, 'originalEstimateSeconds');
  const actualTimeSeconds = readNullableNumber(issue, 'timeSpentSeconds');
  const storyPoints = readStoryPoints(issue);
  const ratioClaim = historicalAnalysis?.time?.metrics?.actualToEstimatedRatio;
  const hasHistoricalRatio = classifyTimeRisk(ratioClaim?.value) !== 'unknown';
  const observedOutcome = classifyObservedOutcome(estimateSeconds, actualTimeSeconds);
  const hasObservedOutcome = observedOutcome !== 'unknown';

  if (!hasObservedOutcome) {
    return {
      status: 'insufficient-data',
      evidenceStatus: 'Unknown',
      issueKey: issue?.key ?? null,
      time: {
        originalEstimateSeconds: estimateSeconds,
        actualTimeSeconds,
        feedback: null,
        observedOutcome,
        risk: 'unknown',
      },
      storyPoints: {
        value: storyPoints,
        evidenceStatus: storyPoints === null ? 'Unknown' : 'Verified',
        note: 'Story Points remain separate from time-based analysis.',
      },
      limitations: ['No evidence-backed time calibration feedback is available for this issue yet.'],
      requiresDeveloperApproval: true,
    };
  }

  const observedOutcomeEvidence = makeIndividualEvidence(issue?.key, [
    'Observed outcome compares recorded Jira time with the original estimate.',
  ]);
  const time = {
    originalEstimateSeconds: estimateSeconds,
    actualTimeSeconds,
    observedOutcome,
    observedOutcomeEvidence,
    // Keep the existing risk field as a compatibility alias for consumers that
    // still expect the observed under/over/balanced classification.
    risk: observedOutcomeRisk(observedOutcome),
  };

  if (hasHistoricalRatio) {
    const ratio = ratioClaim.value;
    const expectedActualSeconds = estimateSeconds * ratio;
    time.historicalMedianRatio = ratioClaim;
    // Retained for compatibility; the panel does not present this as the
    // observed outcome of the completed issue.
    time.expectedActualSeconds = {
      value: expectedActualSeconds,
      evidence: makeEstimateEvidence(ratioClaim.evidence, [
        'This is a deterministic estimate based on the historical median ratio.',
      ]),
    };
  }

  return {
    status: 'available',
    evidenceStatus: hasHistoricalRatio ? 'Estimate' : 'Verified',
    issueKey: issue?.key ?? null,
    time,
    storyPoints: {
      value: storyPoints,
      evidenceStatus: storyPoints === null ? 'Unknown' : 'Verified',
      note: 'Story Points remain separate from time-based analysis and were not converted.',
    },
    limitations: ['Historical ratios do not guarantee the outcome for a new issue.'],
    requiresDeveloperApproval: true,
  };
};

const buildCurrentWorkRiskReport = ({ currentIssues, historicalAnalysis }) => {
  const ratioClaim = historicalAnalysis?.time?.metrics?.actualToEstimatedRatio;
  const hasHistoricalRatio = classifyTimeRisk(ratioClaim?.value) !== 'unknown';
  const issues = (Array.isArray(currentIssues) ? currentIssues : [])
    .filter((issue) => {
      const category = String(issue?.statusCategory ?? '').toLowerCase();
      const status = String(issue?.status ?? '').toLowerCase();
      return category !== 'done' && status !== 'done';
    });
  const currentIssueKeys = issues.map((issue) => issue?.key).filter(Boolean);
  const risks = issues.map((issue) => {
    const estimateSeconds = readNullableNumber(issue, 'originalEstimateSeconds');
    const actualTimeSeconds = readNullableNumber(issue, 'timeSpentSeconds');

    if (!hasHistoricalRatio || estimateSeconds === null || estimateSeconds <= 0) {
      return {
        issueKey: issue?.key ?? null,
        risk: 'unknown',
        evidenceStatus: 'Unknown',
        originalEstimateSeconds: estimateSeconds,
        actualTimeSeconds,
      };
    }

    // This is a projected signal from the historical median, not an observed outcome.
    const risk = classifyTimeRisk(ratioClaim.value);

    return {
      issueKey: issue?.key ?? null,
      risk,
      evidenceStatus: 'Estimate',
      originalEstimateSeconds: estimateSeconds,
      actualTimeSeconds,
      historicalMedianRatio: ratioClaim.value,
      projectedExpectedActualSeconds: estimateSeconds * ratioClaim.value,
    };
  });
  const knownRisks = risks.filter((risk) => risk.risk !== 'unknown');
  const storyPoints = issues
    .map(readStoryPoints)
    .filter((value) => value !== null);
  const evidence = hasHistoricalRatio
    ? makeEvidence({
      sampleSize: knownRisks.length,
      totalSampleSize: issues.length,
      supportingIssueKeys: currentIssueKeys,
      minimumSampleSize: 1,
      statusWhenSufficient: 'Estimate',
      limitations: [
        'Risk is projected from the historical median ratio; it is not an observed current outcome.',
        'Actual time already logged is shown separately and is not used as a completed outcome.',
      ],
    })
    : makeEvidence({
      sampleSize: 0,
      totalSampleSize: issues.length,
      supportingIssueKeys: currentIssueKeys,
      limitations: ['Historical calibration is insufficient for a current-work projection.'],
    });
  const status = issues.length === 0
    ? 'empty'
    : !hasHistoricalRatio || knownRisks.length === 0
      ? 'insufficient-data'
      : 'available';

  return {
    status,
    evidenceStatus: evidence.status,
    sampleSize: issues.length,
    historicalSampleSize: historicalAnalysis?.time?.sampleSize ?? 0,
    issueCount: risks.length,
    supportingIssueKeys: currentIssueKeys,
    risks,
    evidence,
    historicalBaseline: ratioClaim ?? null,
    summary: {
      knownRiskCount: knownRisks.length,
      unknownRiskCount: risks.length - knownRisks.length,
      underestimationRiskCount: knownRisks.filter((risk) => risk.risk === 'underestimation-risk').length,
      overestimationRiskCount: knownRisks.filter((risk) => risk.risk === 'overestimation-risk').length,
    },
    storyPoints: {
      values: storyPoints,
      note: 'Story Points are reported separately and are not converted into time.',
      evidence: makeAssumptionEvidence({
        limitations: ['A Story Point total is descriptive only until calibrated with sufficient historical evidence.'],
      }),
    },
    limitations: [
      'Risk flags are evidence-based signals, not observed outcomes or automatic estimate changes.',
      'Every recommendation requires developer approval.',
    ],
    requiresDeveloperApproval: true,
  };
};

// Retain the exported name for callers that have not migrated yet. Callers
// must pass their current-work issues explicitly; historical issues are not a
// fallback input.
const buildSprintEstimationRiskReport = ({ issues, currentIssues, historicalAnalysis }) => (
  buildCurrentWorkRiskReport({
    currentIssues: currentIssues ?? issues,
    historicalAnalysis,
  })
);

module.exports = {
  analyzeHistoricalIssues,
  buildIndividualIssueFeedback,
  buildCurrentWorkRiskReport,
  buildSprintEstimationRiskReport,
  classifyObservedOutcome,
  classifyTimeRisk,
  isHistoricalCompletedIssue,
};
