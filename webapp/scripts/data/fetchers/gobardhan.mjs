// Dataset 1: GOBARdhan public locator -> plants, IP/SVs, all-India GAs.
import fs from 'node:fs';
import path from 'node:path';
import { LOCATOR_URL, validateLocator, locatorLayers } from '../../../shared/refresh-data.js';
import { REPO_ROOT, PUBLIC_DATA_DIR, SNAPSHOTS_DIR } from '../lib/config.mjs';
import { fetchWithRetry, readJsonIfExists } from '../lib/io.mjs';

const LOCAL_RAW_PATH = path.join(REPO_ROOT, 'data', 'gobardhan', 'gobardhan_locator_raw.json');

export function parseGobardhan(raw, { fetchedAt = new Date().toISOString() } = {}) {
  const validated = validateLocator(raw);
  const layers = locatorLayers(validated);
  const rawPlants = new Map(validated.plants.map(p => [p.plantId, p]));
  const rawClusters = new Map(validated.clusters.map(c => [c.code, c]));

  const plants = layers.plants.features.map(f => {
    const p = f.properties || {};
    const rawP = rawPlants.get(p.id) || {};
    return {
      id: p.id,
      code: p.code || p.id,
      name: p.name,
      state: p.state || '',
      district: p.district || '',
      tehsil: p.tehsil || '',
      village: p.village || '',
      pincode: rawP.pincode || '',
      status: p.status || 'unknown',
      tpd: p.tpd ?? null,
      feedText: p.feedstock || rawP.feedstockCategory || '',
      gaCode: p.ga_code || '',
      gaName: p.ga || '',
      clusterStatus: p.cluster_status || '',
      nearestTapoffCode: p.nearest_tapoff_code || null,
      nearestTapoffKm: p.nearest_tapoff_km ?? null,
      coords: f.geometry.coordinates,
      precision: p.precision || 'GOBARdhan public locator',
    };
  });

  const injectionPoints = layers.ipsv.features.map(f => {
    const p = f.properties || {};
    const rawC = rawClusters.get(p.code || p.id) || {};
    return {
      id: p.id,
      code: p.code || p.id,
      name: p.name,
      state: p.state || '',
      district: p.district || '',
      published: true,
      tapoff: Boolean(p.tapoff),
      dcu: /dcu|decompression/i.test(`${p.pipeline || ''} ${p.network || ''} ${rawC.remarks || ''}`),
      status: p.status || '',
      network: p.network || '',
      pipeline: p.pipeline || '',
      operator: p.operator || '',
      memberPlants: p.member_plants ?? null,
      plants75km: p.plants_75km ?? 0,
      tpd75km: p.tpd_75km ?? 0,
      operational75km: p.operational_75km ?? 0,
      coords: f.geometry.coordinates,
      precision: p.precision || 'GOBARdhan public locator',
    };
  });

  const ga = Object.fromEntries(
    Object.entries(layers.ga).map(([id, g]) => [id, {
      ...g,
      intakeTpd: g.intake_tpd ?? null,
      committedTpd: g.committed_tpd ?? null,
      residualTpd: g.residual_tpd ?? null,
    }])
  );

  return {
    fetchedAt,
    generatedAt: layers.generatedAt || fetchedAt,
    clusterRadiusKm: Number(validated.clusterRadiusKm) || 75,
    counts: { plants: plants.length, injectionPoints: injectionPoints.length, ga: Object.keys(ga).length },
    plants,
    injectionPoints,
    ga,
  };
}

export async function fetchGobardhan({ seedLocal = false, fetchImpl = fetch, rawJson = null, snapshotsDir = SNAPSHOTS_DIR } = {}) {
  const existing = readJsonIfExists(path.join(snapshotsDir, 'gobardhan.json'));
  const fetchedAt = new Date().toISOString();
  try {
    let raw = rawJson;
    let status = 'ok';
    let notes = '';
    if (!raw && seedLocal) {
      if (fs.existsSync(LOCAL_RAW_PATH)) {
        raw = JSON.parse(fs.readFileSync(LOCAL_RAW_PATH, 'utf8'));
        status = 'partial';
        notes = 'Seeded from local data/gobardhan/gobardhan_locator_raw.json';
      } else {
        throw new Error('Local GOBARdhan raw fixture missing');
      }
    }
    if (!raw) {
      const r = await fetchWithRetry(LOCATOR_URL, {}, { timeoutMs: 25000, retries: 1, fetchImpl });
      raw = await r.json();
    }
    const snapshot = parseGobardhan(raw, { fetchedAt });
    const records = snapshot.plants.length + snapshot.injectionPoints.length + Object.keys(snapshot.ga).length;
    return { snapshot, records, status, notes, sourceUrl: LOCATOR_URL, fetchedAt };
  } catch (e) {
    if (existing) {
      const records = (existing.plants?.length || 0) + (existing.injectionPoints?.length || 0) + Object.keys(existing.ga || {}).length;
      return { snapshot: existing, records, status: 'stale', notes: `Retained previous snapshot: ${e.message}`, sourceUrl: LOCATOR_URL, fetchedAt: existing.fetchedAt || fetchedAt, retainExisting: true };
    }
    const empty = { fetchedAt, generatedAt: null, clusterRadiusKm: 75, counts: { plants: 0, injectionPoints: 0, ga: 0 }, plants: [], injectionPoints: [], ga: {} };
    return { snapshot: empty, records: 0, status: 'stale', notes: `Unavailable (${PUBLIC_DATA_DIR}): ${e.message}`, sourceUrl: LOCATOR_URL, fetchedAt };
  }
}
