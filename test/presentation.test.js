const assert = require('node:assert/strict');
const test = require('node:test');

const {
  evidenceStrength,
  formatDifference,
  formatLongDuration,
  projectionEvidenceStatus,
} = require('../src/frontend/presentation');

test('evidence strength uses valid supporting issue count bands', () => {
  assert.equal(evidenceStrength(0), 'Preliminary');
  assert.equal(evidenceStrength(2), 'Preliminary');
  assert.equal(evidenceStrength(3), 'Supported');
  assert.equal(evidenceStrength(9), 'Supported');
  assert.equal(evidenceStrength(10), 'Strong');
});

test('formatLongDuration rounds floating-point seconds into readable units', () => {
  assert.equal(formatLongDuration(720.0000000000009), '12 minutes');
  assert.equal(formatLongDuration(0), '0 seconds');
});

test('formatDifference preserves direction and uses a rounded percentage', () => {
  assert.equal(formatDifference(7200, 7920), '12 minutes less (9.1%)');
  assert.equal(formatDifference(7920, 7200), '12 minutes more (10.0%)');
  assert.equal(formatDifference(7200, 7200), '0 seconds the same (0.0%)');
});

test('projection evidence is Estimate only when a projection exists', () => {
  assert.equal(projectionEvidenceStatus({ status: 'Verified' }, true), 'Estimate');
  assert.equal(projectionEvidenceStatus({ status: 'Verified' }, false), 'Verified');
  assert.equal(projectionEvidenceStatus({ status: 'Unknown' }, true), 'Unknown');
  assert.equal(projectionEvidenceStatus(null, false), 'Unknown');
});
