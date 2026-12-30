/**
 * OSM building-only fail count on a bounded sample (golden fixtures + holdouts + seeded sample).
 * Does not hammer public OSM: fixtures use recorded JSON; sample uses /api/osm one-at-a-time with backoff.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { GET as osmGET } from '../api/osm.js';
import { habitationDistance, setbackGate, gateFromOsmBuildingsOnly } from '../src/habitation.js';
import { HABITATION_SETBACK } from '../src/config/model-config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const FIXTURES = path.join(HERE, '../test/golden/fixtures');
const SAMPLE_SEED = 1540;
const SAMPLE_N = 100;
const PAUSE_MS = 400;

function mulberry32(a) {
  return function rand() {
    let t = a += 0x6d2b79f5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSample(rows, n, seed) {
  const rng = mulberry32(seed);
  const copy = [...rows];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

const HOLDOUT_Q = [
  '15.912,79.620', '18.950,78.100', '17.550,81.200', '16.100,77.900',
  '19.200,79.800', '13.100,78.600',   '17.208,79.017', '15.400,80.100', '14.224,79.370', '17.90395,80.132822',
];

const CITY_Q = [
  [16.3067, 80.4365], [16.5062, 80.6480], [17.9784, 79.5941], [13.6288, 79.4192],
];

function osmOnlyFail(pt, liveOb, osm) {
  if (!gateFromOsmBuildingsOnly({ osm }, HABITATION_SETBACK)) return false;
  const liveFull = { ...liveOb, osm };
  const H = habitationDistance(pt, liveFull);
  const withOsm = setbackGate(H, HABITATION_SETBACK, null, liveFull).status;
  const withoutOsm = setbackGate(H, HABITATION_SETBACK, null, liveOb).status;
  return withOsm === 'fail' && withoutOsm !== 'fail';
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

function osmValid(osm) {
  return !!(osm && !osm.error && osm.parts?.places);
}

function anyOsmBuildingWithin300m(osm) {
  const rows = osm?.buildings || [];
  return rows.some((b) => Number.isFinite(b.d) && b.d < 0.3);
}

async function osmWithBackoff(lat, lon) {
  let delay = PAUSE_MS;
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await osmGET(new Request(`http://local/api/osm?lat=${lat}&lon=${lon}`));
    if (res.status === 429) {
      await sleep(delay);
      delay = Math.min(delay * 2, 30_000);
      continue;
    }
    if (!res.ok) return { error: `HTTP ${res.status}` };
    return res.json();
  }
  throw new Error(`OSM rate limited for ${lat},${lon}`);
}

async function main() {
  const tiles = await import(pathToFileURL(path.join(HERE, '../src/open-buildings-tiles.js')).href);
  const { resetOpenBuildingsTileCache, loadOpenBuildingsNear, loadBuildingsIndex } = tiles;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('/data/grids/buildings/')) {
      const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
      const file = path.join(HERE, '../public/data/grids/buildings', rel);
      if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(input);
  };
  await loadBuildingsIndex();
  const rows = JSON.parse(fs.readFileSync(TRUTH, 'utf8')).rows;
  const sampleRows = pickSample(rows, SAMPLE_N, SAMPLE_SEED);

  const points = [];
  for (const f of fs.readdirSync(FIXTURES).filter((x) => x.endsWith('.json') && x !== 'index.json')) {
    const fix = JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8'));
    points.push({
      id: `golden:${f.replace('.json', '')}`,
      lat: fix.lat,
      lon: fix.lon,
      osm: fix.live?.osm || null,
    });
  }
  for (const q of HOLDOUT_Q) {
    const [lat, lon] = q.split(',').map(Number);
    points.push({ id: `holdout:${q}`, lat, lon, osm: null });
  }
  for (const [lat, lon] of CITY_Q) {
    points.push({ id: `city:${lat},${lon}`, lat, lon, osm: null });
  }
  for (const row of sampleRows) {
    points.push({ id: `sample:${row.id || `${row.lat},${row.lon}`}`, lat: row.lat, lon: row.lon, osm: null });
  }

  let osmOnly = 0;
  let apiCalls = 0;
  let osmValidCount = 0;
  let osmBuildingWithin300m = 0;
  for (const p of points) {
    resetOpenBuildingsTileCache();
    const pt = [p.lon, p.lat];
    const b = await loadOpenBuildingsNear(pt, { maxKm: 2 });
    const liveOb = { buildings: { setback: b.setback } };
    let osm = p.osm;
    if (!osm) {
      osm = await osmWithBackoff(p.lat, p.lon);
      apiCalls++;
      await sleep(PAUSE_MS);
    }
    if (osmValid(osm)) osmValidCount++;
    if (anyOsmBuildingWithin300m(osm)) osmBuildingWithin300m++;
    if (osmValid(osm) && osmOnlyFail(pt, liveOb, osm)) osmOnly++;
  }
  globalThis.fetch = origFetch;
  const goldenN = fs.readdirSync(FIXTURES).filter((x) => x.endsWith('.json') && x !== 'index.json').length;
  const composition = `${goldenN} golden fixtures (recorded OSM) + ${HOLDOUT_Q.length} holdouts + ${CITY_Q.length} city centres + ${SAMPLE_N} seeded points (seed ${SAMPLE_SEED} from setback-sample-1540-truth)`;
  const out = {
    builtAt: new Date().toISOString(),
    pointsChecked: { value: points.length, source: composition },
    sampleSize: { value: SAMPLE_N, source: 'setback-sample-1540-truth.json mulberry32 shuffle' },
    sampleSeed: SAMPLE_SEED,
    goldenFixtures: { value: goldenN, source: 'webapp/test/golden/fixtures/*.json live.osm' },
    holdouts: { value: HOLDOUT_Q.length, source: 'H01–H09 coords in script (bounded holdout list)' },
    cities: { value: CITY_Q.length, source: 'Guntur/Vijayawada/Warangal/Tirupati centres' },
    osmApiCalls: { value: apiCalls, source: 'live GET /api/osm only for points without fixture OSM' },
    osmResponsesValid: { value: osmValidCount, source: 'osm.parts.places present, no osm.error' },
    pointsWithOsmBuildingUnder300m: { value: osmBuildingWithin300m, source: 'osm.buildings[].d < 0.3 km' },
    osmBuildingOnlyFail: {
      value: osmOnly,
      source: 'gateFromOsmBuildingsOnly fails but dual-layer setback without OSM does not (habitation.js)',
    },
  };
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });