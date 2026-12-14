/** Load precomputed Open Buildings neighbourhood tiles for a lon/lat. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildingsTileId, nearestOpenBuildings } from '../../src/open-buildings.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GRID = path.resolve(HERE, '../../public/data/grids/buildings');
const tileCache = new Map();

function readTile(id) {
  if (tileCache.has(id)) return tileCache.get(id);
  const p = path.join(GRID, `${id}.json`);
  if (!fs.existsSync(p)) { tileCache.set(id, []); return []; }
  const tile = JSON.parse(fs.readFileSync(p, 'utf8'));
  const cells = tile.cells || [];
  tileCache.set(id, cells);
  return cells;
}

export function loadOpenBuildingsNear(lon, lat, { maxKm = 2, padTiles = 1 } = {}) {
  if (!fs.existsSync(path.join(GRID, 'index.json'))) return [];
  const cells = [];
  const cx = Math.floor((lon + 180) / 0.25);
  const cy = Math.floor((lat + 90) / 0.25);
  for (let dx = -padTiles; dx <= padTiles; dx++) {
    for (let dy = -padTiles; dy <= padTiles; dy++) {
      const list = readTile(`${cx + dx}_${cy + dy}`);
      for (let i = 0; i < list.length; i++) cells.push(list[i]);
    }
  }
  return nearestOpenBuildings([lon, lat], cells, { maxKm, limit: 60 });
}

export { buildingsTileId, GRID as OPEN_BUILDINGS_GRID_DIR };
