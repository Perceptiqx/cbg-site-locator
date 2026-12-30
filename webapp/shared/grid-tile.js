// Shared 0.25 degree tile math and grid cell indexing over AP+TG.
// Values match feedstock_library.json. Importing the full library here would
// pull it into the map boot chunk through the snapshot loader.
import { APTG_GRID_BBOX, APTG_TILE_DEG, GRID_CELL_M } from '../src/config/boot-constants.js';

export const APTG_BBOX = APTG_GRID_BBOX;
export const TILE_DEG = APTG_TILE_DEG;
export { GRID_CELL_M };

const snap = (v, step) => Math.floor((v + 1e-9) / step) * step;
const fmtDeg = (v, pos, neg, pad) => `${v >= 0 ? pos : neg}${String(Math.round(Math.abs(v) * 100)).padStart(pad, '0')}`;

export function tileOrigin(lon, lat, step = TILE_DEG) {
  return [+(snap(lon, step)).toFixed(4), +(snap(lat, step)).toFixed(4)];
}

export function tileId(lon, lat, step = TILE_DEG) {
  const [w, s] = tileOrigin(lon, lat, step);
  return `${fmtDeg(s, 'N', 'S', 4)}_${fmtDeg(w, 'E', 'W', 5)}`;
}

export function tileBounds(id, step = TILE_DEG) {
  const m = /^([NS])(\d{4})_([EW])(\d{5})$/.exec(String(id || ''));
  if (!m) return null;
  const s = (m[1] === 'S' ? -1 : 1) * Number(m[2]) / 100;
  const w = (m[3] === 'W' ? -1 : 1) * Number(m[4]) / 100;
  return [w, s, +(w + step).toFixed(4), +(s + step).toFixed(4)];
}

export function tilesInBbox(bbox = APTG_BBOX, step = TILE_DEG) {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const out = [];
  for (let lat = snap(minLat, step); lat < maxLat - 1e-9; lat = +(lat + step).toFixed(6)) {
    for (let lon = snap(minLon, step); lon < maxLon - 1e-9; lon = +(lon + step).toFixed(6)) {
      const id = tileId(lon + step * 0.5, lat + step * 0.5, step);
      out.push({ id, bounds: tileBounds(id, step) });
    }
  }
  return out;
}

export function inBbox([lon, lat], bbox = APTG_BBOX) {
  return Number.isFinite(lon) && Number.isFinite(lat) && lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];
}

export function gridShapeForTile(boundsOrId, cellM = GRID_CELL_M.fine) {
  const bounds = typeof boundsOrId === 'string' ? tileBounds(boundsOrId) : boundsOrId;
  const [w, s, e, n] = bounds;
  const midLat = (s + n) / 2;
  const dLat = cellM / 110574;
  const dLon = cellM / (111320 * Math.max(0.1, Math.cos(midLat * Math.PI / 180)));
  const cols = Math.max(1, Math.round((e - w) / dLon));
  const rows = Math.max(1, Math.round((n - s) / dLat));
  return { cols, rows, dLon: (e - w) / cols, dLat: (n - s) / rows, cellAreaM2: cellM * cellM };
}

export function cellCoord(boundsOrId, lon, lat, cellM = GRID_CELL_M.fine) {
  const bounds = typeof boundsOrId === 'string' ? tileBounds(boundsOrId) : boundsOrId;
  const [w, s, e, n] = bounds;
  if (lon < w || lon > e || lat < s || lat > n) return null;
  const shape = gridShapeForTile(bounds, cellM);
  const col = Math.min(shape.cols - 1, Math.max(0, Math.floor((lon - w) / shape.dLon)));
  const row = Math.min(shape.rows - 1, Math.max(0, Math.floor((n - lat) / shape.dLat)));
  const idx = row * shape.cols + col;
  const cLon = +(w + (col + 0.5) * shape.dLon).toFixed(6);
  const cLat = +(n - (row + 0.5) * shape.dLat).toFixed(6);
  return { idx, row, col, lon: cLon, lat: cLat, cellAreaM2: shape.cellAreaM2 };
}
