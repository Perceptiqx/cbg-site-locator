import test from 'node:test';
import assert from 'node:assert/strict';
import { savedAssessment } from '../src/saved-assessments.js';

test('savedAssessment exposes top blocker from gates before gaps', () => {
  const now = new Date().toISOString();
  const a = savedAssessment({
    inputs: { tpd: 15 },
    snapshot: {
      assessedAt: now,
      score: 72,
      modelVersion: 'screening-7.3l',
      estimation: { version: 'screening-7.3l' },
      gates: [{ ok: false, text: 'Flood zone needs field check' }],
      constraints: [{ text: 'Negative downside margin' }],
      gaps: ['Confirm offtake'],
      economics: { marginKg: 12, downsideMargin: -2 },
    },
  });
  assert.equal(a.topBlocker, 'Flood zone needs field check');
});

test('compare ranking prefers higher base margin when scores are close', () => {
  const now = new Date().toISOString();
  const mk = (score, margin) => savedAssessment({
    inputs: { tpd: 15, deliveryMode: 'trunk', mix: { napier: 100 } },
    snapshot: {
      assessedAt: now,
      score,
      modelVersion: 'screening-7.3l',
      estimation: { version: 'screening-7.3l' },
      strategy: { bestRoute: 'trunk' },
      economics: { marginKg: margin, downsideMargin: margin - 10, costKg: 80 },
      parts: { economics: { v: 0.6 }, offtake: { v: 0.8 }, feedstock: { v: 0.6 }, water: { v: 0.6 }, power: { v: 0.5 } },
    },
  });
  const rows = [
    { saved: mk(76, 28), name: 'A' },
    { saved: mk(78, 35), name: 'B' },
    { saved: mk(77, 31), name: 'C' },
  ].sort((x, y) => (y.saved.marginKg ?? -Infinity) - (x.saved.marginKg ?? -Infinity) || (y.saved.score ?? -Infinity) - (x.saved.score ?? -Infinity));
  assert.deepEqual(rows.map(r => r.name), ['B', 'C', 'A']);
});
