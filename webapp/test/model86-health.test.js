/**
 * Model 8.6 §6 — health batches of 4, 8 s, hard-stop 40 s; preview bypass helper.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  healthReport, previewHeaders, PROBE_BATCH_SIZE, PROBE_TIMEOUT_MS, LIVE_BUDGET_MS,
} from '../api/_lib/site-health.js';

test('8.6 health constants: batch 4, timeout 8s, budget 40s', () => {
  assert.equal(PROBE_BATCH_SIZE, 4);
  assert.equal(PROBE_TIMEOUT_MS, 8000);
  assert.equal(LIVE_BUDGET_MS, 40000);
});

test('8.6 previewHeaders uses VERCEL_AUTOMATION_BYPASS_SECRET', () => {
  const prev = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = 'test-bypass';
  try {
    assert.equal(previewHeaders()['x-vercel-protection-bypass'], 'test-bypass');
    assert.equal(previewHeaders({ accept: 'application/json' }).accept, 'application/json');
  } finally {
    if (prev === undefined) delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    else process.env.VERCEL_AUTOMATION_BYPASS_SECRET = prev;
  }
});

test('8.6 live probes run in batches and stay under 40 s with fast probe', async () => {
  let maxConcurrent = 0, inflight = 0;
  const r = await healthReport({
    live: true,
    probe: async () => {
      inflight += 1;
      maxConcurrent = Math.max(maxConcurrent, inflight);
      await new Promise(r => setTimeout(r, 5));
      inflight -= 1;
      return { httpStatus: 200, latencyMs: 5, value: { ok: true }, step: 'live' };
    },
  });
  assert.ok(maxConcurrent <= PROBE_BATCH_SIZE, `concurrency ${maxConcurrent} > ${PROBE_BATCH_SIZE}`);
  assert.ok(r.live.elapsedMs < LIVE_BUDGET_MS);
  assert.equal(r.live.batchSize, 4);
  assert.equal(r.live.hardStopMs, 40000);
  assert.equal(r.ok, true);
  assert.equal(r.model, '8.8.1');
});

test('8.6 live hard-stop marks remaining probes timed out and keeps ok', async () => {
  // Each probe burns 15 s; with budget 40 s only ~2 batches of 4 can finish before hard-stop.
  const slow = await healthReport({
    live: true,
    probe: async () => {
      await new Promise(r => setTimeout(r, 15000));
      return { httpStatus: 200, latencyMs: 15000, value: { ok: true }, step: 'live' };
    },
  });
  assert.equal(slow.ok, true);
  assert.ok(slow.live.elapsedMs <= LIVE_BUDGET_MS + 2000, `elapsed ${slow.live.elapsedMs}`);
  assert.ok(
    slow.live.timedOut === true || (slow.live.counts['timed out'] || 0) >= 1,
    `expected timed out markers: ${JSON.stringify(slow.live.counts)}`,
  );
});
