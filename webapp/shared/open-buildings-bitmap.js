/**
 * 50 m occupancy bitmap tiles (0.05°) for Google Open Buildings setback.
 * Distance = haversine to centre of nearest occupied cell.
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
  const bits = (nx * ny + 7) >> 3;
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

/**
 * @param {[number,number]} pt [lon, lat]
 * @param {Array<{ bits?: string, nx: number, ny: number, bounds?: object, status?: string }>} tiles
 * @param {object} opts
 * @returns {{ km: number|null, pending: boolean, basis: string }}
 */
export function nearestOccupiedCellKm(pt, tiles, { minOccupied = 1, counts, maxKm = 2.2 } = {}) {
  if (!pt || !tiles?.length) return { km: null, pending: true, basis: 'open_buildings' };
  let best = null;
  let anyPending = false;
  for (const tile of tiles) {
    if (tile.status === 'failed' || tile.status === 'missing') { anyPending = true; continue; }
    if (tile.status === 'empty') continue;
    const bounds = tile.bounds || bitmapTileBounds(tile.id);
    const { nx, ny } = tile;
    let occ = null;
    if (counts?.[tile.id]) {
      const arr = counts[tile.id];
      occ = (i) => (arr[i] || 0) >= minOccupied;
    } else if (tile.bits) {
      const bits = tile._decoded || decodeBits(tile.bits, nx, ny);
      tile._decoded = bits;
      occ = (i) => bits[i] === 1;
    } else continue;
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
 * T1.1 setback bands (metres).
 * @param {number|null} km nearest habitation cluster distance
 * @param {{ pending?: boolean, coverageComplete?: boolean }} opts
 * pending defaults true when absent; null km passes only when coverageComplete.
 */
export function openBuildingsSetbackStatus(km, { pending = true, coverageComplete = false } = {}) {
  if (pending) return 'pending';
  if (km == null) return coverageComplete ? 'pass' : 'pending';
  const m = km * 1000;
  if (m < 250) return 'fail';
  if (m < 350) return 'review';
  return 'pass';
}