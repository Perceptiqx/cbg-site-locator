/**
 * Browser loader for precomputed Open Buildings neighbourhood tiles (Model 9.0.2 setback).
 * One pin loads at most nine 0.25° tiles (pad 1).
 */
import { nearestOpenBuildings } from './open-buildings.js';
import { siteFetch } from './lib/request-queue.js';

const DEG = 0.25;
const MAX_BYTES_PER_PIN = 150_000;

let indexCache = null;
/** @type {Set<string> | null} */
let indexedTileIds = null;
const tileCache = new Map();

function dataUrl(path) {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${path.replace(/^\//, '')}`;
}

export async function loadBuildingsIndex() {
  if (indexCache) return indexCache;
  const url = dataUrl('data/grids/buildings/index.json');
  const res = await siteFetch(url, () => fetch(url));
  if (!res.ok) throw new Error(`Buildings index ${res.status}`);
  indexCache = await res.json();
  indexedTileIds = new Set((indexCache.tiles || []).map((t) => t.id));
  return indexCache;
}

async function readTile(id) {
  if (tileCache.has(id)) return tileCache.get(id);
  if (indexedTileIds && !indexedTileIds.has(id)) {
    tileCache.set(id, []);
    return [];
  }
  const url = dataUrl(`data/grids/buildings/${id}.json`);
  const res = await siteFetch(url, () => fetch(url));
  if (!res.ok) {
    tileCache.set(id, []);
    return [];
  }
  const tile = await res.json();
  const cells = tile.cells || [];
  tileCache.set(id, cells);
  return cells;
}

/**
 * @returns {Promise<{ buildings: object[], bytesLoaded: number, tileIds: string[] }>}
 */
export async function loadOpenBuildingsNear(pt, { padTiles = 1, maxKm = 2 } = {}) {
  const [lon, lat] = pt;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return { buildings: [], bytesLoaded: 0, tileIds: [] };
  try {
    await loadBuildingsIndex();
  } catch {
    return { buildings: [], bytesLoaded: 0, tileIds: [], error: 'Buildings index unavailable' };
  }
  const cx = Math.floor((lon + 180) / DEG);
  const cy = Math.floor((lat + 90) / DEG);
  const ids = [];
  for (let dx = -padTiles; dx <= padTiles; dx++) {
    for (let dy = -padTiles; dy <= padTiles; dy++) ids.push(`${cx + dx}_${cy + dy}`);
  }
  let bytesLoaded = 0;
  const cells = [];
  for (const id of ids) {
    const list = await readTile(id);
    bytesLoaded += JSON.stringify(list).length;
    if (bytesLoaded > MAX_BYTES_PER_PIN * 1.2) break;
    for (let i = 0; i < list.length; i++) cells.push(list[i]);
  }
  const buildings = nearestOpenBuildings(pt, cells, { maxKm, limit: 60 });
  return { buildings, bytesLoaded, tileIds: ids };
}

export function resetOpenBuildingsTileCache() {
  indexCache = null;
  indexedTileIds = null;
  tileCache.clear();
}