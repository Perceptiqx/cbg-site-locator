/** Recorded /api-replay stack — authoritative scores for T1 parity (83 / 88). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGoldenWithApiReplay } from './helpers/golden-eval-api-replay.mjs';

for (const [id, score] of [['A', 83], ['Kondapalli', 88]]) {
  test(`recorded api-replay ${id} → ${score}`, async () => {
    const { A } = await evaluateGoldenWithApiReplay(id);
    assert.equal(Math.round(A.score.score), score);
    assert.match(A.decision?.feasibility?.outcome || '', /Strong/i);
  });
}