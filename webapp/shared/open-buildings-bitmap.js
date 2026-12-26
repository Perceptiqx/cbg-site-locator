/**
 * 50 m occupancy bitmap tiles (0.05°) for Google Open Buildings setback.
 * Distance = haversine to centre of nearest occupied cell (per layer).
 */
import { km as haversineKm } from '../src/lib/geo.js';

export const BITMAP_TILE_DEG = 0.05;
export const BITMAP_CELL_M = 50;

export function bitmapTileId(lon, lat, tileDeg = BITMAP_TILE_DEG) {
  const x = Math.floor((lon + 180) / tileDeg);
  const y = Math.floor((lat + 90) / tileDeg);
  return `${x}_${y}`;
}

export function bitmapTileBounds(id, tileDeg = BITMAP_TILE_DEG) {
  const [xs, ys] = id.split('_');
  const x = +xs; const y = +ys;
  const west = x * tileDeg - 180;
  const south = y * tileDeg - 90;
  return { west, south, east: west + tileDeg, north: south + tileDeg };
}

export function decodeBits(b64, nx, ny) {
  const buf = typeof Buffer !== 'undefined'
    ? Buffer.from(b64, 'base64')
    : Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const out = new Uint8Array(nx * ny);
  for (let i = 0; i < nx * ny; i++) {
    const byte = buf[i >> 3];
    out[i] = (byte >> (i & 7)) & 1;
  }
  return out;
}

export function cellCenter(bounds, nx, ny, idx) {
  const ix = idx % nx;
  const iy = Math.floor(idx / nx);
  const lon = bounds.west + ((ix + 0.5) / nx) * (bounds.east - bounds.west);
  const lat = bounds.south + ((iy + 0.5) / ny) * (bounds.north - bounds.south);
  return [lon, lat];
}

function resolveOcc(tile, layer) {
  const { nx, ny } = tile;
  if (layer === 'any' && tile.bitsAny) {
    const bits = tile._decodedAny || decodeBits(tile.bitsAny, nx, ny);
    tile._decodedAny = bits;
    return (i) => bits[i] === 1;
  }
  if (layer === 'cluster' && (tile.bitsCluster || tile.bits)) {
    const b64 = tile.bitsCluster || tile.bits;
    const bits = tile._decodedCluster || decodeBits(b64, nx, ny);
    tile._decodedCluster = bits;
    return (i) => bits[i] === 1;
  }
  return null;
}

/**
 * @param {[number,number]} pt [lon, lat]
 * @param {Array} tiles
 * @param {'any'|'cluster'} layer
 */
export function nearestOccupiedCellKm(pt, tiles, { layer = 'cluster', maxKm = 2.2 } = {}) {
  if (!pt || !tiles?.length) return { km: null, pending: true, basis: 'open_buildings' };
  let best = null;
  let anyPending = false;
  for (const tile of tiles) {
    if (tile.status === 'failed' || tile.status === 'missing') { anyPending = true; continue; }
    if (tile.status === 'empty') continue;
    const bounds = tile.bounds || bitmapTileBounds(tile.id);
    const { nx, ny } = tile;
    const occ = resolveOcc(tile, layer);
    if (!occ) continue;
    for (let i = 0; i < nx * ny; i++) {
      if (!occ(i)) continue;
      const c = cellCenter(bounds, nx, ny, i);
      const d = haversineKm(pt, c);
      if (d > maxKm) continue;
      if (best == null || d < best) best = d;
    }
  }
  if (best != null) return { km: +best.toFixed(3), pending: false, basis: 'open_buildings' };
  if (anyPending) return { km: null, pending: true, basis: 'open_buildings' };
  return { km: null, pending: false, basis: 'open_buildings' };
}

/**
 * T1.2 dual-layer setback from cluster and any distances.
 * @returns {{ status: string, km: number|null, pending: boolean, detail?: string }}
 */
export function openBuildingsSetbackFromLayers(clusterKm, anyKm, { pending = true, coverageComplete = false } = {}) {
  // T1.2 item 3: density cluster distance is decisive fail/review even if other tiles are still loading.
  if (clusterKm != null) {
    const m = clusterKm * 1000;
    if (m < 250) {
      return { status: 'fail', km: clusterKm, pending: false, detail: 'cluster' };
    }
    if (m < 350) {
      return { status: 'review', km: clusterKm, pending: false, detail: 'cluster' };
    }
  }
  if (pending) {
    return { status: 'pending', km: clusterKm ?? anyKm ?? null, pending: true };
  }
  if (anyKm != null && anyKm * 1000 < 350) {
    const metres = Math.round(anyKm * 1000);
    return {
      status: 'review', km: anyKm, pending: false, detail: 'any',
      text: `Building mapped at ${metres} m. Check whether it is lived in.`,
    };
  }
  if (!coverageComplete) {
    if (anyKm != null || clusterKm != null) {
      return { status: 'pending', km: clusterKm ?? anyKm ?? null, pending: true };
    }
    return { status: 'pending', km: null, pending: true };
  }
  return { status: 'pass', km: null, pending: false };
}

/**
 * Legacy single-layer banding (cluster distance only).
 * @deprecated prefer openBuildingsSetbackFromLayers
 */
export function openBuildingsSetbackStatus(km, { pending = true, coverageComplete = false } = {}) {
  const r = openBuildingsSetbackFromLayers(km, null, { pending, coverageComplete });
  return r.status;
}