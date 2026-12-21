const projectionEvidenceStatus = (evidence, hasProjection) => {
  const hasSufficientEvidence = evidence?.status === 'Verified' || evidence?.status === 'Estimate';
  return hasProjection && hasSufficientEvidence
    ? 'Estimate'
    : (evidence?.status ?? 'Unknown');
};

const evidenceStrength = (sampleSize) => {
  const count = Number.isFinite(sampleSize) && sampleSize >= 0 ? sampleSize : 0;
  if (count < 3) return 'Preliminary';
  if (count < 10) return 'Supported';
  return 'Strong';
};

const formatLongDuration = (seconds) => {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return 'Missing';
  }

  const roundedSeconds = Math.round(seconds);
  if (roundedSeconds === 0) {
    return '0 seconds';
  }

  const units = [
    [5 * 8 * 60 * 60, 'week'],
    [8 * 60 * 60, 'day'],
    [60 * 60, 'hour'],
    [60, 'minute'],
    [1, 'second'],
  ];
  let remaining = roundedSeconds;
  const parts = [];

  units.forEach(([unitSeconds, label]) => {
    const amount = Math.floor(remaining / unitSeconds);
    remaining %= unitSeconds;
    if (amount > 0) {
      parts.push(`${amount} ${label}${amount === 1 ? '' : 's'}`);
    }
  });

  return parts.join(' ');
};

const formatDifference = (leftSeconds, rightSeconds) => {
  if (
    !Number.isFinite(leftSeconds)
    || !Number.isFinite(rightSeconds)
    || rightSeconds === 0
  ) {
    return 'Missing';
  }

  const difference = leftSeconds - rightSeconds;
  const percentage = Math.abs((difference / rightSeconds) * 100).toFixed(1);
  const direction = difference > 0 ? 'more' : difference < 0 ? 'less' : 'the same';

  return `${formatLongDuration(Math.abs(difference))} ${direction} (${percentage}%)`;
};

module.exports = {
  evidenceStrength,
  formatDifference,
  formatLongDuration,
  projectionEvidenceStatus,
};
