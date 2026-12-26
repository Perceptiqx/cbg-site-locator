#!/usr/bin/env node
/** Golden/city/holdout pins: wells within 25 km vs groundwaterEstimate n. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { groundwaterEstimate } from '../src/estimation.js';
import { normalizeGwWellsPack } from '../src/lib/gw-snapshot-normalize.js';
import { gwFromSnapshot } from '../src/lib/gw-wells-snapshot.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = normalizeGwWellsPack(JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json'), 'utf8')));

const EXTRA = [
  { id: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
  { id: 'perf-tz', lat: 17.4312, lon: 79.1123 },
];
const goldenIds = fs.readdirSync(path.join(WEB, 'test/golden/fixtures'))
  .filter((f) => f.endsWith('.json') && !f.includes('api-replay') && f !== 'index.json')
  .map((f) => f.replace(/\.json$/, ''));

const rows = [];
for (const id of [...new Set([...goldenIds, ...EXTRA.map((e) => e.id)])]) {
  let lat; let lon;
  try {
    const fix = loadFixture(id);
    if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) continue;
    lat = fix.lat; lon = fix.lon;
  } catch {
    const ex = EXTRA.find((e) => e.id === id);
    if (!ex) continue;
    ({ lat, lon } = ex);
  }
  const pt = [lon, lat];
  const snap = gwFromSnapshot(pt, SNAP);
  const G = groundwaterEstimate({ stations: snap.stations, category: { category: 'safe' } });
  rows.push({
    id, lat, lon, wells25: snap.stations.length, estimateN: G.n,
    explain: snap.stations.length > 0 && G.n === 0 ? 'filtered by age_days/qc/depth' : null,
  });
}
const bad = rows.filter((r) => r.wells25 > 0 && r.estimateN === 0);
console.log(JSON.stringify({ pins: rows.length, bad, rows: bad.length ? bad : rows.slice(0, 5) }, null, 2));
if (bad.length) process.exit(1);