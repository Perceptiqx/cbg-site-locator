import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SNAP = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data/snapshots/gw_wells_ap_tg.json');
const UI_FIELDS = ['latest', 'deepest', 'shallowest', 'monthly', 'trend30', 'dry_est', 'last_year', 'd', 'name', 'source'];

test('gw_wells_ap_tg snapshot stations are objects with expected optional fields', () => {
  const snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  assert.ok(Array.isArray(snap.stations) && snap.stations.length > 0);
  for (const s of snap.stations) {
    assert.equal(typeof s.name, 'string');
    for (const k of UI_FIELDS) {
      if (k in s && s[k] != null && k === 'monthly') assert.ok(Array.isArray(s[k]));
    }
    if (s.deepest) assert.ok(Number.isFinite(s.deepest.depth));
    if (s.shallowest) assert.ok(Number.isFinite(s.shallowest.depth));
    if (s.latest) assert.ok(Number.isFinite(s.latest.depth));
  }
});