/**
 * Report Open Buildings density setback for golden, holdout and city pins.
 * Usage: node scripts/audit-setback-pins.mjs [--json-out path]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { loadAptgPolygon, pointInGeometry } from './lib/aptg-coverage.mjs';
import { habitationDistance, setbackGate } from '../src/habitation.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const PINS = JSON.parse(fs.readFileSync(path.join(WEB, 'tests/golden/pins.json'), 'utf8'));

const CITIES = [
  { id: 'Vijayawada_centre', lat: 16.5062, lon: 80.6480 },
  { id: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
  { id: 'Warangal_centre', lat: 17.9784, lon: 79.5941 },
  { id: 'Tirupati_centre', lat: 13.6288, lon: 79.4192 },
];

const HOLDOUTS = [
  { id: 'H01', lat: 15.912, lon: 79.620 },
  { id: 'H02', lat: 14.200, lon: 77.350 },
  { id: 'H03', lat: 18.950, lon: 78.100 },
  { id: 'H04', lat: 17.550, lon: 81.200 },
  { id: 'H05', lat: 16.100, lon: 77.900 },
  { id: 'H06', lat: 19.200, lon: 79.800 },
  { id: 'H07', lat: 13.100, lon: 78.600 },
  // H08/H10 replaced 2026-12-26: prior pins were outside mandal+2 km bitmap (false coverage complete).
  { id: 'H08', lat: 17.208, lon: 79.017 },
  { id: 'H09', lat: 15.400, lon: 80.100 },
  { id: 'H10', lat: 14.224, lon: 79.370 },
  { id: 'H11', lat: 17.90395, lon: 80.132822 },
];

const MANDALS = JSON.parse(fs.readFileSync(path.join(WEB, '../data/mandals_ap_tg.geojson'), 'utf8'));

function stateAt(lon, lat) {
  for (const f of MANDALS.features) {
    if (pointInGeometry(lon, lat, f.geometry)) return f.properties?.state || 'unknown';
  }
  return 'outside';
}

async function main() {
  const tiles = await import(pathToFileURL(path.join(HERE, '../src/open-buildings-tiles.js')).href);
  const { resetOpenBuildingsTileCache, loadOpenBuildingsNear, loadBuildingsIndex } = tiles;

  const origFetch = globalThis.fetch;
  const base = pathToFileURL(path.join(WEB, 'public/')) + '/';
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('/data/grids/buildings/')) {
      const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
      const file = path.join(WEB, 'public/data/grids/buildings', rel);
      if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(input);
  };

  await loadBuildingsIndex();
  const golden = (PINS.pins || PINS).map((p) => ({ id: p.id, lat: p.lat, lon: p.lon, group: 'golden' }));
  const all = [
    ...golden,
    ...CITIES.map((p) => ({ ...p, group: 'city' })),
    ...HOLDOUTS.map((p) => ({ ...p, group: 'holdout' })),
  ];

  const rows = [];
  for (const p of all) {
    resetOpenBuildingsTileCache();
    const r = await loadOpenBuildingsNear([p.lon, p.lat], { maxKm: 2 });
    const sb = r.setback || {};
    const live = { pt: [p.lon, p.lat], buildings: { setback: sb } };
    const H = habitationDistance(live.pt, live);
    const gate = setbackGate(H, undefined, null, live);
  const loaderStatus = sb.status ?? (r.pending ? 'pending' : 'pass');
    rows.push({
      id: p.id,
      group: p.group,
      state: stateAt(p.lon, p.lat),
      lat: p.lat,
      lon: p.lon,
      status: loaderStatus,
      gateStatus: gate.status,
      statusMatch: loaderStatus === gate.status,
      distanceKm: sb.km ?? null,
      distanceM: sb.km != null ? Math.round(sb.km * 1000) : null,
      nearestClusterKm: sb.clusterKm ?? null,
      nearestAnyKm: sb.anyKm ?? null,
      tilesLoaded: r.tileIds?.length ?? 0,
      kbLoaded: Math.round((r.bytesLoaded || 0) / 1024),
      pending: !!r.pending,
      coverageComplete: sb.coverageComplete,
      outsideRequiredWindow: sb.outsideRequiredWindow === true,
    });
  }
  globalThis.fetch = origFetch;

  const outPath = process.argv.includes('--json-out')
    ? process.argv[process.argv.indexOf('--json-out') + 1]
    : path.join(HERE, 'data/setback-pins-table.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ builtAt: new Date().toISOString(), rows }, null, 2));

  console.log('| id | group | state | loader | gate | dist m | cluster km | any km | tiles | KB |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows) {
    console.log(`| ${r.id} | ${r.group} | ${r.state} | ${r.status} | ${r.gateStatus} | ${r.distanceM ?? '—'} | ${r.nearestClusterKm?.toFixed(3) ?? '—'} | ${r.nearestAnyKm?.toFixed(3) ?? '—'} | ${r.tilesLoaded} | ${r.kbLoaded} |`);
  }
  const gateDiff = rows.filter((r) => !r.statusMatch);
  if (gateDiff.length) console.error('Loader vs gate differ:', gateDiff.map((r) => r.id));
  const cityMiss = rows.filter((r) => r.group === 'city' && (r.status !== 'fail' || (r.distanceM != null && r.distanceM >= 250)));
  const holdPending = rows.filter((r) => r.group === 'holdout' && r.status === 'pending');
  if (cityMiss.length) console.error('MISS city (want fail <250m):', cityMiss);
  if (holdPending.length) console.error('MISS holdout pending:', holdPending);
}

main().catch((e) => { console.error(e); process.exit(1); });