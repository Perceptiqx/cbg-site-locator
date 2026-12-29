#!/usr/bin/env node
/** All golden, city-centre and holdout pins — GW wells within 25 km vs used in groundwaterEstimate. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { groundwaterEstimate, groundwaterScoreRejectReason } from '../src/estimation.js';
import { normalizeGwWellsPack } from '../src/lib/gw-snapshot-normalize.js';
import { gwFromSnapshot } from '../src/lib/gw-wells-snapshot.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = normalizeGwWellsPack(JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json'), 'utf8')));

const CITIES = [
  { id: 'Vijayawada_centre', lat: 16.5062, lon: 80.6480 },
  { id: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
  { id: 'Warangal_centre', lat: 17.9784, lon: 79.5941 },
  { id: 'Tirupati_centre', lat: 13.6288, lon: 79.4192 },
  { id: 'perf-tz', lat: 17.4312, lon: 79.1123 },
];

const HOLDOUTS = [
  { id: 'H01', lat: 15.912, lon: 79.620 },
  { id: 'H02', lat: 14.200, lon: 77.350 },
  { id: 'H03', lat: 18.950, lon: 78.100 },
  { id: 'H04', lat: 17.550, lon: 81.200 },
  { id: 'H05', lat: 16.100, lon: 77.900 },
  { id: 'H06', lat: 19.200, lon: 79.800 },
  { id: 'H07', lat: 13.100, lon: 78.600 },
  { id: 'H08', lat: 17.208, lon: 79.017 },
  { id: 'H09', lat: 15.400, lon: 80.100 },
  { id: 'H10', lat: 14.224, lon: 79.370 },
  { id: 'H11', lat: 17.90395, lon: 80.132822 },
];

const goldenIds = fs.readdirSync(path.join(WEB, 'test/golden/fixtures'))
  .filter((f) => f.endsWith('.json') && !f.includes('api-replay') && f !== 'index.json')
  .map((f) => f.replace(/\.json$/, ''));

function addPin(rows, id, lat, lon, group) {
  const pt = [lon, lat];
  const snap = gwFromSnapshot(pt, SNAP);
  const G = groundwaterEstimate({ stations: snap.stations, category: { category: 'safe' } });
  const rejects = snap.stations.map((s) => groundwaterScoreRejectReason(s)).filter(Boolean);
  rows.push({
    group, id, lat, lon,
    wellsWithin25: snap.stations.length,
    wellsUsed: G.n,
    depthM: G.depth,
    gwScore: G.score,
    explain: snap.stations.length > 0 && G.n === 0
      ? (rejects[0] || 'filtered age/qc/depth/d')
      : null,
    rejectReasons: [...new Set(rejects)],
  });
}

const rows = [];
for (const id of goldenIds.sort()) {
  try {
    const fix = loadFixture(id);
    if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) continue;
    addPin(rows, id, fix.lat, fix.lon, 'golden');
  } catch { /* skip */ }
}
for (const c of CITIES) addPin(rows, c.id, c.lat, c.lon, 'city');
for (const h of HOLDOUTS) addPin(rows, h.id, h.lat, h.lon, 'holdout');

const bad = rows.filter((r) => r.wellsWithin25 > 0 && r.wellsUsed === 0);
console.log(JSON.stringify({ pinCount: rows.length, badCount: bad.length, rows }, null, 2));
if (bad.length) process.exit(1);