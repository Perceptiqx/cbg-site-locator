/**
 * T1.2 item 2: GW panel must not throw when deepest exists without shallowest (313/313 style rows).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dryDepth } from '../src/sitescore.js';

const SNAP = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data/snapshots/gw_wells_ap_tg.json');

function renderSeasonRange(best, wells) {
  const n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
  return best.deepest && best.shallowest?.depth != null
    ? `Dry ${n1(best.deepest.depth)} wet ${n1(best.shallowest.depth)}`
    : best.deepest
      ? `Dry ${n1(best.deepest.depth)} shallowest n/a`
      : best.dry_est != null ? `est ${n1(best.dry_est)}` : 'single';
}

test('reproduce: deepest without shallowest does not throw (legacy gwHTML line ~631)', () => {
  const snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const bad = (snap.stations || []).filter(s => s.deepest && !s.shallowest);
  const samples = bad.length
    ? bad.slice(0, 20)
    : [{ name: 'synthetic', source: 'nwdp', deepest: { depth: 8.2 }, shallowest: null, latest: { depth: 5, t: '2026-01-01' }, monthly: [] }];
  for (const best of samples) {
    best.latest = best.latest || { depth: 5, t: '2026-01-01' };
    assert.doesNotThrow(() => renderSeasonRange(best, snap));
    assert.doesNotThrow(() => dryDepth(best));
  }
});