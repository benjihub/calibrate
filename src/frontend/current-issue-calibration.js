const { analyzeIndividualTimeCalibration } = require('./historical-analysis');
const {
  matchComparableIssues,
  buildComparableEstimate,
} = require('../analysis/comparable-matching');

const buildCurrentIssueCalibrationModel = ({
  currentIssueKey,
  currentIssueData,
  issues,
  excludedIssueKeys = [],
}) => {
  const historicalIssues = Array.isArray(issues) ? issues : [];
  const individualHistoricalIssues = historicalIssues.filter((issue) => issue?.key !== currentIssueKey);
  const time = analyzeIndividualTimeCalibration(historicalIssues, currentIssueKey);
  const ratioClaim = time.metrics.actualToEstimatedRatio;
  const hasHistoricalRatio = ratioClaim?.value !== null && ratioClaim?.value !== undefined;
  const estimateSeconds = currentIssueData?.originalEstimateSeconds ?? null;
  const storyPointsValue = currentIssueData?.storyPointsValue ?? null;

  const comparableMatches = currentIssueData
    ? matchComparableIssues(currentIssueData, individualHistoricalIssues)
    : null;
  const comparableEstimate = currentIssueData && comparableMatches
    ? buildComparableEstimate(comparableMatches.matches, excludedIssueKeys, estimateSeconds)
    : null;
  const portfolioEstimate = hasHistoricalRatio && estimateSeconds !== null && estimateSeconds > 0
    ? {
      expectedActualSeconds: { value: estimateSeconds * ratioClaim.value },
      historicalMedianRatio: ratioClaim,
    }
    : null;

  return {
    historicalIssues,
    individualHistoricalIssues,
    time,
    ratioClaim,
    estimateSeconds,
    storyPointsValue,
    comparableMatches,
    comparableEstimate,
    portfolioEstimate,
  };
};

module.exports = {
  buildCurrentIssueCalibrationModel,
};
