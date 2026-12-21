const TIME_FIELDS = [
  'originalEstimateSeconds',
  'timeSpentSeconds',
  'remainingEstimateSeconds',
];

const isMissing = (value) => value === null || value === undefined || value === '';

const isValidNonNegativeNumber = (value) => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0
);

const readNullableNumber = (issue, property) => {
  const value = issue?.[property];
  return isMissing(value) || !isValidNonNegativeNumber(value) ? null : value;
};

const readStoryPoints = (issue) => readNullableNumber(issue, 'storyPointsValue');

const validateHistoricalIssue = (issue) => {
  const errors = [];

  if (!issue || typeof issue !== 'object') {
    return { key: null, valid: false, errors: ['Issue is not an object.'] };
  }

  if (isMissing(issue.key)) {
    errors.push('Issue key is missing.');
  }

  TIME_FIELDS.forEach((field) => {
    if (!isMissing(issue[field]) && !isValidNonNegativeNumber(issue[field])) {
      errors.push(`${field} must be a non-negative number or null.`);
    }
  });

  if (!isMissing(issue.storyPointsValue) && !isValidNonNegativeNumber(issue.storyPointsValue)) {
    errors.push('storyPointsValue must be a non-negative number or null.');
  }

  return {
    key: issue.key ?? null,
    valid: errors.length === 0,
    errors,
  };
};

const validateHistoricalIssues = (issues) => {
  const input = Array.isArray(issues) ? issues : [];
  const validation = input.map(validateHistoricalIssue);

  return {
    totalCount: input.length,
    issues: input,
    validation,
    invalidIssues: validation.filter((result) => !result.valid),
  };
};

module.exports = {
  isMissing,
  isValidNonNegativeNumber,
  readNullableNumber,
  readStoryPoints,
  validateHistoricalIssue,
  validateHistoricalIssues,
};
