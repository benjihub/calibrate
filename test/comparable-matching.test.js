const assert = require('node:assert/strict');
const test = require('node:test');

const {
  matchComparableIssues,
  matchIssue,
  applyExclusions,
  buildComparableEstimate,
  WEIGHTS,
  DEFAULT_MINIMUM_SAMPLE_SIZE,
} = require('../src/analysis/comparable-matching');
const { analyzeHistoricalIssues } = require('../src/analysis/calibration-engine');

const issue = (key, overrides = {}) => ({
  key,
  issueType: 'Story',
  similarityKey: null,
  storyPointsValue: null,
  components: [],
  labels: [],
  statusCategory: 'done',
  status: 'Done',
  originalEstimateSeconds: null,
  timeSpentSeconds: null,
  ...overrides,
});

test('WEIGHTS sum to 100', () => {
  let total = 0;
  for (const key of Object.keys(WEIGHTS)) {
    total += WEIGHTS[key];
  }
  assert.equal(total, 100);
});

test('DEFAULT_MINIMUM_SAMPLE_SIZE is 3', () => {
  assert.equal(DEFAULT_MINIMUM_SAMPLE_SIZE, 3);
});

test('matches exact issue type only', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
    storyPointsValue: 5,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
      storyPointsValue: 5,
    }),
    issue('HIST-2', {
      issueType: 'Bug',
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
      storyPointsValue: 13,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 1);
  const hist1 = result.matches.find((m) => m.issueKey === 'HIST-1');
  const hist2 = result.matches.find((m) => m.issueKey === 'HIST-2');
  assert.ok(hist1.matchReasons.includes('Same issue type'));
  assert.ok(!hist2.matchReasons.includes('Same issue type'));
  assert.equal(hist2.score, 0);
  assert.deepEqual(hist2.matchReasons, []);
});

test('matches exact similarityKey only', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    similarityKey: 'frontend',
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
    storyPointsValue: 13,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Bug',
      similarityKey: 'frontend',
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      similarityKey: 'frontend',
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 1);
  const hist1 = result.matches.find((m) => m.issueKey === 'HIST-1');
  const hist2 = result.matches.find((m) => m.issueKey === 'HIST-2');
  assert.equal(hist1.score, 0);
  assert.deepEqual(hist1.matchReasons, []);
  assert.ok(hist2.matchReasons.includes('Same issue type'));
  assert.ok(hist2.matchReasons.includes('Same similarity key'));
});

test('does not match missing similarityKey on either side', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    similarityKey: null,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    similarityKey: null,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.ok(
    !result.matches[0].matchReasons.includes('Same similarity key'),
    'similarityKey should not match when missing on either issue'
  );
});

test('matches Story Points within ±1', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    storyPointsValue: 5,
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      storyPointsValue: 5,
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      storyPointsValue: 6,
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      storyPointsValue: 4,
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-4', {
      issueType: 'Story',
      storyPointsValue: 7,
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  const spMatchKeys = result.matches
    .filter((m) => m.matchReasons.includes('Story Points within ±1'))
    .map((m) => m.issueKey);
  assert.deepEqual(spMatchKeys, ['HIST-1', 'HIST-2', 'HIST-3']);
  assert.ok(!spMatchKeys.includes('HIST-4'));
});

test('matches Story Points exactly at boundary ±1', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    storyPointsValue: 5,
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    storyPointsValue: 6,
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const result = matchComparableIssues(current, [candidate]);
  assert.ok(
    result.matches[0].matchReasons.includes('Story Points within ±1'),
    'storyPointsValue 6 should match 5 within ±1'
  );
});

test('matches original estimate within ±50%', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
    storyPointsValue: 13,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 50,
      timeSpentSeconds: 100,
      storyPointsValue: 13,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 150,
      timeSpentSeconds: 300,
      storyPointsValue: 13,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 49,
      timeSpentSeconds: 100,
      storyPointsValue: 13,
    }),
    issue('HIST-4', {
      issueType: 'Story',
      originalEstimateSeconds: 151,
      timeSpentSeconds: 300,
      storyPointsValue: 13,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  const estMatchKeys = result.matches
    .filter((m) => m.matchReasons.includes('Original estimate within ±50%'))
    .map((m) => m.issueKey);
  assert.deepEqual(estMatchKeys, ['HIST-1', 'HIST-2']);
  assert.ok(!estMatchKeys.includes('HIST-3'));
  assert.ok(!estMatchKeys.includes('HIST-4'));
});

test('matches shared components', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    components: ['Backend', 'API'],
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      components: ['Backend'],
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      components: ['Frontend'],
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      components: [],
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  const compMatchKeys = result.matches
    .filter((m) => m.matchReasons.includes('Shared component(s)'))
    .map((m) => m.issueKey);
  assert.deepEqual(compMatchKeys, ['HIST-1']);
  assert.ok(!compMatchKeys.includes('HIST-2'));
  assert.ok(!compMatchKeys.includes('HIST-3'));
});

test('matches shared labels', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    labels: ['frontend', 'urgent'],
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      labels: ['frontend'],
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      labels: ['backend'],
      originalEstimateSeconds: 500,
      timeSpentSeconds: 1000,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  const labelMatchKeys = result.matches
    .filter((m) => m.matchReasons.includes('Shared label(s)'))
    .map((m) => m.issueKey);
  assert.deepEqual(labelMatchKeys, ['HIST-1']);
  assert.ok(!labelMatchKeys.includes('HIST-2'));
});

test('combines multiple matching criteria', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    similarityKey: 'auth',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    similarityKey: 'auth',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].score, 100);
  assert.deepEqual(result.matches[0].matchReasons, [
    'Same issue type',
    'Same similarity key',
    'Story Points within ±1',
    'Original estimate within ±50%',
    'Shared component(s)',
    'Shared label(s)',
  ]);
});

test('returns no match when no criteria match', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Bug',
    storyPointsValue: 13,
    components: ['ui'],
    labels: ['docs'],
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matchedCount, 0);
  assert.equal(result.unmatchedCount, 1);
  assert.equal(result.matches[0].score, 0);
  assert.deepEqual(result.matches[0].matchReasons, []);
});

test('handles missing comparison fields safely', () => {
  const current = issue('CUR-1', {
    issueType: null,
    storyPointsValue: null,
    components: null,
    labels: null,
    originalEstimateSeconds: null,
    timeSpentSeconds: null,
  });

  const candidate = issue('HIST-1', {
    issueType: null,
    storyPointsValue: null,
    components: null,
    labels: null,
    originalEstimateSeconds: null,
    timeSpentSeconds: null,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matchedCount, 0);
  assert.equal(result.matches.length, 0);
});

test('excludes non-completed issues', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      statusCategory: 'in progress',
      status: 'In Progress',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      statusCategory: 'done',
      status: 'Done',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.matches[0].issueKey, 'HIST-2');
});

test('excludes issues with missing original estimate', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: null,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 0,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.matches[0].issueKey, 'HIST-3');
});

test('excludes issues with missing actual time', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: null,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.matches[0].issueKey, 'HIST-2');
});

test('excludes current issue itself', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('CUR-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.matches[0].issueKey, 'HIST-1');
  assert.ok(!result.matches.some((m) => m.issueKey === 'CUR-1'));
});

test('enforces minimum sample threshold', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.eligibleCount, 2);
  assert.equal(result.sufficient, false);
  assert.equal(result.status, 'insufficient-data');
});

test('meets minimum sample threshold with three eligible matches', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.eligibleCount, 3);
  assert.equal(result.sufficient, true);
  assert.equal(result.status, 'eligible');
});

test('deterministic scoring', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    similarityKey: 'auth',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    similarityKey: 'auth',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result1 = matchComparableIssues(current, [candidate]);
  const result2 = matchComparableIssues(current, [candidate]);

  assert.deepEqual(result1, result2);
});

test('sorts matches deterministically by score descending, then key ascending', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('ZEB-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('AAA-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('MID-1', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matches[0].issueKey, 'AAA-1');
  assert.equal(result.matches[1].issueKey, 'ZEB-1');
  assert.equal(result.matches[2].issueKey, 'MID-1');
});

test('includes actualToEstimatedRatio for matched issues with valid data', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 150,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matches[0].actualToEstimatedRatio, 1.5);
});

test('returns null actualToEstimatedRatio when candidate data is missing', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    originalEstimateSeconds: null,
    timeSpentSeconds: null,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matchedCount, 0);
  assert.equal(result.matches.length, 0);
});

test('does not convert Story Points into time', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    storyPointsValue: 5,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    storyPointsValue: 13,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matches[0].score, WEIGHTS.issueType + WEIGHTS.originalEstimate);
  assert.deepEqual(result.matches[0].matchReasons, [
    'Same issue type',
    'Original estimate within ±50%',
  ]);
  assert.equal(result.matches[0].storyPointsValue, 13);
  assert.equal(result.matches[0].actualToEstimatedRatio, 2);
});

test('handles empty historical issue list', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, []);

  assert.equal(result.eligibleCount, 0);
  assert.equal(result.matchedCount, 0);
  assert.equal(result.unmatchedCount, 0);
  assert.deepEqual(result.matches, []);
  assert.equal(result.sufficient, false);
  assert.equal(result.status, 'insufficient-data');
});

test('matches issues with null similarityKey safely', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    similarityKey: null,
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    similarityKey: null,
    originalEstimateSeconds: 500,
    timeSpentSeconds: 1000,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matches[0].score, WEIGHTS.issueType + WEIGHTS.originalEstimate);
  assert.ok(
    !result.matches[0].matchReasons.includes('Same similarity key'),
    'similarityKey should not match when missing on either issue'
  );
});

test('different issue types are a hard compatibility blocker', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
  });

  const candidate = issue('HIST-1', {
    issueType: 'Bug',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matchedCount, 0);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].score, 0);
  assert.deepEqual(result.matches[0].matchReasons, []);
});

test('different issue types prevent secondary match override', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
  });

  const candidate = issue('HIST-1', {
    issueType: 'Bug',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matches[0].score, 0);
  assert.deepEqual(result.matches[0].matchReasons, []);
  assert.ok(!result.matches[0].matchReasons.includes('Shared component(s)'));
  assert.ok(!result.matches[0].matchReasons.includes('Shared label(s)'));
  assert.ok(!result.matches[0].matchReasons.includes('Story Points within ±1'));
  assert.ok(!result.matches[0].matchReasons.includes('Original estimate within ±50%'));
});

test('missing issue types do not conflict', () => {
  const current = issue('CUR-1', {
    issueType: null,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: null,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, [candidate]);

  // Both missing issue types: no conflict, but also no issueType match
  assert.equal(result.matches[0].score, WEIGHTS.originalEstimate);
  assert.deepEqual(result.matches[0].matchReasons, ['Original estimate within ±50%']);
});

test('one missing issue type does not conflict with present issue type', () => {
  const current = issue('CUR-1', {
    issueType: null,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, [candidate]);

  assert.equal(result.matches[0].score, WEIGHTS.originalEstimate);
  assert.deepEqual(result.matches[0].matchReasons, ['Original estimate within ±50%']);
});

test('zero-score candidates do not count toward sample sufficiency', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Task',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.eligibleCount, 3);
  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 2);
  assert.equal(result.sufficient, false);
  assert.equal(result.status, 'insufficient-data');
});

test('sample sufficiency counts only matched issues', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-4', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.eligibleCount, 4);
  assert.equal(result.matchedCount, 3);
  assert.equal(result.unmatchedCount, 1);
  assert.equal(result.sufficient, true);
  assert.equal(result.status, 'eligible');
  assert.equal(result.evidence.sampleSize, 3);
  assert.equal(result.evidence.supportingIssueKeys.length, 3);
});

test('evidence does not include zero-score issues', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-4', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  assert.equal(result.matchedCount, 1);
  assert.equal(result.evidence.sampleSize, 1);
  assert.deepEqual(result.evidence.supportingIssueKeys, ['HIST-1']);
  assert.equal(result.sufficient, false);
});

test('analyzeHistoricalIssues includes comparableMatches in each feedback', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-3', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  result.individualIssueFeedback.forEach((feedback) => {
    assert.ok(feedback.comparableMatches);
    assert.equal(feedback.comparableMatches.currentIssueKey, feedback.issueKey);
    assert.ok(Array.isArray(feedback.comparableMatches.matches));
    assert.ok(typeof feedback.comparableMatches.matchedCount === 'number');
    assert.ok(typeof feedback.comparableMatches.sufficient === 'boolean');
    assert.ok(Array.isArray(feedback.comparableMatches.limitations));
    assert.ok(feedback.comparableMatches.limitations.length > 0);
  });
});

test('current issue is excluded from its own comparable matches', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-3', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  assert.ok(!feedback1.comparableMatches.matches.some((m) => m.issueKey === 'CAL-1'));
});

test('comparable matches include issue details', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-3', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  const match = feedback1.comparableMatches.matches.find((m) => m.issueKey === 'CAL-2');
  assert.ok(match);
  assert.equal(match.issueKey, 'CAL-2');
  assert.equal(match.issueType, 'Story');
  assert.equal(match.originalEstimateSeconds, 100);
  assert.equal(match.timeSpentSeconds, 200);
  assert.equal(match.storyPointsValue, 5);
  assert.equal(match.actualToEstimatedRatio, 2);
});

test('portfolio-level estimate is preserved alongside comparable matches', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-3', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  // Portfolio-level estimate should still be available
  assert.ok(feedback1.time.expectedActualSeconds);
  assert.equal(feedback1.time.expectedActualSeconds.value, 200); // 100 * 2.0 ratio
  // CAL-2 and CAL-3 match CAL-1 (same type, same estimate, same story points)
  assert.equal(feedback1.comparableMatches.matchedCount, 2);
});

test('insufficient comparable matches shows insufficient-data', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Bug', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  // CAL-2 is a different issue type, so it won't match (different issue type is a hard blocker)
  assert.equal(feedback1.comparableMatches.matchedCount, 0);
  assert.equal(feedback1.comparableMatches.sufficient, false);
  assert.equal(feedback1.comparableMatches.status, 'insufficient-data');
  assert.ok(feedback1.comparableMatches.evidence.supportingIssueKeys.length === 0);
});

test('insufficient comparable matches still shows portfolio-level estimate', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Bug', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-3', issueType: 'Bug', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  // CAL-2 and CAL-3 are different issue types, so they don't match CAL-1 for comparable matching
  // But they contribute to the portfolio-level ratio
  assert.equal(feedback1.comparableMatches.matchedCount, 0);
  assert.equal(feedback1.comparableMatches.sufficient, false);
  // Portfolio-level estimate should still be available (3 issues total)
  assert.ok(feedback1.time.expectedActualSeconds);
  assert.equal(feedback1.time.expectedActualSeconds.value, 200);
});

test('sufficient comparable matches shows eligible status', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-3', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
    { key: 'CAL-4', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  // CAL-2, CAL-3, CAL-4 all match CAL-1 (same type, same estimate, same story points)
  assert.equal(feedback1.comparableMatches.matchedCount, 3);
  assert.equal(feedback1.comparableMatches.sufficient, true);
  assert.equal(feedback1.comparableMatches.status, 'eligible');
  assert.equal(feedback1.comparableMatches.evidence.sampleSize, 3);
  assert.deepEqual(feedback1.comparableMatches.evidence.supportingIssueKeys, ['CAL-2', 'CAL-3', 'CAL-4']);
});

test('comparable matches handle missing fields safely', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: null, timeSpentSeconds: null, storyPointsValue: null, components: [], labels: [] },
    { key: 'CAL-2', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  // CAL-1 has null estimate, so it's not eligible as a candidate
  // CAL-2 matches CAL-1? No - CAL-1 is the current issue, CAL-2 is the candidate
  // CAL-2 has valid estimate and time, same issue type → matches CAL-1
  assert.equal(feedback1.comparableMatches.matchedCount, 1);
});

test('no comparable candidates returns empty matches', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  assert.equal(feedback1.comparableMatches.eligibleCount, 0);
  assert.equal(feedback1.comparableMatches.matchedCount, 0);
  assert.deepEqual(feedback1.comparableMatches.matches, []);
  assert.equal(feedback1.comparableMatches.sufficient, false);
  assert.equal(feedback1.comparableMatches.status, 'insufficient-data');
});

test('no comparable candidates returns empty matches', () => {
  const result = analyzeHistoricalIssues([
    { key: 'CAL-1', issueType: 'Story', statusCategory: 'done', status: 'Done', originalEstimateSeconds: 100, timeSpentSeconds: 200, storyPointsValue: 5, components: [], labels: [] },
  ]);

  const feedback1 = result.individualIssueFeedback.find((f) => f.issueKey === 'CAL-1');
  assert.equal(feedback1.comparableMatches.eligibleCount, 0);
  assert.equal(feedback1.comparableMatches.matchedCount, 0);
  assert.deepEqual(feedback1.comparableMatches.matches, []);
  assert.equal(feedback1.comparableMatches.sufficient, false);
  assert.equal(feedback1.comparableMatches.status, 'insufficient-data');
});

test('applyExclusions excludes one comparison', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  assert.equal(result.matchedCount, 3);

  const excluded = applyExclusions(result.matches, ['HIST-1']);
  assert.equal(excluded.includedCount, 2);
  assert.equal(excluded.excludedCount, 1);
  assert.equal(excluded.sufficient, false);
  assert.equal(excluded.status, 'insufficient-data');
  assert.deepEqual(excluded.includedMatches.map((m) => m.issueKey), ['HIST-2', 'HIST-3']);
});

test('applyExclusions restores an excluded comparison', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  // First exclude HIST-1
  const excludedOnce = applyExclusions(result.matches, ['HIST-1']);
  assert.equal(excludedOnce.includedCount, 2);
  assert.equal(excludedOnce.sufficient, false);

  // Then restore HIST-1 (exclude nothing)
  const restored = applyExclusions(result.matches, []);
  assert.equal(restored.includedCount, 3);
  assert.equal(restored.excludedCount, 0);
  assert.equal(restored.sufficient, true);
  assert.equal(restored.status, 'eligible');
});

test('applyExclusions excluding enough issues falls below three', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  assert.equal(result.matchedCount, 3);
  assert.equal(result.sufficient, true);

  // Exclude two issues - now only one remains
  const excluded = applyExclusions(result.matches, ['HIST-1', 'HIST-2']);
  assert.equal(excluded.includedCount, 1);
  assert.equal(excluded.excludedCount, 2);
  assert.equal(excluded.sufficient, false);
  assert.equal(excluded.status, 'insufficient-data');
});

test('applyExclusions excludes zero-score candidates (they remain excluded)', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Bug',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  // HIST-2 has different issue type, so score = 0
  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 1);

  // Excluding the zero-score candidate doesn't change included count
  const excluded = applyExclusions(result.matches, ['HIST-2']);
  assert.equal(excluded.includedCount, 1);
  assert.equal(excluded.excludedCount, 1);
  assert.equal(excluded.sufficient, false);
});

test('applyExclusions excludes non-existent candidate gracefully', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);

  // Exclude a non-existent key
  const excluded = applyExclusions(result.matches, ['NONEXISTENT']);
  assert.equal(excluded.includedCount, 1);
  assert.equal(excluded.excludedCount, 0);
  assert.equal(excluded.sufficient, false);
});

test('applyExclusions empty excludedIssueKeys keeps all matches', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  const excluded = applyExclusions(result.matches, []);
  assert.equal(excluded.includedCount, 3);
  assert.equal(excluded.excludedCount, 0);
  assert.equal(excluded.sufficient, true);
});

test('applyExclusions preserves match scores and reasons', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    similarityKey: 'auth',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidate = issue('HIST-1', {
    issueType: 'Story',
    similarityKey: 'auth',
    storyPointsValue: 5,
    components: ['api'],
    labels: ['security'],
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const result = matchComparableIssues(current, [candidate]);
  assert.equal(result.matches[0].score, 100);

  const excluded = applyExclusions(result.matches, []);
  assert.equal(excluded.includedMatches[0].score, 100);
  assert.deepEqual(excluded.includedMatches[0].matchReasons, [
    'Same issue type',
    'Same similarity key',
    'Story Points within ±1',
    'Original estimate within ±50%',
    'Shared component(s)',
    'Shared label(s)',
  ]);
});

test('buildComparableEstimate computes median ratio from included matches', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 150,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 250,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  const estimate = buildComparableEstimate(result.matches, [], 100);

  assert.equal(estimate.sampleSize, 3);
  assert.equal(estimate.medianRatio, 2);
  assert.equal(estimate.estimatedActualSeconds, 200);
  assert.equal(estimate.evidence.status, 'Estimate');
});

test('buildComparableEstimate excludes excluded issues', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-4', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  // Exclude two issues - only 2 remain, below threshold
  const estimate = buildComparableEstimate(result.matches, ['HIST-1', 'HIST-2'], 100);

  assert.equal(estimate.sampleSize, 2);
  assert.equal(estimate.medianRatio, 2);
  assert.equal(estimate.estimatedActualSeconds, 200);
  assert.equal(estimate.evidence.status, 'Unknown');
});

test('buildComparableEstimate does not convert Story Points to time', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: null,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 0,
      timeSpentSeconds: 200,
    }),
    issue('HIST-4', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: null,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  const estimate = buildComparableEstimate(result.matches, [], 100);

  // Only HIST-1 has a valid ratio (100/100 = 1). Others have missing/null/zero estimates or missing time.
  assert.equal(estimate.sampleSize, 1);
  assert.equal(estimate.medianRatio, 2);
  assert.equal(estimate.sufficient, false);
  assert.equal(estimate.status, 'insufficient-data');
});

test('buildComparableEstimate computes ratio variation stats', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 100,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      originalEstimateSeconds: 100,
      timeSpentSeconds: 300,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  const estimate = buildComparableEstimate(result.matches, [], 100);

  assert.equal(estimate.minRatio, 1);
  assert.equal(estimate.maxRatio, 3);
  assert.equal(estimate.medianRatio, 2);
  assert.equal(estimate.p50Ratio, 2);
  assert.equal(estimate.p80Ratio, 2.6);
  assert.equal(estimate.ratioStdDev, 0.8165);
  assert.equal(estimate.estimatedActualSeconds, 200);
});

test('buildComparableEstimate does not convert Story Points to time', () => {
  const current = issue('CUR-1', {
    issueType: 'Story',
    storyPointsValue: 5,
    originalEstimateSeconds: 100,
    timeSpentSeconds: 200,
  });

  const candidates = [
    issue('HIST-1', {
      issueType: 'Story',
      storyPointsValue: 13,
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-2', {
      issueType: 'Story',
      storyPointsValue: 8,
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
    issue('HIST-3', {
      issueType: 'Story',
      storyPointsValue: 13,
      originalEstimateSeconds: 100,
      timeSpentSeconds: 200,
    }),
  ];

  const result = matchComparableIssues(current, candidates);
  const estimate = buildComparableEstimate(result.matches, [], 100);

  assert.equal(estimate.medianRatio, 2);
  assert.equal(estimate.estimatedActualSeconds, 200);
  assert.equal(estimate.sampleSize, 3);
});

test('buildComparableEstimate handles empty matches', () => {
  const result = matchComparableIssues(
    issue('CUR-1', { issueType: 'Story', originalEstimateSeconds: 100, timeSpentSeconds: 200 }),
    []
  );
  const estimate = buildComparableEstimate(result.matches, [], 100);

  assert.equal(estimate.sampleSize, 0);
  assert.equal(estimate.medianRatio, null);
  assert.equal(estimate.estimatedActualSeconds, null);
  assert.equal(estimate.evidence.status, 'Unknown');
});

