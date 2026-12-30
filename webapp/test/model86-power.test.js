/**
 * Model 8.6 §3 — voltage inference, gati_shakti placeholder, TG Mac scaffold.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inferVoltages, GATI_SHAKTI_PLACEHOLDER } from '../shared/voltage-inference.js';
import { GLOBALS } from '../src/config/model-config.js';
import { snapshotHasLayer } from '../api/_lib/osm-infra.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('8.6 power tiles exist (from §1 tiled OSM)', () => {
  assert.equal(snapshotHasLayer(['AP'], 'power'), true);
});

test('8.6 inferVoltages labels estimate + DISCOM when untagged', () => {
  const { substations, lines } = inferVoltages(
    [
      { id: 'ss1', kind: 'substation', at: [80.25, 16.88], d: 1, voltage_kv: null },
      { id: 'ss2', kind: 'substation', at: [80.26, 16.89], d: 2, voltage_kv: 132, voltages_kv: [132] },
    ],
    [{ id: 'L1', kind: 'line', at: [80.251, 16.881], d: 0.5, voltage_kv: 33, voltages_kv: [33] }],
  );
  assert.equal(substations[0].voltage_inferred, true);
  assert.equal(substations[0].voltage_step, 'estimate');
  assert.equal(substations[0].discomCheck, true);
  assert.equal(substations[0].voltage_kv, 33);
  assert.equal(substations[1].voltage_inferred, false);
  assert.equal(lines[0].voltage_inferred, false);
});

test('8.6 unresolved voltage stays estimate without fabricating kV', () => {
  const { substations } = inferVoltages(
    [{ id: 'lonely', kind: 'substation', at: [80, 16], d: 1, voltage_kv: null }],
    [],
  );
  assert.equal(substations[0].voltage_kv, null);
  assert.equal(substations[0].voltage_step, 'estimate');
  assert.equal(substations[0].discomCheck, true);
});

test('8.6 gati_shakti placeholder disabled with empty layers', () => {
  assert.equal(GATI_SHAKTI_PLACEHOLDER.enabled, false);
  assert.deepEqual(GATI_SHAKTI_PLACEHOLDER.layers, []);
  assert.equal(GLOBALS.gati_shakti.value.enabled, false);
  assert.deepEqual(GLOBALS.gati_shakti.value.layers, []);
});

test('8.6 TG Mac power scaffold exists', () => {
  const p = path.join(ROOT, 'public/data/snapshots/tg_power.json');
  assert.ok(fs.existsSync(p));
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.equal(j.gati_shakti.enabled, false);
  assert.ok(['estimate', 'live'].includes(j.step));
});
