const sortNumbers = (values) => [...values].sort((left, right) => left - right);

const median = (values) => percentile(values, 0.5);

const percentile = (values, percentileValue) => {
  if (!values.length) {
    return null;
  }

  const sorted = sortNumbers(values);
  const position = (sorted.length - 1) * percentileValue;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);

  if (lower === upper) {
    return sorted[lower];
  }

  const weight = position - lower;
  return sorted[lower] + ((sorted[upper] - sorted[lower]) * weight);
};

const mean = (values) => (
  values.length ? values.reduce((total, value) => total + value, 0) / values.length : null
);

const standardDeviation = (values) => {
  if (!values.length) {
    return null;
  }

  const average = mean(values);
  const variance = values.reduce(
    (total, value) => total + ((value - average) ** 2),
    0,
  ) / values.length;

  return Math.sqrt(variance);
};

const round = (value, decimals = 4) => {
  if (value === null || value === undefined) {
    return null;
  }

  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

module.exports = {
  mean,
  median,
  percentile,
  round,
  standardDeviation,
};
