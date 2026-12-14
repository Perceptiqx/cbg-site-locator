import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { GLOBALS } from '../src/config/model-config.js';
import { APTG_BBOX, TILE_DEG, tileOrigin, tileId, tileBounds, tilesInBbox, inBbox, gridShapeForTile, cellCoord } from '../shared/grid-tile.js';
import { parseMeghaStations, parseBglHtml, parseTorrentHtml, parseMnglHtml, parseAgpData, inferStationType } from '../shared/cgd-adapters.js';
import { deriveGaStationAbsorption } from '../shared/ga-absorption.js';
import { validateManifestEntry, validateManifest, buildManifestEntry, upsertManifestDataset } from '../scripts/data/lib/manifest.mjs';
import { readGzipJson, writeGzipTileAtomic, withConcurrency } from '../scripts/data/lib/io.mjs';
import { parseGobardhan, fetchGobardhan } from '../scripts/data/fetchers/gobardhan.mjs';
import { parseCgdBundle, fetchCgdStations } from '../scripts/data/fetchers/cgd_stations.mjs';
import { parseSettlementsOverpass, tileSettlements } from '../scripts/data/fetchers/settlements.mjs';
import { parseOpenBuildingsRows, aggregateBuildings250m, tileBuildings, parseGhslWindow } from '../scripts/data/fetchers/buildings.mjs';
import { computeSeasonalNdvi, aggregateCropland250m, aggregateIrrigation1km, buildCroplandIrrigationTile } from '../scripts/data/fetchers/cropland_irrigation.mjs';
import { parseWaterwaysOverpass, parseWrisCanals, tileWaterways } from '../scripts/data/fetchers/waterways.mjs';
import { parsePowerAssetsOverpass, parseGovernmentPowerFeatures, tilePowerAssets } from '../scripts/data/fetchers/power_assets.mjs';
import { parseLivestockCsv, parseDataGovLivestock, fetchLivestock } from '../scripts/data/fetchers/livestock.mjs';
import { buildPolicySnapshot } from '../scripts/data/fetchers/policy.mjs';
import { runPipeline } from '../scripts/data/run.mjs';
import { loadManifest, loadSnapshot, loadGridTile, snapshotWithFallback, clearSnapshotCache } from '../src/live/snapshots.js';

const LOCATOR_RAW_PATH = new URL('../../data/gobardhan/gobardhan_locator_raw.json', import.meta.url);
const LIVESTOCK_CSV_PATH = new URL('../../data/feasibility/livestock_census_2019_aptg.csv', import.meta.url);

test('feedstock_library.json globals carry value, unit, source, status and asOf metadata', () => {
  const allowedStatus = new Set(['verified', 'estimated', 'verify', 'user-judgement', 'user-confirmed', 'confirmed_policy']);
  for (const [key, entry] of Object.entries(GLOBALS)) {
    assert.ok(entry && typeof entry === 'object', `${key} must be an object`);
    assert.ok('value' in entry, `${key} missing value`);
    assert.equal(typeof entry.unit, 'string', `${key} missing unit`);
    assert.ok(entry.unit.length > 0, `${key} empty unit`);
    assert.equal(typeof entry.source, 'string', `${key} missing source`);
    assert.ok(entry.source.length > 0, `${key} empty source`);
    assert.ok(allowedStatus.has(entry.status), `${key} invalid status ${entry.status}`);
    assert.match(String(entry.asOf || ''), /^\d{4}-\d{2}-\d{2}$/, `${key} missing ISO asOf`);
  }
  const policyEntries = Object.entries(GLOBALS.handbook_policy_2026.value);
  assert.ok(policyEntries.length >= 30);
  for (const [pkey, p] of policyEntries) {
    assert.ok(p.clause, `policy ${pkey} missing clause`);
    assert.ok(allowedStatus.has(p.status), `policy ${pkey} invalid status ${p.status}`);
  }
  assert.equal(GLOBALS.handbook_policy_2026.value.acpInrPerMmbtu.status, 'verified');
});

test('grid-tile math tiles AP+TG at 0.25° and resolves 250 m / 1 km indices cleanly', () => {
  assert.deepEqual(APTG_BBOX, [76.5, 12.5, 85.0, 20.0]);
  assert.equal(TILE_DEG, 0.25);
  assert.deepEqual(tileOrigin(80.40102, 16.912078), [80.25, 16.75]);
  const tid = tileId(80.40102, 16.912078);
  assert.equal(tid, 'N1675_E08025');
  assert.deepEqual(tileBounds(tid), [80.25, 16.75, 80.5, 17.0]);
  assert.equal(inBbox([80.243, 16.887]), true);
  assert.equal(inBbox([75.0, 16.887]), false);
  const grid = tilesInBbox();
  assert.equal(grid.length, 30 * 34); // 7.5° lat / 0.25 * 8.5° lon / 0.25
  const shape250 = gridShapeForTile(tid, 250);
  assert.ok(shape250.cols >= 100 && shape250.rows >= 100);
  const c = cellCoord(tid, 80.40102, 16.912078, 250);
  assert.ok(c.lon > 80.25 && c.lon < 80.5 && c.lat > 16.75 && c.lat < 17.0);
});

test('gobardhan parser extracts plants, IP/SVs and GAs and retains stale snapshot on failure', async () => {
  const raw = JSON.parse(await fs.readFile(LOCATOR_RAW_PATH, 'utf8'));
  const parsed = parseGobardhan(raw);
  assert.equal(parsed.plants.length, 1196);
  assert.equal(parsed.injectionPoints.length, 123);
  assert.equal(Object.keys(parsed.ga).length, 312);
  assert.equal(parsed.ga['9.68'].residualTpd, 10.75);

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cbg-gob-'));
  try {
    await fs.writeFile(path.join(tmp, 'gobardhan.json'), JSON.stringify({ plants: [{ id: 'old' }], injectionPoints: [], ga: { '9.68': { residualTpd: 5.38 } }, fetchedAt: '2026-11-01T00:00:00Z' }));
    const stale = await fetchGobardhan({
      snapshotsDir: tmp,
      fetchImpl: async () => { throw new Error('offline'); },
    });
    assert.equal(stale.status, 'stale');
    assert.equal(stale.retainExisting, true);
    assert.equal(stale.snapshot.plants[0].id, 'old');
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('cgd_stations adapters normalise Megha, BGL, Torrent, MNGL and AGP with per-operator fallback', async () => {
  assert.equal(inferStationType('CGS-cum-MS'), 'CGS');
  assert.equal(inferStationType('Daughter Booster Station'), 'DBS');
  assert.equal(inferStationType('Mother Station'), 'mother');
  assert.equal(inferStationType('Online CNG'), 'CNG');

  const meghaRows = [{ ro_name: 'Kodad CNG', ro_type: 1, status: 'OPERATIONAL', district_name: 'Suryapet', latitude: 16.99, longitude: 79.96, ga_name: 'cgd_nalgonda' }];
  const megha = parseMeghaStations(meghaRows, 0);
  assert.equal(megha.length, 1);
  assert.equal(megha[0].type, 'CNG');
  assert.equal(megha[0].stage, 'Operational');

  const bglHtml = '<table><tr><td>BGL VJA MS</td><td><a href="https://maps.google.com/?q=16.51,80.62">Mother Station Vijayawada</a></td><td>Operational</td></tr></table>';
  const bgl = parseBglHtml(bglHtml, { pid: 3 });
  assert.equal(bgl.length, 1);
  assert.equal(bgl[0].type, 'mother');

  const torrentHtml = '<select id="galocation"><option data-lat="16.78" data-lng="80.84">Nuzvid DBS, Eluru Rd</option></select>';
  const torrent = parseTorrentHtml(torrentHtml);
  assert.equal(torrent.length, 1);
  assert.deepEqual(torrent[0].coords, [80.84, 16.78]);

  const mnglHtml = '<li><b>Nizamabad Mother Station</b> <a href="https://maps.google.com/?q=18.67,78.09">Map</a></li>';
  const mngl = parseMnglHtml(mnglHtml);
  assert.equal(mngl.length, 1);
  assert.deepEqual(mngl[0].coords, [78.09, 18.67]);
  assert.equal(mngl[0].type, 'mother');

  const agpRaw = [{ name: 'Kadapa LCNG', lat: 14.47, lng: 78.82, ga: 'Anantapur', type: 'LCNG', status: 'Operational' }];
  const agp = parseAgpData(agpRaw);
  assert.equal(agp.length, 1);
  assert.equal(agp[0].type, 'mother');

  const bundle = parseCgdBundle({
    meghaByLayer: { 0: meghaRows },
    bglHtmlByPid: { 3: bglHtml },
    torrentHtml,
    mnglHtml,
    agpRaw,
  });
  assert.equal(bundle.stations.length, 5);
  assert.equal(bundle.status, 'ok');

  const fallbackRes = await fetchCgdStations({
    fetchImpl: async url => {
      if (String(url).includes('MeghaGas')) {
        return Response.json({ features: [{ attributes: { ro_name: 'Live Megha', status: 'OPERATIONAL', latitude: 16.8, longitude: 80.3, ga_name: 'cgd_krishna' } }] });
      }
      throw new Error('directory blocked');
    },
  });
  assert.equal(fallbackRes.status, 'partial');
  assert.ok(fallbackRes.snapshot.stations.some(s => s.operator === 'Megha City Gas'));
  assert.ok(fallbackRes.snapshot.stations.some(s => s.operator !== 'Megha City Gas'));
});

test('ga_station_absorption applies H5/5.2.2 2x intake, divides by operational stations and clamps [300, 3000]', () => {
  const gob = {
    ga: [
      { gaId: '5.06', gaName: 'Krishna', state: 'AP', cgd: 'Megha', minIntakeTpd: 13.92, committedTpd: 0, residualTpd: 13.92 },
      { gaId: 'TINY', gaName: 'Tiny', state: 'AP', cgd: 'Test', minIntakeTpd: 0.5, committedTpd: 0, residualTpd: 0.5 },
      { gaId: 'HUGE', gaName: 'Huge', state: 'TG', cgd: 'Test', minIntakeTpd: 20, committedTpd: 5, residualTpd: 15 },
      { gaId: 'ZERO', gaName: 'Zero', state: 'AP', cgd: 'Test', minIntakeTpd: 6, committedTpd: 0, residualTpd: 6 },
    ],
  };
  const stations = [
    ...Array.from({ length: 31 }, (_, i) => ({ gaCode: '5.06', ga: 'Krishna', stage: 'operational', name: `K${i}` })),
    ...Array.from({ length: 10 }, (_, i) => ({ gaCode: 'TINY', ga: 'Tiny', stage: 'operational', name: `T${i}` })),
    { gaCode: 'HUGE', ga: 'Huge', stage: 'operational', name: 'H0' },
    { gaCode: 'ZERO', ga: 'Zero', stage: 'planned', name: 'Z0' }, // planned should not count as operational
  ];
  const out = deriveGaStationAbsorption(gob, { stations });
  assert.equal(out.byGa['5.06'].consumptionTpd, 27.84);
  assert.equal(out.byGa['5.06'].absorbPerStationKgDay, 449);
  assert.equal(out.byGa['5.06'].residualPerStationKgDay, 449);
  assert.equal(out.byGa.TINY.absorbPerStationKgDay, 300); // 50 kg/d clamped up to 300
  assert.equal(out.byGa.TINY.absorbClamped, true);
  assert.equal(out.byGa.HUGE.absorbPerStationKgDay, 3000); // 20,000 kg/d clamped down to 3000
  assert.equal(out.byGa.HUGE.residualPerStationKgDay, 3000);
  assert.equal(out.byGa.ZERO.absorbPerStationKgDay, 1000); // library fallback
  assert.equal(out.byGa.ZERO.residualPerStationKgDay, 1000);
});

test('settlements, buildings, cropland_irrigation, waterways, power_assets, livestock & policy parsers work on fixtures', async () => {
  // 4. Settlements
  const osmSettlements = parseSettlementsOverpass([
    { type: 'node', id: 10, lat: 16.9, lon: 80.35, tags: { place: 'village', name: 'Dendukuru', population: '4500' } },
    { type: 'way', id: 20, center: { lat: 16.89, lon: 80.24 }, tags: { landuse: 'residential', name: 'Penuganchiprolu' } },
    { type: 'node', id: 30, lat: 5.0, lon: 70.0, tags: { place: 'town', name: 'Outside' } },
  ]);
  assert.equal(osmSettlements.places.length, 1);
  assert.equal(osmSettlements.landuse.length, 1);
  const sTiles = tileSettlements(osmSettlements);
  assert.equal(sTiles.get('N1675_E08025').places.length, 1);
  assert.equal(sTiles.get('N1675_E08000').landuse.length, 1); // 80.24 E lands in adjacent 0.25 deg tile

  // 5. Buildings
  const bRows = parseOpenBuildingsRows([
    'latitude,longitude,area_in_meters,confidence',
    '16.90,80.35,84,0.82',
    '16.9001,80.3501,120,0.65', // filtered out (< 0.7)
    '16.9002,80.3502,150,0.91',
  ].join('\n'));
  assert.equal(bRows.length, 2);
  const bounds = tileBounds('N1675_E08025');
  const bAgg = aggregateBuildings250m(bRows, bounds);
  assert.equal(bAgg.cells.reduce((s, c) => s + c.count, 0), 2);
  const bTiles = tileBuildings(bRows);
  assert.ok(bTiles.get('N1675_E08025').cells.length >= 1);
  const ghsl = parseGhslWindow({ data: [0, 2500, 62500], W: 3, H: 1, w: 80.25, n: 17.0, res: 0.08, resY: 0.25 }, bounds);
  assert.equal(ghsl.cells.length, 2);
  assert.equal(ghsl.cells[1].footprintShare, 1);

  // 6. Cropland & irrigation (kharif + rabi > 0.45 => double-cropped irrigated proxy)
  assert.equal(computeSeasonalNdvi([{ month: 8, ndvi: 0.62 }, { month: 2, ndvi: 0.58 }]).doubleCropped, true);
  assert.equal(computeSeasonalNdvi([{ month: 9, ndvi: 0.55 }, { month: 1, ndvi: 0.30 }]).doubleCropped, false);
  const wcGrid = { data: [40, 40, 10, 40], W: 4, H: 1, w: 80.25, n: 17.0, res: 0.06, resY: 0.25 };
  const c0 = cellCoord(bounds, 80.28, 16.875, 250).idx;
  const c1 = cellCoord(bounds, 80.34, 16.875, 250).idx;
  const ndviSeriesByCell = {
    [c0]: [{ month: 8, ndvi: 0.62 }, { month: 2, ndvi: 0.58 }],
    [c1]: [{ month: 9, ndvi: 0.52 }, { month: 3, ndvi: 0.28 }],
  };
  const ciTile = buildCroplandIrrigationTile(wcGrid, ndviSeriesByCell, { id: 'N1675_E08025', bounds });
  assert.ok(ciTile.cells250m.some(c => c.doubleCropped === true));
  assert.ok(ciTile.cells1km.some(c => c.irrigatedProxy > 0));
  const irr = aggregateIrrigation1km(aggregateCropland250m(wcGrid, ndviSeriesByCell, bounds).cells250m, bounds);
  assert.ok(irr.cells1km.length >= 1);

  // 7. Waterways
  const wwOsm = parseWaterwaysOverpass([
    { type: 'way', id: 101, tags: { waterway: 'canal', name: 'Nagarjuna Sagar Left Canal' }, geometry: [{ lat: 16.9, lon: 80.3 }, { lat: 16.91, lon: 80.32 }] },
  ]);
  const wwWris = parseWrisCanals({
    features: [{ geometry: { type: 'LineString', coordinates: [[80.26, 16.88], [80.28, 16.89]] }, properties: { canal_name: 'NSP Branch', command_ha: 4200 } }],
  });
  const wwTiles = tileWaterways([...wwOsm, ...wwWris]);
  assert.equal(wwTiles.get('N1675_E08025').waterways.length, 2);

  // 8. Power assets
  const pOsm = parsePowerAssetsOverpass([
    { type: 'node', id: 501, lat: 16.91, lon: 80.36, tags: { power: 'substation', name: 'Madhira 33/11 kV', voltage: '33000;11000' } },
    { type: 'way', id: 502, tags: { power: 'minor_line' }, geometry: [{ lat: 16.9, lon: 80.3 }, { lat: 16.905, lon: 80.31 }] },
  ]);
  const pGov = parseGovernmentPowerFeatures([
    { geometry: { type: 'Point', coordinates: [80.27, 16.89] }, properties: { SUB_STATIO: 'Penuganchiprolu SS', KV_TYPE: 33, UPDATED_DATETIME: '2025-09-01' } },
  ], 'CPDCL_SUBSTATION', 'https://gisviewer.apiic.in/');
  assert.equal(pOsm[0].voltage_kv, 33);
  assert.equal(pOsm[1].voltage_kv, null);
  assert.equal(pGov[0].sourceDate, '2025-09-01');
  const pTiles = tilePowerAssets([...pOsm, ...pGov]);
  assert.equal(pTiles.get('N1675_E08025').substations.length, 2);
  assert.equal(pTiles.get('N1675_E08025').lines.length, 1);

  // 9. Livestock
  const csvText = await fs.readFile(LIVESTOCK_CSV_PATH, 'utf8');
  const csvParsed = parseLivestockCsv(csvText);
  const khm = csvParsed.byDistrict['telangana|khammam'];
  assert.equal(khm.cattle, 154981);
  assert.equal(khm.buffalo, 356151);
  const apiParsed = parseDataGovLivestock([
    { state_name: 'Andhra Pradesh', district_name: 'NTR', cattle: '98000', buffalo: '215000', updated_date: '2024-03-01' },
  ]);
  assert.equal(apiParsed.verifiedDistricts, 1);
  assert.equal(apiParsed.byDistrict['andhra pradesh|ntr'].buffalo, 215000);
  const lsRes = await fetchLivestock({ fetchImpl: async () => { throw new Error('no key'); } });
  assert.equal(lsRes.status, 'partial');
  assert.equal(lsRes.snapshot.counts.verifiedDistricts, 1);

  // 10. Policy
  const pol = buildPolicySnapshot();
  assert.equal(pol.constants.acpInrPerMmbtu.value, 2110);
  assert.equal(pol.constants.acpInrPerMmbtu.clause, 'H6/3.2.1');
});

test('manifest validator and concurrency-capped runner handle atomic gzip tiles and stale fallback', async () => {
  const errs = validateManifestEntry({
    dataset: 'policy',
    sourceUrl: 'https://gobardhan.gov.in/',
    licence: 'Government of India',
    fetchedAt: '2026-11-30T00:00:00Z',
    records: 33,
    checksum: 'abcdef0123456789',
    status: 'ok',
  });
  assert.deepEqual(errs, []);

  const invalid = validateManifest({ datasets: { bad: { dataset: 'bad', status: 'bogus' } } });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.length >= 2);

  // Verify withConcurrency strictly stays <= 2
  let inflight = 0, maxInflight = 0;
  await withConcurrency([1, 2, 3, 4, 5, 6].map(n => async () => {
    inflight++; maxInflight = Math.max(maxInflight, inflight);
    await new Promise(r => setTimeout(r, 8));
    inflight--;
    return n * 2;
  }), 8);
  assert.equal(maxInflight, 2);

  // End-to-end pipeline write in isolated temp directory
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cbg-pipe-'));
  try {
    const manifestPath = path.join(tmp, 'manifest.json');
    const snapshotsDir = path.join(tmp, 'snapshots');
    const gridsDir = path.join(tmp, 'grids');
    await fs.writeFile(manifestPath, JSON.stringify({ built: '2026-11-29T00:00:00Z', counts: { sites: 0 } }));

    const { summary } = await runPipeline({
      datasets: ['policy', 'ga_station_absorption'],
      seedLocal: true,
      manifestPath,
      snapshotsDir,
      gridsDir,
    });
    assert.equal(summary.length, 2);
    const savedManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    assert.equal(savedManifest.counts.sites, 0);
    assert.equal(validateManifest(savedManifest).ok, true);
    assert.equal(savedManifest.datasets.policy.status, 'ok');

    // Gzipped grid tile round-trip
    const tileFile = path.join(gridsDir, 'settlements', 'N1675_E08025.json.gz');
    const checksum = writeGzipTileAtomic(tileFile, { tile: 'N1675_E08025', places: [{ name: 'Dendukuru' }] });
    assert.equal(checksum.length, 64);
    const decoded = readGzipJson(tileFile);
    assert.equal(decoded.places[0].name, 'Dendukuru');
    const upserted = upsertManifestDataset(savedManifest, buildManifestEntry({
      dataset: 'settlements', sourceUrl: 'https://www.openstreetmap.org/', licence: 'ODbL', records: 1, checksum, status: 'ok', storage: 'grid', path: 'grids/settlements', tiles: 1,
    }));
    assert.equal(upserted.datasets.settlements.tiles, 1);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('missing snapshots and tiles fall back gracefully to estimated library defaults without crashing', async () => {
  const prevStorage = globalThis.localStorage;
  const mem = new Map();
  globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  clearSnapshotCache();
  try {
    const fetch404 = async () => new Response('Not found', { status: 404 });
    const m = await loadManifest({ fetchImpl: fetch404, force: true });
    assert.equal(m, null);
    const s = await loadSnapshot('gobardhan', { fetchImpl: fetch404, force: true });
    assert.equal(s, null);
    const fb = await snapshotWithFallback('ga_station_absorption', { absorbPerStationKgDay: 1000 }, { fetchImpl: fetch404, force: true });
    assert.equal(fb.status, 'estimated');
    assert.equal(fb.fallback, true);
    assert.equal(fb.data.absorbPerStationKgDay, 1000);
    const tile = await loadGridTile('buildings', 80.401, 16.912, { fetchImpl: fetch404, force: true });
    assert.equal(tile, null);
  } finally {
    clearSnapshotCache();
    globalThis.localStorage = prevStorage;
  }
});
