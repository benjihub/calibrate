const { analyzeHistoricalIssues } = require('../analysis/calibration-engine');
const { validateHistoricalIssues } = require('../analysis/data-validation');
const { analyzeTimeCalibration } = require('../analysis/time-calibration');

const analysisErrorMessage = (error) => (
  error instanceof Error
    ? `Historical analysis failed: ${error.message}`
    : 'Historical analysis failed because Jira data could not be analyzed.'
);

const fingerprintIssueSet = (issues) => JSON.stringify(
  (Array.isArray(issues) ? issues : [])
    .map((issue) => ({
      key: issue?.key ?? null,
      projectKey: issue?.projectKey ?? null,
      issueType: issue?.issueType ?? null,
      labels: issue?.labels ?? [],
      components: issue?.components ?? [],
      assigneeAccountId: issue?.assigneeAccountId ?? null,
      assigneeDisplayName: issue?.assigneeDisplayName ?? null,
      similarityKey: issue?.similarityKey ?? null,
      originalEstimateSeconds: issue?.originalEstimateSeconds ?? null,
      timeSpentSeconds: issue?.timeSpentSeconds ?? null,
      remainingEstimateSeconds: issue?.remainingEstimateSeconds ?? null,
      storyPointsValue: issue?.storyPointsValue ?? null,
    }))
    .sort((left, right) => String(left.key).localeCompare(String(right.key))),
);

const fingerprintHistoricalIssues = (issues, currentIssues = [], profileConfiguration = null, teamConfiguration = null) => JSON.stringify({
  historical: JSON.parse(fingerprintIssueSet(issues)),
  current: JSON.parse(fingerprintIssueSet(currentIssues)),
  profileConfiguration: profileConfiguration ?? null,
  teamConfiguration: teamConfiguration ?? null,
});

const hasTimeTrackingData = (issues) => (Array.isArray(issues) ? issues : []).some((issue) => (
  [
    issue?.originalEstimateSeconds,
    issue?.timeSpentSeconds,
    issue?.remainingEstimateSeconds,
  ].some((value) => value !== null && value !== undefined)
));

const filterHistoricalIssuesForIndividualCalibration = (issues, currentIssueKey) => (
  (Array.isArray(issues) ? issues : []).filter((issue) => issue?.key !== currentIssueKey)
);

const analyzeIndividualTimeCalibration = (issues, currentIssueKey) => (
  analyzeTimeCalibration(filterHistoricalIssuesForIndividualCalibration(issues, currentIssueKey))
);

const analyzeRetrievedHistoricalIssues = (
  issues,
  analyzer = analyzeHistoricalIssues,
  currentIssues = [],
  options = {},
) => {
  const validation = validateHistoricalIssues(issues);
  const currentValidation = validateHistoricalIssues(currentIssues);

  try {
    return {
      analysis: analyzer(validation.issues, {
        ...options,
        currentIssues: currentValidation.issues,
      }),
      validation,
      currentValidation,
      error: null,
      fingerprint: fingerprintHistoricalIssues(
        validation.issues,
        currentValidation.issues,
        options.profileConfiguration,
        options.teamConfiguration,
      ),
    };
  } catch (error) {
    return {
      analysis: null,
      validation,
      currentValidation,
      error: analysisErrorMessage(error),
      fingerprint: fingerprintHistoricalIssues(
        validation.issues,
        currentValidation.issues,
        options.profileConfiguration,
        options.teamConfiguration,
      ),
    };
  }
};

module.exports = {
  analysisErrorMessage,
  analyzeRetrievedHistoricalIssues,
  fingerprintHistoricalIssues,
  hasTimeTrackingData,
  filterHistoricalIssuesForIndividualCalibration,
  analyzeIndividualTimeCalibration,
};
