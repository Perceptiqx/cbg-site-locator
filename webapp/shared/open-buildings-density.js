/**
 * Open Buildings habitation density: 50 m cells, 250 m window, ≥10 buildings (Model 8.6 scale).
 */
import { bitmapTileId, bitmapTileBounds } from './open-buildings-bitmap.js';

export const DENSITY_CELL_M = 50;
export const DENSITY_WINDOW_M = 250;
export const DENSITY_WINDOW_CELLS = DENSITY_WINDOW_M / DENSITY_CELL_M; // 5
export const DENSITY_MIN_BUILDINGS = 10;
export const DENSITY_WINDOW_RADIUS = (DENSITY_WINDOW_CELLS - 1) / 2; // 2 cells

export function gridShapeForBounds(bounds, cellM = DENSITY_CELL_M) {
  const midLat = (bounds.south + bounds.north) / 2;
  const mPerDegLon = 111.32 * 1000 * Math.cos(midLat * Math.PI / 180);
  const mPerDegLat = 111.32 * 1000;
  const nx = Math.max(1, Math.round(((bounds.east - bounds.west) * mPerDegLon) / cellM));
  const ny = Math.max(1, Math.round(((bounds.north - bounds.south) * mPerDegLat) / cellM));
  return { nx, ny };
}

/** Raw per-50 m-cell building counts for a tile id (Uint16Array or array-like). */
export function countAtLonLat(lon, lat, loadCounts) {
  const id = bitmapTileId(lon, lat);
  const bounds = bitmapTileBounds(id);
  const { nx, ny } = gridShapeForBounds(bounds);
  const counts = loadCounts(id);
  if (!counts || counts.length === 0) return 0;
  const ix = Math.min(nx - 1, Math.max(0, Math.floor(((lon - bounds.west) / (bounds.east - bounds.west)) * nx)));
  const iy = Math.min(ny - 1, Math.max(0, Math.floor(((lat - bounds.south) / (bounds.north - bounds.south)) * ny)));
  return counts[iy * nx + ix] || 0;
}

export function windowSumAtCell(tileId, ix, iy, loadCounts) {
  const bounds = bitmapTileBounds(tileId);
  const { nx, ny } = gridShapeForBounds(bounds);
  let sum = 0;
  const R = DENSITY_WINDOW_RADIUS;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const lon = bounds.west + ((ix + dx + 0.5) / nx) * (bounds.east - bounds.west);
      const lat = bounds.south + ((iy + dy + 0.5) / ny) * (bounds.north - bounds.south);
      sum += countAtLonLat(lon, lat, loadCounts);
    }
  }
  return sum;
}

/**
 * Build occupancy bits: cell set only if it has ≥1 building and 250 m window has ≥10.
 */
export function densityBitsFromCounts(tileId, loadCounts) {
  const bounds = bitmapTileBounds(tileId);
  const { nx, ny } = gridShapeForBounds(bounds);
  const counts = loadCounts(tileId);
  const bits = new Uint8Array(nx * ny);
  if (!counts) return { bounds, nx, ny, bits };
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const c = counts[iy * nx + ix] || 0;
      if (c < 1) continue;
      if (windowSumAtCell(tileId, ix, iy, loadCounts) >= DENSITY_MIN_BUILDINGS) bits[iy * nx + ix] = 1;
    }
  }
  return { bounds, nx, ny, bits };
}

export function packBitsArray(nx, ny, bits) {
  const n = nx * ny;
  const bytes = new Uint8Array((n + 7) >> 3);
  for (let i = 0; i < n; i++) {
    if (bits[i]) bytes[i >> 3] |= 1 << (i & 7);
  }
  return Buffer.from(bytes).toString('base64');
}