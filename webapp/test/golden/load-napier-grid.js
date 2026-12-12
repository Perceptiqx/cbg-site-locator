/**
 * Load Napier H3 cells from webapp/public/data/napier for golden/CI replay (no network).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { latLngToCell, gridDisk } from 'h3-js';
import { analyseNapierGrid, cellRoadKm } from '../../src/napier-grid.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAPIER_DIR = path.resolve(HERE, '../../public/data/napier');

let indexCache = null;
const tileCache = new Map();

function loadIndex() {
  if (indexCache) return indexCache;
  const p = path.join(NAPIER_DIR, 'index.json');
  if (!fs.existsSync(p)) throw new Error(`Missing Napier index ${p}`);
  indexCache = JSON.parse(fs.readFileSync(p, 'utf8'));
  return indexCache;
}

function loadTile(parent) {
  if (tileCache.has(parent)) return tileCache.get(parent);
  const p = path.join(NAPIER_DIR, `${parent}.json`);
  if (!fs.existsSync(p)) {
    tileCache.set(parent, null);
    return null;
  }
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  tileCache.set(parent, data);
  return data;
}

/** Parents near [lon,lat] within straight-line radiusKm. */
export function parentsNearPin(lon, lat, radiusKm = 35) {
  const index = loadIndex();
  const origin = latLngToCell(lat, lon, 5);
  const k = Math.max(1, Math.ceil(radiusKm / 8) + 1);
  let disk;
  try { disk = new Set(gridDisk(origin, k)); } catch { disk = new Set([origin]); }
  let parents = (index.parents || []).filter(p => disk.has(p.parent));
  if (!parents.length) {
    try {
      const big = new Set(gridDisk(origin, Math.ceil(radiusKm / 6) + 2));
      parents = (index.parents || []).filter(p => big.has(p.parent));
    } catch { /* ignore */ }
  }
  return parents.map(p => p.parent);
}

/** Sync load of cells within road-radius of the pin. */
export function loadNapierCellsNear(lon, lat, radiusKm = 30) {
  const parents = parentsNearPin(lon, lat, radiusKm / 1.3 + 5);
  const cells = [];
  const pt = [lon, lat];
  for (const parent of parents) {
    const tile = loadTile(parent);
    if (!tile?.cells) continue;
    for (const c of tile.cells) {
      if (cellRoadKm(pt, c) <= radiusKm + 1) cells.push(c);
    }
  }
  return { cells, parents };
}

/**
 * Attach napierGrid + napierCells onto a live bag for evaluateSite / estimateSite.
 * Returns the analyseNapierGrid result (or null if no cells).
 */
export function attachNapierGrid(live, analysis, raw = {}) {
  const pt = analysis?.pt || (Number.isFinite(live?.lon) ? [live.lon, live.lat] : null);
  if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return null;
  const { cells, parents } = loadNapierCellsNear(pt[0], pt[1], Math.max(raw.radius || 25, 25) + 5);
  if (!cells.length) {
    live.napierCells = [];
    live.napierGrid = null;
    return null;
  }
  const grid = analyseNapierGrid(pt, { ...raw, napierLossPct: raw.napierLossPct ?? 10, signUpCapPct: raw.signUpCapPct ?? 15 }, cells, analysis || {});
  grid.parentsLoaded = parents;
  live.napierCells = cells;
  live.napierGrid = grid;
  return grid;
}

export function resetNapierFixtureCache() {
  indexCache = null;
  tileCache.clear();
}
