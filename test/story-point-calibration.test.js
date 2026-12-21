const assert = require('node:assert/strict');
const test = require('node:test');

const { analyzeStoryPointCalibration } = require('../src/analysis/story-point-calibration');

test('calculates Story Point distributions and variation independently', () => {
  const result = analyzeStoryPointCalibration([
    { key: 'CAL-1', storyPointsValue: 0, issueType: 'Story' },
    { key: 'CAL-2', storyPointsValue: 1, issueType: 'Story' },
    { key: 'CAL-3', storyPointsValue: 1, issueType: 'Story' },
    { key: 'CAL-4', storyPointsValue: 3, issueType: 'Bug' },
    { key: 'CAL-5', storyPointsValue: null, issueType: 'Story' },
  ]);

  assert.equal(result.status, 'verified');
  assert.equal(result.populatedCount, 4);
  assert.equal(result.missingCount, 1);
  assert.deepEqual(result.distribution.frequencies, [
    { value: 0, count: 1 },
    { value: 1, count: 2 },
    { value: 3, count: 1 },
  ]);
  assert.equal(result.variation.minimum, 0);
  assert.equal(result.variation.maximum, 3);
  assert.equal(result.variation.range, 3);
  assert.equal(result.distribution.evidence.status, 'Verified');
  assert.match(result.limitations[0], /never converted into time/);
});

test('reports missing Story Points and insufficient calibration evidence', () => {
  const result = analyzeStoryPointCalibration([
    { key: 'CAL-1', storyPointsValue: null },
    { key: 'CAL-2' },
  ]);

  assert.equal(result.status, 'insufficient-data');
  assert.equal(result.populatedCount, 0);
  assert.equal(result.missingCount, 2);
  assert.deepEqual(result.distribution.frequencies, []);
  assert.equal(result.variation.median, null);
  assert.equal(result.variation.evidence.status, 'Unknown');
});

test('only reports similar-work patterns when a group has enough evidence', () => {
  const result = analyzeStoryPointCalibration([
    { key: 'CAL-1', storyPointsValue: 1, issueType: 'Story' },
    { key: 'CAL-2', storyPointsValue: 2, issueType: 'Story' },
    { key: 'CAL-3', storyPointsValue: 2, issueType: 'Story' },
    { key: 'CAL-4', storyPointsValue: 5, issueType: 'Bug' },
  ]);

  assert.deepEqual(result.similarWorkPatterns.patterns, [
    {
      group: 'Story',
      sampleSize: 3,
      distribution: [
        { value: 1, count: 1 },
        { value: 2, count: 2 },
      ],
      evidence: {
        status: 'Verified',
        confidenceLevel: 'Low',
        sampleSize: 3,
        dataCompleteness: 1,
        supportingIssueKeys: ['CAL-1', 'CAL-2', 'CAL-3'],
        limitations: ['Similarity is based only on the supplied similarityKey or issue type.'],
      },
      status: 'verified',
    },
  ]);
  assert.equal(result.similarWorkPatterns.insufficientGroups[0].group, 'Bug');
});
