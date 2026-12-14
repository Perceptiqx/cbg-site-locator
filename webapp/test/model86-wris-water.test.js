/**
 * Model 8.6 §4 — WRIS/OSM water tiles: flood tanks, canal command, FOM context.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyWater, waterContextAt } from '../api/_lib/wris-water.js';
import { _test as tilesTest } from '../api/_lib/tiles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('8.6 wris_water meta and water tiles exist', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'public/data/snapshots/wris_water.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/data/snapshots/tiles/water')));
});

test('8.6 classifyWater separates tanks, canals, FOM context', () => {
  const pt = [80.25, 16.88];
  const features = [
    { geometry: { type: 'Point', coordinates: [80.26, 16.88] }, properties: { kind: 'canal', waterway: 'canal', name: 'Main canal' } },
    { geometry: { type: 'Point', coordinates: [80.27, 16.89] }, properties: { water: 'reservoir', impounded: true, name: 'Tank' } },
    { geometry: { type: 'Point', coordinates: [80.28, 16.90] }, properties: { waterway: 'river', name: 'River' } },
  ];
  const c = classifyWater(pt, features);
  assert.ok(c.canals.length >= 1);
  assert.ok(c.floodTanks.length >= 1);
  assert.equal(c.canalCommand.inCommand, true);
  assert.equal(c.canalCommand.step, 'snapshot');
  assert.equal(c.fomContext.irrigationLikely, true);
  assert.equal(c.fomContext.step, 'snapshot');
});

test('8.6 waterContextAt at A returns snapshot step with provenance', async () => {
  tilesTest.reset();
  const ctx = await waterContextAt([80.249547, 16.883371], { radiusKm: 12 });
  assert.ok(ctx.featureCount > 0);
  assert.equal(ctx.step, 'snapshot');
  assert.ok(ctx.source);
  assert.ok(['OSM', 'India-WRIS'].includes(ctx.preferred));
  assert.ok(ctx.canalCommand);
  assert.ok(ctx.fomContext);
});

test('8.6 missing water widens (step missing) without inventing canals', () => {
  const c = classifyWater([0, 0], []);
  assert.equal(c.step, 'missing');
  assert.equal(c.canalCommand.inCommand, false);
  assert.equal(c.canalCommand.step, 'missing');
  assert.equal(c.fomContext.step, 'missing');
});
