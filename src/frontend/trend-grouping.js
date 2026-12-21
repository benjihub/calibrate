const isValidResolutionDate = (value) => {
  if (value === null || value === undefined || value === '') {
    return false;
  }

  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime());
};

const medianRatioForPeriod = (issues) => {
  const ratios = (Array.isArray(issues) ? issues : [])
    .map((issue) => issue?.originalEstimateSeconds > 0 && issue?.timeSpentSeconds !== null
      ? issue.timeSpentSeconds / issue.originalEstimateSeconds
      : null)
    .filter((ratio) => ratio !== null && Number.isFinite(ratio))
    .sort((left, right) => left - right);

  if (ratios.length === 0) {
    return null;
  }

  const middle = Math.floor(ratios.length / 2);
  return ratios.length % 2 === 1
    ? ratios[middle]
    : (ratios[middle - 1] + ratios[middle]) / 2;
};

const groupIssuesByPeriod = (issues) => {
  const periods = new Map();
  let excludedCount = 0;

  (Array.isArray(issues) ? issues : []).forEach((issue) => {
    const timestamp = issue?.resolutiondate;

    if (!isValidResolutionDate(timestamp)) {
      excludedCount++;
      return;
    }

    const parsed = new Date(timestamp);
    const date = parsed.toISOString().slice(0, 7); // YYYY-MM

    if (!periods.has(date)) {
      periods.set(date, []);
    }
    periods.get(date).push(issue);
  });

  return {
    periods: [...periods.entries()].sort(([a], [b]) => a.localeCompare(b)),
    excludedCount,
  };
};

module.exports = {
  groupIssuesByPeriod,
  isValidResolutionDate,
  medianRatioForPeriod,
};
