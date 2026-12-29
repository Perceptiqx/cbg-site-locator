import test from 'node:test';
import assert from 'node:assert/strict';
import { siteRefreshFailedForScore } from '../src/lib/refresh-score-sources.js';

test('deployed-shaped refresh: manual-review operators do not set score refresh failure', () => {
  const sources = [
    { id: 'gobardhan', status: 'updated', records: 1446 },
    { id: 'megha-0', status: 'updated', records: 261 },
    { id: 'BGL', status: 'manual-review' },
    { id: 'Torrent', status: 'manual-review' },
  ];
  assert.equal(siteRefreshFailedForScore(sources), false);
});

test('gobardhan failed sets score refresh failure', () => {
  const sources = [
    { id: 'gobardhan', status: 'failed', error: 'timeout' },
    { id: 'megha-0', status: 'updated', records: 1 },
  ];
  assert.equal(siteRefreshFailedForScore(sources), true);
});

test('legacy unavailable rows on refresh do not alone gate (use failed + score ids)', () => {
  assert.equal(siteRefreshFailedForScore([{ id: 'gobardhan', status: 'unavailable' }]), false);
});

test('whole-request failure shapes: null or non-array sources', () => {
  assert.equal(siteRefreshFailedForScore(null), true);
  assert.equal(siteRefreshFailedForScore(undefined), true);
  assert.equal(siteRefreshFailedForScore({}), true);
});

test('parsed reply without a gobardhan row is a score refresh failure', () => {
  const sources = [
    { id: 'megha-0', status: 'updated', records: 261 },
    { id: 'BGL', status: 'manual-review' },
  ];
  assert.equal(siteRefreshFailedForScore(sources), true);
});

test('gobardhan updated with manual-review operators is not a score refresh failure', () => {
  assert.equal(
    siteRefreshFailedForScore([
      { id: 'gobardhan', status: 'updated', records: 1446 },
      { id: 'BGL', status: 'manual-review' },
    ]),
    false,
  );
});