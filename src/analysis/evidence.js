const DEFAULT_MINIMUM_SAMPLE_SIZE = 3;

const confidenceLevel = (sampleSize, dataCompleteness, minimumSampleSize) => {
  if (sampleSize < minimumSampleSize) {
    return 'Insufficient';
  }

  if (sampleSize >= 10 && dataCompleteness >= 0.8) {
    return 'High';
  }

  if (sampleSize >= 5 && dataCompleteness >= 0.6) {
    return 'Medium';
  }

  return 'Low';
};

const makeEvidence = ({
  sampleSize,
  totalSampleSize,
  supportingIssueKeys = [],
  limitations = [],
  minimumSampleSize = DEFAULT_MINIMUM_SAMPLE_SIZE,
  statusWhenSufficient = 'Verified',
}) => {
  const dataCompleteness = totalSampleSize > 0 ? sampleSize / totalSampleSize : 0;
  const sufficient = sampleSize >= minimumSampleSize;
  const finalLimitations = sufficient
    ? limitations
    : [
      ...limitations,
      `At least ${minimumSampleSize} valid issues are required for a calibration claim.`,
    ];

  return {
    status: sufficient ? statusWhenSufficient : 'Unknown',
    confidenceLevel: confidenceLevel(sampleSize, dataCompleteness, minimumSampleSize),
    sampleSize,
    dataCompleteness,
    supportingIssueKeys,
    limitations: finalLimitations,
  };
};

const makeAssumptionEvidence = ({
  supportingIssueKeys = [],
  limitations = [],
}) => ({
  status: 'Assumption',
  confidenceLevel: 'Not applicable',
  sampleSize: supportingIssueKeys.length,
  dataCompleteness: supportingIssueKeys.length ? 1 : 0,
  supportingIssueKeys,
  limitations,
});

const makeIndividualEvidence = (issueKey, limitations = []) => ({
  status: 'Verified',
  confidenceLevel: 'Individual observation',
  sampleSize: 1,
  dataCompleteness: 1,
  supportingIssueKeys: issueKey ? [issueKey] : [],
  limitations,
});

const makeEstimateEvidence = (sourceEvidence, limitations = []) => ({
  ...sourceEvidence,
  status: sourceEvidence.status === 'Verified' ? 'Estimate' : 'Unknown',
  limitations: [...sourceEvidence.limitations, ...limitations],
});

module.exports = {
  DEFAULT_MINIMUM_SAMPLE_SIZE,
  makeAssumptionEvidence,
  makeEstimateEvidence,
  makeEvidence,
  makeIndividualEvidence,
};
