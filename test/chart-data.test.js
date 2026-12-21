const assert = require('node:assert/strict');
const test = require('node:test');

const {
  buildStoryPointPieData,
  buildTimeOutcomePieData,
  hasPieChartData,
} = require('../src/frontend/chart-data');

test('time outcome chart data uses separate color, label, and value fields', () => {
  const data = buildTimeOutcomePieData({
    underestimation: { count: 2 },
    overestimation: { count: 1 },
    accurate: { count: 0 },
  });

  assert.deepEqual(data, [
    { type: 'underestimated', label: 'Underestimated', value: 2 },
    { type: 'overestimated', label: 'Overestimated', value: 1 },
  ]);
  assert.ok(data.every((item) => item.type && item.label && item.value > 0));
});

test('Story Point chart data maps populated frequencies and excludes invalid counts', () => {
  const data = buildStoryPointPieData([
    { value: 1, count: 2 },
    { value: 2, count: 0 },
    { value: 3, count: 1 },
    { value: 4, count: null },
  ]);

  assert.deepEqual(data, [
    { type: '1', label: '1 pts', value: 2 },
    { type: '3', label: '3 pts', value: 1 },
  ]);
});

test('chart rendering condition is false for empty or missing data', () => {
  assert.equal(hasPieChartData([]), false);
  assert.equal(hasPieChartData(undefined), false);
  assert.equal(hasPieChartData([{ type: 'done', label: 'Done', value: 1 }]), true);
});
