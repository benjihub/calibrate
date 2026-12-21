const {
  readNullableNumber,
  readStoryPoints,
  validateHistoricalIssues,
} = require('./data-validation');
const {
  DEFAULT_MINIMUM_SAMPLE_SIZE,
  makeEvidence,
} = require('./evidence');
const {
  median,
  round,
  standardDeviation,
} = require('./statistics');

const frequencyTable = (values) => {
  const frequencies = new Map();
  values.forEach((value) => frequencies.set(value, (frequencies.get(value) ?? 0) + 1));

  return [...frequencies.entries()]
    .sort(([left], [right]) => left - right)
    .map(([value, count]) => ({ value, count }));
};

const groupSimilarWork = (issues, minimumSampleSize) => {
  const groups = new Map();

  issues.forEach((issue) => {
    const group = issue.similarityKey ?? issue.issueType ?? null;
    const storyPoints = readStoryPoints(issue);

    if (group === null || storyPoints === null) {
      return;
    }

    if (!groups.has(group)) {
      groups.set(group, []);
    }

    groups.get(group).push({ issue, storyPoints });
  });

  return [...groups.entries()].map(([group, entries]) => {
    const values = entries.map((entry) => entry.storyPoints);
    const keys = entries.map((entry) => entry.issue.key).filter(Boolean);
    const evidence = makeEvidence({
      sampleSize: entries.length,
      totalSampleSize: entries.length,
      supportingIssueKeys: keys,
      minimumSampleSize,
      limitations: ['Similarity is based only on the supplied similarityKey or issue type.'],
    });

    return {
      group,
      sampleSize: entries.length,
      distribution: frequencyTable(values),
      evidence,
      status: entries.length >= minimumSampleSize ? 'verified' : 'insufficient-data',
    };
  });
};

const analyzeStoryPointCalibration = (issues, options = {}) => {
  const minimumSampleSize = options.minimumSampleSize ?? DEFAULT_MINIMUM_SAMPLE_SIZE;
  const validated = validateHistoricalIssues(issues);
  const records = validated.issues.map((issue) => ({
    issueKey: issue.key ?? null,
    storyPoints: readStoryPoints(issue),
  }));
  const populated = records.filter((record) => record.storyPoints !== null);
  const values = populated.map((record) => record.storyPoints);
  const issueKeys = populated.map((record) => record.issueKey).filter(Boolean);
  const distributionEvidence = makeEvidence({
    sampleSize: populated.length,
    totalSampleSize: validated.totalCount,
    supportingIssueKeys: issueKeys,
    minimumSampleSize: 1,
    limitations: ['Distribution describes completed issues with a populated Story Points field.'],
  });
  const calibrationEvidence = makeEvidence({
    sampleSize: populated.length,
    totalSampleSize: validated.totalCount,
    supportingIssueKeys: issueKeys,
    minimumSampleSize,
    limitations: ['At least three populated Story Points values are required for a calibration pattern.'],
  });
  const similarWorkPatterns = groupSimilarWork(validated.issues, minimumSampleSize);

  return {
    status: populated.length >= minimumSampleSize ? 'verified' : 'insufficient-data',
    sampleSize: validated.totalCount,
    populatedCount: populated.length,
    missingCount: validated.totalCount - populated.length,
    invalidIssueCount: validated.invalidIssues.length,
    distribution: {
      frequencies: frequencyTable(values),
      evidence: distributionEvidence,
    },
    variation: {
      minimum: values.length ? Math.min(...values) : null,
      maximum: values.length ? Math.max(...values) : null,
      range: values.length ? Math.max(...values) - Math.min(...values) : null,
      median: median(values),
      standardDeviation: round(standardDeviation(values)),
      evidence: calibrationEvidence,
    },
    similarWorkPatterns: {
      patterns: similarWorkPatterns.filter((pattern) => pattern.status === 'verified'),
      insufficientGroups: similarWorkPatterns.filter((pattern) => pattern.status === 'insufficient-data'),
      evidence: similarWorkPatterns.length
        ? makeEvidence({
          sampleSize: similarWorkPatterns.filter((pattern) => pattern.status === 'verified').length,
          totalSampleSize: similarWorkPatterns.length,
          supportingIssueKeys: issueKeys,
          minimumSampleSize: 1,
          limitations: ['No similarity grouping is inferred when issue type and similarityKey are absent.'],
        })
        : {
          status: 'Unknown',
          confidenceLevel: 'Insufficient',
          sampleSize: 0,
          dataCompleteness: 0,
          supportingIssueKeys: [],
          limitations: ['No similarity groups were available.'],
        },
    },
    perIssue: records,
    limitations: [
      'Story Points are analyzed independently and are never converted into time.',
      'Observed Story Points do not establish causation or predict completion time.',
    ],
  };
};

module.exports = {
  analyzeStoryPointCalibration,
};
