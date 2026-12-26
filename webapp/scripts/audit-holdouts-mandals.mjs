/**
 * Check holdout pins against mandals_ap_tg.geojson; pick replacements from seeded 1540 truth.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointInGeometry } from './lib/aptg-coverage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MANDALS = path.resolve(HERE, '../../data/mandals_ap_tg.geojson');
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const FIXTURES = path.join(HERE, '../test/golden/fixtures');
const SEED = 42;
const MIN_KM = 40;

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
];

function haversineKm(lon1, lat1, lon2, lat2) {
  const R = 6371;
  const to = (d) => d * Math.PI / 180;
  const dLat = to(lat2 - lat1);
  const dLon = to(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(to(lat1)) * Math.cos(to(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function mulberry32(a) {
  return function rand() {
    let t = a += 0x6d2b79f5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inMandal(lon, lat, feats) {
  for (const f of feats) {
    if (f.properties?.state !== 'Andhra Pradesh' && f.properties?.state !== 'Telangana') continue;
    if (pointInGeometry(lon, lat, f.geometry)) return true;
  }
  return false;
}

function goldenPins() {
  const out = [];
  for (const f of fs.readdirSync(FIXTURES)) {
    if (f === 'index.json' || !f.endsWith('.json')) continue;
    const j = JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8'));
    if (Number.isFinite(j.lat) && Number.isFinite(j.lon)) out.push([j.lon, j.lat]);
  }
  return out;
}

function pickCandidates(feats, golden, used, startIdx) {
  const rows = JSON.parse(fs.readFileSync(TRUTH, 'utf8')).rows;
  const rng = mulberry32(SEED);
  const stream = [];
  for (let i = 0; i < rows.length * 3 && stream.length < rows.length; i++) {
    const j = Math.floor(rng() * rows.length);
    stream.push(rows[j]);
  }
  const picks = [];
  for (let i = startIdx; i < stream.length && picks.length < 20; i++) {
    const row = stream[i];
    if (used.has(`${row.lat},${row.lon}`)) continue;
    if (!inMandal(row.lon, row.lat, feats)) continue;
    const okDist = golden.every(([gLon, gLat]) => haversineKm(row.lon, row.lat, gLon, gLat) >= MIN_KM);
    if (!okDist) continue;
    picks.push({ idx: i, lat: row.lat, lon: row.lon });
  }
  return picks;
}

const mand = JSON.parse(fs.readFileSync(MANDALS, 'utf8'));
const feats = mand.features;
const golden = goldenPins();
function mandalName(lon, lat, feats) {
  for (const f of feats) {
    if (f.properties?.state !== 'Andhra Pradesh' && f.properties?.state !== 'Telangana') continue;
    if (pointInGeometry(lon, lat, f.geometry)) {
      return f.properties?.mandal || f.properties?.name || null;
    }
  }
  return null;
}

function nearestGoldenKm(lon, lat, golden) {
  let best = Infinity;
  let label = null;
  for (const [gLon, gLat] of golden) {
    const d = haversineKm(lon, lat, gLon, gLat);
    if (d < best) {
      best = d;
      label = `${gLat},${gLon}`;
    }
  }
  return { km: best, nearestGoldenPin: label };
}

const report = { checkedAt: new Date().toISOString(), seed: SEED, minKmFromGoldenPins: MIN_KM, holdouts: [], replacements: [], holdoutH11: null };
let streamIdx = 0;
const usedCoords = new Set(HOLDOUTS.map((x) => `${x.lat},${x.lon}`));
for (const h of HOLDOUTS) {
  const inside = inMandal(h.lon, h.lat, feats);
  const dist = nearestGoldenKm(h.lon, h.lat, golden);
  report.holdouts.push({
    ...h,
    insideMandal: inside,
    mandal: mandalName(h.lon, h.lat, feats),
    nearestGoldenKm: Math.round(dist.km * 10) / 10,
  });
  if (!inside && h.id !== 'H02') {
    const cands = pickCandidates(feats, golden, usedCoords, streamIdx);
    const pick = cands[0];
    if (pick) {
      streamIdx = pick.idx + 1;
      report.replacements.push({ id: h.id, old: { lat: h.lat, lon: h.lon }, new: { lat: pick.lat, lon: pick.lon } });
    }
  }
}
// H02 is outside-coverage only; add H11 as the tenth inside holdout (seed 42 stream continues).
{
  const cands = pickCandidates(feats, golden, usedCoords, streamIdx);
  const pick = cands[0];
  if (pick) {
    const dist = nearestGoldenKm(pick.lon, pick.lat, golden);
    report.holdoutH11 = {
      id: 'H11',
      lat: pick.lat,
      lon: pick.lon,
      insideMandal: true,
      mandal: mandalName(pick.lon, pick.lat, feats),
      nearestGoldenKm: Math.round(dist.km * 10) / 10,
      streamIndex: pick.idx,
    };
  }
}
const outPath = path.join(HERE, 'data/holdout-pin-replacement-2026-12-27.json');
fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));