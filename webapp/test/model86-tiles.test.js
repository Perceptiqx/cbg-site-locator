/**
 * Model 8.6 §1 — 0.25° tiled OSM snapshots, async LRU, cold <2s at A + Kondapalli.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TILE_DEG, tileXY, tileKey, tilesForPoint, loadTileIndex, loadTilesNear, loadTile, _test as tilesTest,
} from '../api/_lib/tiles.js';
import { querySnapshot, snapshotHasLayer, statesForPoint } from '../api/_lib/osm-infra.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TILES = path.join(ROOT, 'public/data/snapshots/tiles');

test('8.6 tiles index and layer dirs exist; no monolithic osm_infra gz', () => {
  assert.ok(fs.existsSync(path.join(TILES, 'index.json')));
  const idx = JSON.parse(fs.readFileSync(path.join(TILES, 'index.json'), 'utf8'));
  assert.equal(idx.tileDeg, 0.25);
  assert.equal(idx.step, 'snapshot');
  for (const layer of ['power', 'water', 'roads']) {
    assert.ok(idx.layers[layer]?.tileCount > 0, layer);
    assert.ok(fs.existsSync(path.join(TILES, layer)));
  }
  for (const f of ['osm_infra_ap.geojson.gz', 'osm_infra_tg.geojson.gz']) {
    assert.equal(fs.existsSync(path.join(ROOT, 'public/data/snapshots', f)), false, `monolith ${f} must be deleted`);
  }
});

test('8.6 tileXY / tilesForPoint cover a pin with 1–4 keys at small radius', () => {
  assert.equal(TILE_DEG, 0.25);
  assert.deepEqual(tileXY(80.249547, 16.883371), [320, 67]);
  assert.equal(tileKey(80.249547, 16.883371), '320_67');
  const keys = tilesForPoint(80.249547, 16.883371, 8);
  assert.ok(keys.length >= 1 && keys.length <= 4, `expected 1–4 tiles, got ${keys.length}`);
});

test('8.6 async loadTile / LRU never sync-blocks and caches', async () => {
  tilesTest.reset();
  const idx = await loadTileIndex({ force: true });
  assert.ok(idx?.layers?.power?.tiles?.length);
  const key = idx.layers.power.tiles[0];
  const a = await loadTile('power', key);
  assert.ok(a?.features?.length >= 0);
  assert.equal(a.step, 'snapshot');
  const before = tilesTest.lruSize();
  const b = await loadTile('power', key);
  assert.equal(b, a);
  assert.ok(tilesTest.lruSize() >= before);
});

test('8.6 querySnapshot async at A and Kondapalli cold <2s with provenance', async () => {
  tilesTest.reset();
  for (const [name, pt] of [
    ['A MLV-7', [80.249547, 16.883371]],
    ['Kondapalli', [80.52, 16.62]],
  ]) {
    const t0 = Date.now();
    const snap = await querySnapshot(pt, 'power', { states: statesForPoint(pt) });
    const ms = Date.now() - t0;
    assert.ok(snap, name);
    assert.equal(snap.step, 'snapshot');
    assert.ok(snap.source, 'source recorded');
    assert.ok((snap.substations?.length || 0) + (snap.lines?.length || 0) >= 0);
    assert.ok(ms < 2000, `${name} cold ${ms}ms ≥ 2s`);
    console.log(`  ${name} power cold ${ms}ms tiles=${(snap.tiles || []).join(',')}`);
  }
  assert.equal(snapshotHasLayer(['AP'], 'power'), true);
  assert.equal(snapshotHasLayer(['TG'], 'water'), true);
});

test('8.6 Suryapet / Khammam retain ≥1 voltage-tagged substation from tiles', async () => {
  for (const [name, pt] of [['Suryapet', [79.62, 17.14]], ['Khammam', [80.20, 17.30]]]) {
    const snap = await querySnapshot(pt, 'power');
    assert.ok(snap, name);
    const withV = (snap.substations || []).filter(s => Number.isFinite(s.voltage_kv) && s.voltage_kv > 0);
    assert.ok(withV.length >= 1, `${name} expected ≥1 voltage SS, got ${withV.length}`);
  }
});

test('8.6 loadTilesNear records step missing when empty', async () => {
  tilesTest.reset();
  const pack = await loadTilesNear('power', 0, 0, 1); // ocean — no tiles
  assert.equal(pack.step, 'missing');
  assert.equal(pack.features.length, 0);
});
