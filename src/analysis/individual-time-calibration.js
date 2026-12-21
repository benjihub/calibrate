const { readNullableNumber } = require('./data-validation');
const { analyzeTimeCalibration } = require('./time-calibration');
const { DEFAULT_MINIMUM_SAMPLE_SIZE, makeEvidence } = require('./evidence');

const UNASSIGNED_KEY = '__unassigned__';

const isMissing = (value) => value === null || value === undefined || value === '';

const exclusionReasons = (issue) => {
  const reasons = [];
  const estimate = issue?.originalEstimateSeconds;
  const actual = issue?.timeSpentSeconds;

  if (isMissing(estimate)) {
    reasons.push('Missing original estimate');
  } else if (estimate === 0) {
    reasons.push('Zero original estimate');
  } else if (readNullableNumber(issue, 'originalEstimateSeconds') === null) {
    reasons.push('Invalid original estimate');
  }

  if (isMissing(actual)) {
    reasons.push('Missing time spent');
  } else if (readNullableNumber(issue, 'timeSpentSeconds') === null) {
    reasons.push('Invalid time spent');
  }

  return reasons;
};

const assigneeIdentity = (issue) => {
  const accountId = issue?.assigneeAccountId ?? null;
  return {
    accountId,
    displayName: issue?.assigneeDisplayName ?? null,
    key: accountId ?? UNASSIGNED_KEY,
  };
};

const isEligibleTimeRecord = (issue) => {
  const estimate = readNullableNumber(issue, 'originalEstimateSeconds');
  const actual = readNullableNumber(issue, 'timeSpentSeconds');
  return estimate !== null && estimate > 0 && actual !== null;
};

const sufficiencyFor = (validSampleCount, minimumSampleSize) => {
  if (validSampleCount === 0) return 'insufficient';
  if (validSampleCount < minimumSampleSize) return 'preliminary';
  return 'sufficient';
};

const analyzeIndividualTimeCalibration = (issues, options = {}) => {
  const input = Array.isArray(issues) ? issues : [];
  const minimumSampleSize = options.minimumSampleSize ?? DEFAULT_MINIMUM_SAMPLE_SIZE;
  const groups = new Map();

  input.forEach((issue) => {
    const identity = assigneeIdentity(issue);
    if (!groups.has(identity.key)) {
      groups.set(identity.key, {
        assignee: {
          accountId: identity.accountId,
          displayName: identity.displayName,
        },
        issues: [],
      });
    }
    groups.get(identity.key).issues.push(issue);
  });

  const assignees = [...groups.entries()]
    .sort(([left], [right]) => left === UNASSIGNED_KEY
      ? 1
      : right === UNASSIGNED_KEY
        ? -1
        : left.localeCompare(right))
    .map(([, group]) => {
      const calibration = analyzeTimeCalibration(group.issues, { minimumSampleSize: 1 });
      const ratioEvidence = calibration.metrics.actualToEstimatedRatio.evidence;
      const validSampleCount = ratioEvidence.sampleSize;
      const excludedRecords = group.issues
        .filter((issue) => !isEligibleTimeRecord(issue))
        .map((issue) => ({
          issueKey: issue?.key ?? null,
          reasons: exclusionReasons(issue),
        }));
      const sufficiency = sufficiencyFor(validSampleCount, minimumSampleSize);
      const evidence = makeEvidence({
        sampleSize: validSampleCount,
        totalSampleSize: group.issues.length,
        supportingIssueKeys: ratioEvidence.supportingIssueKeys,
        minimumSampleSize,
        limitations: [
          'Attribution uses the issue’s current Jira assignee and does not identify who performed the work.',
          'Individual results describe historical ratios and are not performance scores or rankings.',
        ],
      });

      return {
        assignee: group.assignee,
        totalRecords: group.issues.length,
        validSampleCount,
        sufficiency,
        medianRatio: calibration.metrics.actualToEstimatedRatio.value,
        evidence,
        supportingIssueKeys: ratioEvidence.supportingIssueKeys,
        excludedRecords,
      };
    });

  return {
    status: assignees.length ? 'available' : 'empty',
    minimumSampleSize,
    assignees,
    limitations: [
      'Current Jira assignee is used for attribution; reassignment history is not inspected.',
      'Individual calibration does not rank employees or measure performance.',
    ],
  };
};

module.exports = {
  UNASSIGNED_KEY,
  analyzeIndividualTimeCalibration,
  exclusionReasons,
  isEligibleTimeRecord,
};
