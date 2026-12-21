const {
  readNullableNumber,
  readStoryPoints,
} = require('./data-validation');
const { makeEvidence } = require('./evidence');
const { median, percentile, standardDeviation, round } = require('./statistics');

const DEFAULT_MINIMUM_SAMPLE_SIZE = 3;

// Scoring weights, bounded between 0 and 100 in total.
// Deterministic attribute-based matching only; no semantic similarity.
const WEIGHTS = {
  issueType: 25,
  similarityKey: 25,
  storyPoints: 15,
  originalEstimate: 20,
  components: 10,
  labels: 5,
};

const isCompletedIssue = (issue) => {
  const category = String(issue?.statusCategory ?? '').toLowerCase();
  const status = String(issue?.status ?? '').toLowerCase();
  return category === 'done' || status === 'done';
};

const isEligibleCandidate = (issue) => {
  if (!isCompletedIssue(issue)) return false;

  const estimate = readNullableNumber(issue, 'originalEstimateSeconds');
  const actualTime = readNullableNumber(issue, 'timeSpentSeconds');

  return estimate !== null && estimate > 0 && actualTime !== null;
};

const exactIssueTypeMatch = (current, candidate) => {
  const currentType = String(current?.issueType ?? '').trim();
  const candidateType = String(candidate?.issueType ?? '').trim();
  return currentType !== '' && currentType === candidateType;
};

const hasConflictingIssueType = (current, candidate) => {
  const currentType = String(current?.issueType ?? '').trim();
  const candidateType = String(candidate?.issueType ?? '').trim();
  return currentType !== '' && candidateType !== '' && currentType !== candidateType;
};

const exactSimilarityKeyMatch = (current, candidate) => {
  const currentKey = current?.similarityKey;
  const candidateKey = candidate?.similarityKey;

  if (currentKey === null || currentKey === undefined || currentKey === '') {
    return false;
  }
  if (candidateKey === null || candidateKey === undefined || candidateKey === '') {
    return false;
  }

  return String(currentKey).trim() === String(candidateKey).trim();
};

const storyPointsProximity = (current, candidate) => {
  const currentSP = readStoryPoints(current);
  const candidateSP = readStoryPoints(candidate);

  if (currentSP === null || candidateSP === null) return false;

  return Math.abs(currentSP - candidateSP) <= 1;
};

const originalEstimateProximity = (current, candidate) => {
  const currentEst = readNullableNumber(current, 'originalEstimateSeconds');
  const candidateEst = readNullableNumber(candidate, 'originalEstimateSeconds');

  if (currentEst === null || candidateEst === null || currentEst <= 0 || candidateEst <= 0) {
    return false;
  }

  const ratio = candidateEst / currentEst;
  return ratio >= 0.5 && ratio <= 1.5;
};

const sharedComponents = (current, candidate) => {
  const currentComps = Array.isArray(current?.components) ? current.components : [];
  const candidateComps = Array.isArray(candidate?.components) ? candidate.components : [];

  if (currentComps.length === 0 || candidateComps.length === 0) return false;

  return currentComps.some((c) => candidateComps.includes(c));
};

const sharedLabels = (current, candidate) => {
  const currentLabels = Array.isArray(current?.labels) ? current.labels : [];
  const candidateLabels = Array.isArray(candidate?.labels) ? candidate.labels : [];

  if (currentLabels.length === 0 || candidateLabels.length === 0) return false;

  return currentLabels.some((l) => candidateLabels.includes(l));
};

const matchIssue = (current, candidate) => {
  const matchReasons = [];
  let score = 0;

  // Primary compatibility: differing issue types are a hard blocker.
  // Secondary matches cannot override a contradictory primary characteristic.
  if (hasConflictingIssueType(current, candidate)) {
    return {
      issueKey: candidate.key ?? null,
      issueType: candidate.issueType ?? null,
      similarityKey: candidate.similarityKey ?? null,
      score: 0,
      matchReasons: [],
      originalEstimateSeconds: readNullableNumber(candidate, 'originalEstimateSeconds'),
      timeSpentSeconds: readNullableNumber(candidate, 'timeSpentSeconds'),
      storyPointsValue: readStoryPoints(candidate),
      actualToEstimatedRatio: null,
    };
  }

  if (exactIssueTypeMatch(current, candidate)) {
    score += WEIGHTS.issueType;
    matchReasons.push('Same issue type');
  }

  if (exactSimilarityKeyMatch(current, candidate)) {
    score += WEIGHTS.similarityKey;
    matchReasons.push('Same similarity key');
  }

  if (storyPointsProximity(current, candidate)) {
    score += WEIGHTS.storyPoints;
    matchReasons.push('Story Points within ±1');
  }

  if (originalEstimateProximity(current, candidate)) {
    score += WEIGHTS.originalEstimate;
    matchReasons.push('Original estimate within ±50%');
  }

  if (sharedComponents(current, candidate)) {
    score += WEIGHTS.components;
    matchReasons.push('Shared component(s)');
  }

  if (sharedLabels(current, candidate)) {
    score += WEIGHTS.labels;
    matchReasons.push('Shared label(s)');
  }

  const originalEstimateSeconds = readNullableNumber(candidate, 'originalEstimateSeconds');
  const timeSpentSeconds = readNullableNumber(candidate, 'timeSpentSeconds');

  return {
    issueKey: candidate.key ?? null,
    issueType: candidate.issueType ?? null,
    similarityKey: candidate.similarityKey ?? null,
    score: Math.min(score, 100),
    matchReasons,
    originalEstimateSeconds,
    timeSpentSeconds,
    storyPointsValue: readStoryPoints(candidate),
    actualToEstimatedRatio:
      timeSpentSeconds !== null && originalEstimateSeconds !== null && originalEstimateSeconds > 0
        ? timeSpentSeconds / originalEstimateSeconds
        : null,
  };
};

const matchComparableIssues = (currentIssue, historicalIssues, options = {}) => {
  const minimumSampleSize = options.minimumSampleSize ?? DEFAULT_MINIMUM_SAMPLE_SIZE;
  const currentKey = currentIssue?.key ?? null;

  const eligible = (Array.isArray(historicalIssues) ? historicalIssues : [])
    .filter((issue) => isEligibleCandidate(issue))
    .filter((issue) => issue.key !== currentKey);

  const matches = eligible.map((issue) => matchIssue(currentIssue, issue));

  // Sort deterministically: highest score first, then by issue key
  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.issueKey ?? '').localeCompare(String(b.issueKey ?? ''));
  });

  const matched = matches.filter((m) => m.score > 0);
  const unmatched = matches.filter((m) => m.score === 0);
  const matchedCount = matched.length;

  // Sample sufficiency counts only genuinely matched issues,
  // never zero-score candidates.
  const sufficient = matchedCount >= minimumSampleSize;

  const evidence = makeEvidence({
    sampleSize: matchedCount,
    totalSampleSize: matchedCount,
    supportingIssueKeys: matched.map((m) => m.issueKey).filter(Boolean),
    minimumSampleSize,
    statusWhenSufficient: 'Estimate',
    limitations: [
      'Comparable-issue matching is deterministic attribute-based matching; no semantic similarity is inferred.',
      'Story Points are used for matching only and are never converted into time.',
    ],
  });

  return {
    currentIssueKey: currentKey,
    eligibleCount: matches.length,
    matchedCount,
    unmatchedCount: unmatched.length,
    matches,
    sufficient,
    status: sufficient ? 'eligible' : 'insufficient-data',
    evidence,
    limitations: [
      'Comparable-issue matching uses deterministic attribute weights; it does not infer semantic similarity.',
      'Story Points are matched by proximity only and are never converted into time estimates.',
      'Matches share attributes with the current issue but do not guarantee similar outcomes.',
      'A match-based estimate requires at least three matched issues and is not automatically verified.',
    ],
  };
};

const applyExclusions = (matches, excludedIssueKeys) => {
  const excludedSet = new Set(excludedIssueKeys);
  const includedMatches = matches.filter((m) => !excludedSet.has(m.issueKey));
  const excludedCount = matches.length - includedMatches.length;
  const includedCount = includedMatches.length;
  const sufficient = includedCount >= DEFAULT_MINIMUM_SAMPLE_SIZE;

  return {
    includedMatches,
    excludedCount,
    includedCount,
    sufficient,
    status: sufficient ? 'eligible' : 'insufficient-data',
  };
};

const buildComparableEstimate = (matches, excludedIssueKeys, currentEstimateSeconds) => {
  const { includedMatches } = applyExclusions(matches, excludedIssueKeys);

  // Only matches with valid ratios can contribute to estimation.
  const validMatches = includedMatches.filter(
    (m) => m.actualToEstimatedRatio !== null && m.originalEstimateSeconds !== null && m.originalEstimateSeconds > 0
  );

  const sampleSize = validMatches.length;
  const sufficient = sampleSize >= DEFAULT_MINIMUM_SAMPLE_SIZE;

  if (sampleSize === 0) {
    return {
      sampleSize: 0,
      sufficient: false,
      status: 'insufficient-data',
      medianRatio: null,
      p50Ratio: null,
      p80Ratio: null,
      minRatio: null,
      maxRatio: null,
      ratioStdDev: null,
      estimatedActualSeconds: null,
      evidence: makeEvidence({
        sampleSize: 0,
        totalSampleSize: matches.length,
        supportingIssueKeys: [],
        minimumSampleSize: DEFAULT_MINIMUM_SAMPLE_SIZE,
        statusWhenSufficient: 'Estimate',
        limitations: ['Insufficient comparable issues for match-based estimate.'],
      }),
      limitations: ['Insufficient comparable issues (need at least 3) for match-based estimate.'],
    };
  }

  const ratios = validMatches.map((m) => m.actualToEstimatedRatio);
  const medianRatio = round(median(ratios), 4);
  const p50Ratio = round(percentile(ratios, 0.5), 4);
  const p80Ratio = round(percentile(ratios, 0.8), 4);
  const minRatio = round(Math.min(...ratios), 4);
  const maxRatio = round(Math.max(...ratios), 4);
  const ratioStdDev = round(standardDeviation(ratios), 4);

  const estimatedActualSeconds =
    currentEstimateSeconds !== null && currentEstimateSeconds > 0
      ? round(currentEstimateSeconds * medianRatio, 0)
      : null;

  return {
    sampleSize,
    sufficient,
    status: sufficient ? 'eligible' : 'insufficient-data',
    medianRatio,
    p50Ratio,
    p80Ratio,
    minRatio,
    maxRatio,
    ratioStdDev,
    estimatedActualSeconds,
    evidence: makeEvidence({
      sampleSize,
      totalSampleSize: matches.length,
      supportingIssueKeys: validMatches.map((m) => m.issueKey).filter(Boolean),
      minimumSampleSize: DEFAULT_MINIMUM_SAMPLE_SIZE,
      statusWhenSufficient: 'Estimate',
      limitations: [
        'Match-based estimate uses deterministic attribute matching; ratios are observed from historical data.',
        'Story Points are not used in time estimation.',
      ],
    }),
    limitations: [
      'Match-based estimate derives from comparable issues only; portfolio-level estimate may differ.',
      sampleSize < DEFAULT_MINIMUM_SAMPLE_SIZE
        ? 'Fewer than three matched issues; estimate may not be reliable.'
        : 'Sample size meets minimum threshold for calibration.',
    ],
  };
};

module.exports = {
  matchComparableIssues,
  matchIssue,
  applyExclusions,
  buildComparableEstimate,
  WEIGHTS,
  DEFAULT_MINIMUM_SAMPLE_SIZE,
};
