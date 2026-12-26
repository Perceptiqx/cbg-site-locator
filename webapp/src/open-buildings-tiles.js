/**
 * Browser loader for statewide Open Buildings 50 m occupancy bitmap tiles.
 * Pin tile first, then neighbours within pad; budget 100 KB per pin.
 */
import {
  bitmapTileId, bitmapTileBounds, nearestOccupiedCellKm,
  openBuildingsSetbackFromLayers,
} from '../shared/open-buildings-bitmap.js';
import { siteFetch } from './lib/request-queue.js';
import { km as haversineKm } from './lib/geo.js';

const TILE_DEG = 0.05;
const MAX_BYTES_PER_PIN = 100_000;

let indexCache = null;
/** @type {Map<string, string>} id -> status */
let tileStatus = null;
/** Full mandal+2 km tile universe when index lists every required tile. */
let requiredTileSet = null;
const tileCache = new Map();

function syncRequiredSetFromIndex(index) {
  const tiles = index?.tiles || [];
  if (index?.requiredTileCount != null && tiles.length === index.requiredTileCount) {
    requiredTileSet = new Set(tiles.map((t) => t.id));
    return;
  }
  requiredTileSet = null;
}

function dataUrl(path) {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${path.replace(/^\//, '')}`;
}

/**
 * All neighbourhood tiles within coverage window are settled.
 * @param {Set<string>|null} [opts.requiredSet] mandals+2 km ids from finalized index; null → fail closed on unknown ids
 */
const OUTSIDE_BITMAP_TEXT = 'Outside Open Buildings coverage: Andhra Pradesh and Telangana mandals only.';

/** @returns {{ coverageComplete: boolean, settledInRequiredWindow: number, outsideRequiredWindow: boolean }} */
export function assessBuildingsCoverageDetail(ids, statusMap, tiles, { requiredSet = null } = {}) {
  let coverageComplete = true;
  let settledInRequiredWindow = 0;
  const byId = new Map(tiles.map((t) => [t.id, t]));
  for (const id of ids) {
    const indexed = statusMap?.has(id);
    const idxStatus = statusMap?.get(id);
    if (!indexed) {
      if (requiredSet != null && !requiredSet.has(id)) continue;
      coverageComplete = false;
      continue;
    }
    if (requiredSet == null || requiredSet.has(id)) settledInRequiredWindow++;
    if (idxStatus === 'failed') {
      coverageComplete = false;
      continue;
    }
    const t = byId.get(id);
    if (!t || t.status === 'failed' || t.status === 'missing' || t.parseError) {
      coverageComplete = false;
      continue;
    }
    if (idxStatus === 'present' && !t.bitsAny && !t.bitsCluster) coverageComplete = false;
  }
  const outsideRequiredWindow = requiredSet != null && settledInRequiredWindow === 0;
  if (outsideRequiredWindow) coverageComplete = false;
  return { coverageComplete, settledInRequiredWindow, outsideRequiredWindow };
}

export function assessBuildingsCoverage(ids, statusMap, tiles, opts = {}) {
  return assessBuildingsCoverageDetail(ids, statusMap, tiles, opts).coverageComplete;
}

export async function loadBuildingsIndex() {
  if (indexCache) return indexCache;
  const url = dataUrl('data/grids/buildings/index.json');
  const res = await siteFetch(url, () => fetch(url));
  if (!res.ok) throw new Error(`Buildings index ${res.status}`);
  indexCache = await res.json();
  tileStatus = new Map((indexCache.tiles || []).map((t) => [t.id, t.status ?? (t.file ? 'present' : 'empty')]));
  syncRequiredSetFromIndex(indexCache);
  return indexCache;
}

function kmToTileBounds(pt, bounds) {
  const [lon, lat] = pt;
  const clampLon = Math.min(bounds.east, Math.max(bounds.west, lon));
  const clampLat = Math.min(bounds.north, Math.max(bounds.south, lat));
  return haversineKm(pt, [clampLon, clampLat]);
}

/** Tile ids whose bounds come within maxKm of the pin (setback coverage window). */
export function tileIdsWithinKm(pt, maxKm, tileDeg = TILE_DEG) {
  const [lon, lat] = pt;
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(maxKm)) return [];
  const pad = Math.ceil(maxKm / (tileDeg * 111.32 * 0.92)) + 1;
  const cx = Math.floor((lon + 180) / tileDeg);
  const cy = Math.floor((lat + 90) / tileDeg);
  const ids = [];
  const pinId = `${cx}_${cy}`;
  ids.push(pinId);
  for (let dx = -pad; dx <= pad; dx++) {
    for (let dy = -pad; dy <= pad; dy++) {
      const id = `${cx + dx}_${cy + dy}`;
      const b = bitmapTileBounds(id, tileDeg);
      if (kmToTileBounds(pt, b) <= maxKm + 0.15) ids.push(id);
    }
  }
  ids.sort((a, b) => {
    if (a === pinId) return -1;
    if (b === pinId) return 1;
    const ba = bitmapTileBounds(a, tileDeg);
    const bb = bitmapTileBounds(b, tileDeg);
    const da = haversineKm(pt, [(ba.west + ba.east) / 2, (ba.south + ba.north) / 2]);
    const db = haversineKm(pt, [(bb.west + bb.east) / 2, (bb.south + bb.north) / 2]);
    return da - db;
  });
  return [...new Set(ids)];
}

async function readTile(id) {
  if (tileCache.has(id)) return tileCache.get(id);
  const status = tileStatus?.get(id) ?? 'missing';
  if (status === 'empty') {
    const empty = { id, status: 'empty', nx: 0, ny: 0 };
    tileCache.set(id, empty);
    return empty;
  }
  if (status === 'failed' || status === 'missing') {
    const fail = { id, status: 'failed', nx: 0, ny: 0 };
    tileCache.set(id, fail);
    return fail;
  }
  const url = dataUrl(`data/grids/buildings/${id}.json`);
  const res = await siteFetch(url, () => fetch(url));
  if (!res.ok) {
    const fail = { id, status: 'failed', nx: 0, ny: 0 };
    tileCache.set(id, fail);
    return fail;
  }
  let tile;
  try {
    tile = await res.json();
  } catch {
    const fail = { id, status: 'failed', nx: 0, ny: 0, parseError: true };
    tileCache.set(id, fail);
    return fail;
  }
  tile.id = id;
  tileCache.set(id, tile);
  return tile;
}

/**
 * @returns {Promise<{ buildings: object[], bytesLoaded: number, tileIds: string[], setback?: object, pending?: boolean }>}
 */
export async function loadOpenBuildingsNear(pt, { padTiles = 1, maxKm = 2 } = {}) {
  const [lon, lat] = pt;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return { buildings: [], bytesLoaded: 0, tileIds: [], pending: true };
  }
  try {
    await loadBuildingsIndex();
  } catch {
    return { buildings: [], bytesLoaded: 0, tileIds: [], error: 'Buildings index unavailable', pending: true };
  }
  const ids = tileIdsWithinKm(pt, maxKm);
  void padTiles;
  let bytesLoaded = 0;
  const tiles = [];
  for (const id of ids) {
    let t;
    try {
      t = await readTile(id);
    } catch {
      t = { id, status: 'failed', nx: 0, ny: 0, parseError: true };
    }
    tiles.push(t);
    if (t.bitsAny) bytesLoaded += t.bitsAny.length;
    if (t.bitsCluster) bytesLoaded += t.bitsCluster.length;
    if (!t.bitsAny && !t.bitsCluster && t.status) bytesLoaded += 48;
    if (bytesLoaded > MAX_BYTES_PER_PIN) break;
  }
  const cov = assessBuildingsCoverageDetail(ids, tileStatus, tiles, { requiredSet: requiredTileSet });
  const coverageComplete = cov.coverageComplete;
  const cluster = nearestOccupiedCellKm(pt, tiles, { layer: 'cluster', maxKm: maxKm + 0.2 });
  const any = nearestOccupiedCellKm(pt, tiles, { layer: 'any', maxKm: maxKm + 0.2 });
  let gatePending = cluster.pending || any.pending || !coverageComplete;
  let setback = openBuildingsSetbackFromLayers(cluster.km, any.km, { pending: gatePending, coverageComplete });
  if (cov.outsideRequiredWindow) {
    gatePending = true;
    setback = {
      status: 'pending',
      km: null,
      pending: true,
      outsideRequiredWindow: true,
      text: OUTSIDE_BITMAP_TEXT,
    };
  }
  const gate = setback.status;
  const displayKm = setback.km ?? cluster.km ?? any.km ?? null;
  const buildings = [];
  if (Number.isFinite(displayKm)) {
    buildings.push({
      d: displayKm,
      km: displayKm,
      basis: 'open_buildings',
      source: 'Google Open Buildings 50 m grid',
      step: 'snapshot',
      at: pt,
    });
  }
  return {
    buildings,
    bytesLoaded,
    tileIds: ids,
    setback: {
      km: displayKm,
      clusterKm: cluster.km,
      anyKm: any.km,
      status: gate,
      pending: setback.pending,
      coverageComplete,
      outsideRequiredWindow: cov.outsideRequiredWindow,
      text: setback.text,
    },
    pending: setback.pending,
  };
}

export function resetOpenBuildingsTileCache() {
  indexCache = null;
  tileStatus = null;
  requiredTileSet = null;
  tileCache.clear();
}

export { bitmapTileId };