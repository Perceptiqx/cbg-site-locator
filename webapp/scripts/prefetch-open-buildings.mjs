/**
 * Stream-filter Google Open Buildings v3 points for golden-town neighbourhoods.
 * Writes compact tiles under public/data/grids/buildings/ (conf ≥ 0.75, within 12 km of a town).
 *
 * Usage: node scripts/prefetch-open-buildings.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import readline from 'node:readline';
import { buildingsTileId } from '../src/open-buildings.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const OUT = path.join(WEB, 'public/data/grids/buildings');
const PINS = JSON.parse(fs.readFileSync(path.join(WEB, 'tests/golden/pins.json'), 'utf8'));
const MIN_CONF = 0.75;
const RADIUS_KM = 12;
const PREFIX = 'https://storage.googleapis.com/open-buildings-data/v3/points_s2_level_4_gzip/';
// S2 L4 tokens known to intersect AP+TG (from buildings.mjs + live probe).
const TILES = ['3bb', '3bd', '3a5', '3a3', '3a1'];

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (lat2 - lat1) * toR, dLon = (lon2 - lon1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Town centres for the golden set (exclude deliberate lake / use current pin as town for Kolleru skip).
const CITY_CENTRES = [
  { id: 'Vijayawada', lat: 16.5062, lon: 80.6480 },
  { id: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
  { id: 'Warangal', lat: 17.9784, lon: 79.5941 },
  { id: 'Tirupati', lat: 13.6288, lon: 79.4192 },
];
const towns = [
  ...CITY_CENTRES,
  ...(PINS.pins || PINS).filter(p => p.id !== 'Kolleru' && p.id !== 'Guntur_centre')
    .map(p => ({ id: p.id, lat: p.townLat ?? p.lat, lon: p.townLon ?? p.lon })),
];

async function streamTile(token, byTile) {
  const url = `${PREFIX}${token}_buildings.csv.gz`;
  console.error(`Streaming ${token}…`);
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`  skip ${token}: HTTP ${res.status}`);
    return 0;
  }
  const nodeStream = Readable.fromWeb(res.body).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: nodeStream, crlfDelay: Infinity });
  let kept = 0, n = 0;
  let iLat = 0, iLon = 1, iArea = 2, iConf = 3;
  for await (const line of rl) {
    if (!n) {
      const h = line.split(',').map(s => s.trim().toLowerCase());
      iLat = h.indexOf('latitude'); iLon = h.indexOf('longitude');
      iArea = h.indexOf('area_in_meters'); iConf = h.indexOf('confidence');
      n++;
      continue;
    }
    n++;
    const cols = line.split(',');
    const lat = +cols[iLat], lon = +cols[iLon], conf = +cols[iConf], area = +cols[iArea];
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(conf) || conf < MIN_CONF) continue;
    if (lat < 12.5 || lat > 20.5 || lon < 76.5 || lon > 85) continue;
    let near = false;
    for (const t of towns) {
      if (haversineKm(lat, lon, t.lat, t.lon) <= RADIUS_KM) { near = true; break; }
    }
    if (!near) continue;
    const id = buildingsTileId(lon, lat);
    if (!byTile.has(id)) byTile.set(id, []);
    byTile.get(id).push({ lat, lon, areaM2: Number.isFinite(area) ? +area.toFixed(1) : 0, confidence: +conf.toFixed(4) });
    kept++;
  }
  console.error(`  ${token}: scanned ~${n} rows, kept ${kept}`);
  return kept;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const byTile = new Map();
  let total = 0;
  for (const token of TILES) {
    try { total += await streamTile(token, byTile); }
    catch (e) { console.error(`  ${token} failed: ${e.message}`); }
  }
  const index = { source: 'Google Open Buildings v3 points', minConfidence: MIN_CONF, radiusKm: RADIUS_KM, fetchedAt: new Date().toISOString(), tiles: [], buildings: total };
  for (const [id, cells] of [...byTile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const file = `${id}.json`;
    fs.writeFileSync(path.join(OUT, file), JSON.stringify({ tileId: id, source: 'Google Open Buildings v3', minConfidence: MIN_CONF, cells }));
    index.tiles.push({ id, file, count: cells.length });
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
  console.error(`Wrote ${byTile.size} tiles, ${total} buildings → ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
