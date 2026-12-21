const positiveCount = (value) => Number.isFinite(value) && value > 0;

const buildTimeOutcomePieData = (patterns = {}) => [
  {
    type: 'underestimated',
    label: 'Underestimated',
    value: patterns.underestimation?.count,
  },
  {
    type: 'overestimated',
    label: 'Overestimated',
    value: patterns.overestimation?.count,
  },
  {
    type: 'accurate',
    label: 'Accurate',
    value: patterns.accurate?.count,
  },
].filter((item) => positiveCount(item.value));

const buildStoryPointPieData = (frequencies) => (
  (Array.isArray(frequencies) ? frequencies : [])
    .map((frequency) => ({
      type: String(frequency?.value ?? ''),
      label: `${frequency?.value ?? 'Missing'} pts`,
      value: frequency?.count,
    }))
    .filter((item) => positiveCount(item.value) && item.type !== '')
);

const hasPieChartData = (data) => Array.isArray(data) && data.length > 0;

module.exports = {
  buildStoryPointPieData,
  buildTimeOutcomePieData,
  hasPieChartData,
};
