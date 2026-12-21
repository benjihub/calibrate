const {
  readNullableNumber,
  validateHistoricalIssues,
} = require('./data-validation');
const {
  DEFAULT_MINIMUM_SAMPLE_SIZE,
  makeEvidence,
  makeIndividualEvidence,
} = require('./evidence');
const {
  median,
  percentile,
  round,
} = require('./statistics');

const buildTimeRecord = (issue) => {
  const originalEstimateSeconds = readNullableNumber(issue, 'originalEstimateSeconds');
  const timeSpentSeconds = readNullableNumber(issue, 'timeSpentSeconds');
  const remainingEstimateSeconds = readNullableNumber(issue, 'remainingEstimateSeconds');
  const hasPositiveEstimate = originalEstimateSeconds !== null && originalEstimateSeconds > 0;
  const canCalculateRatio = hasPositiveEstimate && timeSpentSeconds !== null;
  const actualToEstimatedRatio = canCalculateRatio
    ? timeSpentSeconds / originalEstimateSeconds
    : null;

  return {
    issueKey: issue.key ?? null,
    originalEstimateSeconds,
    timeSpentSeconds,
    remainingEstimateSeconds,
    actualToEstimatedRatio,
    estimationError: actualToEstimatedRatio === null
      ? null
      : {
        absoluteSeconds: timeSpentSeconds - originalEstimateSeconds,
        relative: actualToEstimatedRatio - 1,
      },
    evidence: canCalculateRatio
      ? makeIndividualEvidence(issue.key, ['This ratio describes one completed issue.'])
      : null,
  };
};

const claim = ({ value, sampleSize, totalSampleSize, issueKeys, minimumSampleSize, limitations }) => ({
  value: sampleSize >= minimumSampleSize ? value : null,
  evidence: makeEvidence({
    sampleSize,
    totalSampleSize,
    supportingIssueKeys: issueKeys,
    limitations,
    minimumSampleSize,
  }),
});

const analyzeTimeCalibration = (issues, options = {}) => {
  const minimumSampleSize = options.minimumSampleSize ?? DEFAULT_MINIMUM_SAMPLE_SIZE;
  const validated = validateHistoricalIssues(issues);
  const records = validated.issues.map(buildTimeRecord);
  const ratioRecords = records.filter((record) => record.actualToEstimatedRatio !== null);
  const actualRecords = records.filter((record) => record.timeSpentSeconds !== null);
  const estimateRecords = records.filter(
    (record) => record.originalEstimateSeconds !== null && record.originalEstimateSeconds > 0,
  );
  const zeroEstimateCount = records.filter((record) => record.originalEstimateSeconds === 0).length;
  const missingEstimateCount = records.filter((record) => record.originalEstimateSeconds === null).length;
  const missingActualCount = records.filter((record) => record.timeSpentSeconds === null).length;
  const ratios = ratioRecords.map((record) => record.actualToEstimatedRatio);
  const actuals = actualRecords.map((record) => record.timeSpentSeconds);
  const underestimations = ratioRecords.filter((record) => record.actualToEstimatedRatio > 1);
  const overestimations = ratioRecords.filter((record) => record.actualToEstimatedRatio < 1);
  const accurate = ratioRecords.filter((record) => record.actualToEstimatedRatio === 1);
  const ratioIssueKeys = ratioRecords.map((record) => record.issueKey).filter(Boolean);
  const actualIssueKeys = actualRecords.map((record) => record.issueKey).filter(Boolean);
  const estimateEvidence = makeEvidence({
    sampleSize: estimateRecords.length,
    totalSampleSize: validated.totalCount,
    supportingIssueKeys: estimateRecords.map((record) => record.issueKey).filter(Boolean),
    minimumSampleSize,
    limitations: ['Issues with missing or zero original estimates are excluded from ratios.'],
  });

  return {
    status: ratioRecords.length >= minimumSampleSize ? 'verified' : 'insufficient-data',
    sampleSize: validated.totalCount,
    dataCompleteness: {
      originalEstimate: validated.totalCount
        ? estimateRecords.length / validated.totalCount
        : 0,
      actualTime: validated.totalCount ? actualRecords.length / validated.totalCount : 0,
      ratio: validated.totalCount ? ratioRecords.length / validated.totalCount : 0,
    },
    invalidIssueCount: validated.invalidIssues.length,
    exclusions: {
      missingOriginalEstimate: missingEstimateCount,
      zeroOriginalEstimate: zeroEstimateCount,
      missingTimeSpent: missingActualCount,
    },
    perIssue: records,
    metrics: {
      actualToEstimatedRatio: claim({
        value: round(median(ratios)),
        sampleSize: ratioRecords.length,
        totalSampleSize: validated.totalCount,
        issueKeys: ratioIssueKeys,
        minimumSampleSize,
        limitations: ['Ratio is actual time spent divided by original estimate.'],
      }),
      estimationError: claim({
        value: {
          medianAbsoluteSeconds: median(
            ratioRecords.map((record) => record.estimationError.absoluteSeconds),
          ),
          medianRelative: round(median(
            ratioRecords.map((record) => record.estimationError.relative),
          )),
        },
        sampleSize: ratioRecords.length,
        totalSampleSize: validated.totalCount,
        issueKeys: ratioIssueKeys,
        minimumSampleSize,
        limitations: ['Positive relative error indicates underestimation; negative indicates overestimation.'],
      }),
    },
    patterns: {
      underestimation: {
        count: underestimations.length,
        rate: ratioRecords.length ? underestimations.length / ratioRecords.length : null,
        evidence: makeEvidence({
          sampleSize: ratioRecords.length,
          totalSampleSize: validated.totalCount,
          supportingIssueKeys: underestimations.map((record) => record.issueKey).filter(Boolean),
          minimumSampleSize,
          limitations: ['An issue is classified as underestimated when actual time exceeds its original estimate.'],
        }),
      },
      overestimation: {
        count: overestimations.length,
        rate: ratioRecords.length ? overestimations.length / ratioRecords.length : null,
        evidence: makeEvidence({
          sampleSize: ratioRecords.length,
          totalSampleSize: validated.totalCount,
          supportingIssueKeys: overestimations.map((record) => record.issueKey).filter(Boolean),
          minimumSampleSize,
          limitations: ['An issue is classified as overestimated when actual time is below its original estimate.'],
        }),
      },
      accurate: {
        count: accurate.length,
        rate: ratioRecords.length ? accurate.length / ratioRecords.length : null,
        evidence: makeEvidence({
          sampleSize: ratioRecords.length,
          totalSampleSize: validated.totalCount,
          supportingIssueKeys: accurate.map((record) => record.issueKey).filter(Boolean),
          minimumSampleSize,
          limitations: ['Exact equality is classified as accurate; rounding is not applied to the classification.'],
        }),
      },
    },
    completionEstimates: {
      p50ActualSeconds: claim({
        value: percentile(actuals, 0.5),
        sampleSize: actualRecords.length,
        totalSampleSize: validated.totalCount,
        issueKeys: actualIssueKeys,
        minimumSampleSize,
        limitations: ['Percentiles use observed time spent only; missing time spent is not treated as zero.'],
      }),
      p80ActualSeconds: claim({
        value: percentile(actuals, 0.8),
        sampleSize: actualRecords.length,
        totalSampleSize: validated.totalCount,
        issueKeys: actualIssueKeys,
        minimumSampleSize,
        limitations: ['Percentiles use observed time spent only; missing time spent is not treated as zero.'],
      }),
    },
    evidence: estimateEvidence,
    limitations: [
      'Time spent is treated as recorded Jira time, not verified actual working-time cycle time.',
      'Zero original estimates cannot produce a meaningful ratio and are excluded from ratio metrics.',
    ],
  };
};

module.exports = {
  analyzeTimeCalibration,
};
