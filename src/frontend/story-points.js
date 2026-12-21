const isMissingStoryPoints = (value) => value === null || value === undefined || value === '';

const normalizeStoryPointsValue = (value) => {
  if (isMissingStoryPoints(value)) {
    return null;
  }

  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      return null;
    }
    return parsed;
  }

  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }

  return null;
};

const extractStoryPoints = (issue, fieldId) => {
  if (!fieldId) {
    return null;
  }

  const value = issue?.fields?.[fieldId];
  return normalizeStoryPointsValue(value);
};

const formatStoryPoints = (value) => (
  isMissingStoryPoints(value) ? 'Missing' : String(value)
);

const summarizeStoryPoints = (issues) => issues.reduce(
  (summary, issue) => {
    if (isMissingStoryPoints(issue.storyPointsValue)) {
      return { ...summary, missing: summary.missing + 1 };
    }

    return { ...summary, available: summary.available + 1 };
  },
  { available: 0, missing: 0 },
);

module.exports = {
  extractStoryPoints,
  formatStoryPoints,
  summarizeStoryPoints,
};
