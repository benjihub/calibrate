const formatDuration = (seconds, formattedFallback = null) => {
  if (seconds === null || seconds === undefined) {
    return formattedFallback || 'Missing';
  }

  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return 'Missing';
  }

  if (seconds === 0) {
    return '0m';
  }

  // Jira's standard time-tracking display uses 8 hours per day and 5 days per week.
  const units = [
    [5 * 8 * 60 * 60, 'w'],
    [8 * 60 * 60, 'd'],
    [60 * 60, 'h'],
    [60, 'm'],
    [1, 's'],
  ];
  let remaining = seconds;

  const parts = units.reduce((result, [unitSeconds, suffix]) => {
    const amount = Math.floor(remaining / unitSeconds);
    remaining %= unitSeconds;

    if (amount > 0) {
      result.push(`${amount}${suffix}`);
    }

    return result;
  }, []);

  return parts.join(' ');
};

const extractTimeTracking = (fields = {}) => {
  const nested = fields.timetracking ?? {};
  const firstAvailable = (flatKey, nestedSecondsKey) => {
    if (fields[flatKey] !== null && fields[flatKey] !== undefined) {
      return fields[flatKey];
    }

    return nested[nestedSecondsKey] ?? null;
  };

  const originalEstimateSeconds = firstAvailable(
    'timeoriginalestimate',
    'originalEstimateSeconds',
  );
  const timeSpentSeconds = firstAvailable('timespent', 'timeSpentSeconds');
  const remainingEstimateSeconds = firstAvailable(
    'timeestimate',
    'remainingEstimateSeconds',
  );

  return {
    originalEstimateSeconds,
    timeSpentSeconds,
    remainingEstimateSeconds,
    originalEstimate: formatDuration(
      originalEstimateSeconds,
      nested.originalEstimate,
    ),
    timeSpent: formatDuration(timeSpentSeconds, nested.timeSpent),
    remainingEstimate: formatDuration(
      remainingEstimateSeconds,
      nested.remainingEstimate,
    ),
  };
};

module.exports = {
  extractTimeTracking,
  formatDuration,
};
