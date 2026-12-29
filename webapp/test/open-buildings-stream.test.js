/**
 * Open Buildings S2 stream invariants (fresh dirs, byte proof, polygon-free ingest).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeByteMatch, ingestLinesToDir } from '../scripts/lib/open-buildings-stream.mjs';
import { pointInGeometry, tileId } from '../scripts/lib/aptg-coverage.mjs';

test('computeByteMatch: missing Content-Length is false', () => {
  assert.equal(computeByteMatch(100, null), false);
  assert.equal(computeByteMatch(100, undefined), false);
  assert.equal(computeByteMatch(100, 100), true);
  assert.equal(computeByteMatch(99, 100), false);
});

test('ingestLinesToDir: same lines twice into fresh dirs → identical counts', () => {
  const lines = [
    'latitude,longitude,area_in_meters,confidence',
    '18.0,83.0,50,0.9',
    '18.0001,83.0001,50,0.8',
  ];
  const required = new Set([tileId(83.0, 18.0)]);
  const d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-a-'));
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-b-'));
  const bbox = [82.5, 17.5, 83.5, 18.5];
  ingestLinesToDir(lines, required, d1, { bbox });
  ingestLinesToDir(lines, required, d2, { bbox });
  const f1 = fs.readFileSync(path.join(d1, `${[...required][0]}.counts.gz`));
  const f2 = fs.readFileSync(path.join(d2, `${[...required][0]}.counts.gz`));
  assert.deepEqual(f1, f2);
  fs.rmSync(d1, { recursive: true });
  fs.rmSync(d2, { recursive: true });
});

test('building outside mandal polygon but in required tile is counted', () => {
  const coverage = {
    geoms: [{
      type: 'Polygon',
      coordinates: [[[83.1, 18.1], [83.2, 18.1], [83.2, 18.2], [83.1, 18.2], [83.1, 18.1]]],
    }],
    bbox: [83.0, 18.0, 83.3, 18.3],
  };
  const lon = 83.05;
  const lat = 18.05;
  assert.equal(pointInGeometry(lon, lat, coverage.geoms[0]), false);
  const id = tileId(lon, lat);
  const lines = ['latitude,longitude,area_in_meters,confidence', `${lat},${lon},40,0.85`];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-c-'));
  ingestLinesToDir(lines, new Set([id]), dir, { bbox: coverage.bbox });
  assert.ok(fs.existsSync(path.join(dir, `${id}.counts.gz`)));
  fs.rmSync(dir, { recursive: true });
});