/**
 * Dual-layer setback evaluation from raw counts (matches app tile window + coverage rules).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  anyBitsFromCounts, clusterBitsFromCounts, packBitsArray, gridShapeForBounds,
} from '../../shared/open-buildings-density.js';
import {
  nearestOccupiedCellKm, openBuildingsSetbackFromLayers, bitmapTileBounds,
} from '../../shared/open-buildings-bitmap.js';
import { assessBuildingsCoverage, tileIdsWithinKm } from '../../src/open-buildings-tiles.js';

export const MAX_KM = 2;
export const SEARCH_KM = MAX_KM + 0.2;

export function countsPath(countsDir, id) {
  return path.join(countsDir, `${id}.counts.gz`);
}

export function hasCountsFile(countsDir, id) {
  return fs.existsSync(countsPath(countsDir, id));
}

export function loadCounts(countsDir, id) {
  const p = countsPath(countsDir, id);
  if (!fs.existsSync(p)) return null;
  const { nx, ny } = gridShapeForBounds(bitmapTileBounds(id));
  const raw = zlib.gunzipSync(fs.readFileSync(p));
  const arr = new Uint16Array(nx * ny);
  for (let i = 0; i < Math.min(arr.length, raw.length / 2); i++) arr[i] = raw.readUInt16LE(i * 2);
  return arr;
}

function countsTileStatus(arr) {
  if (!arr) return 'empty';
  for (let i = 0; i < arr.length; i++) if (arr[i] > 0) return 'present';
  return 'empty';
}

/**
 * Same setback pipeline as loadOpenBuildingsNear (coverage + dual-layer bands).
 * @param {string} countsDir
 * @param {number} lon
 * @param {number} lat
 * @param {Set<string>} requiredSet mandals+2 km tile ids (bitmap index universe)
 */
export function evaluateSetbackFromCounts(countsDir, lon, lat, requiredSet) {
  const pt = [lon, lat];
  const ids = tileIdsWithinKm(pt, MAX_KM);
  const cache = new Map();
  const load = (tid) => {
    if (!cache.has(tid)) cache.set(tid, loadCounts(countsDir, tid));
    return cache.get(tid);
  };

  const missingCountsRequired = [];
  const windowOutsideRequired = [];
  const statusMap = new Map();
  const tiles = [];

  for (const id of ids) {
    if (!requiredSet.has(id)) {
      windowOutsideRequired.push(id);
      continue;
    }
    if (!hasCountsFile(countsDir, id)) {
      missingCountsRequired.push(id);
      continue;
    }
    const c = load(id);
    const st = countsTileStatus(c);
    statusMap.set(id, st);
    if (st === 'empty') {
      tiles.push({ id, status: 'empty', nx: 0, ny: 0 });
      continue;
    }
    const bounds = bitmapTileBounds(id);
    const { nx, ny } = gridShapeForBounds(bounds);
    const { bits: ba } = anyBitsFromCounts(id, load);
    const { bits: bc } = clusterBitsFromCounts(id, load);
    const anySet = ba.some(Boolean);
    const clSet = bc.some(Boolean);
    if (!anySet && !clSet) {
      tiles.push({ id, status: 'empty', nx: 0, ny: 0 });
      statusMap.set(id, 'empty');
      continue;
    }
    tiles.push({
      id, bounds, nx, ny, status: 'present',
      bitsAny: packBitsArray(nx, ny, ba),
      bitsCluster: clSet ? packBitsArray(nx, ny, bc) : null,
    });
    statusMap.set(id, 'present');
  }

  const coverageComplete = assessBuildingsCoverage(ids, statusMap, tiles, { requiredSet });
  const cluster = nearestOccupiedCellKm(pt, tiles, { layer: 'cluster', maxKm: SEARCH_KM });
  const any = nearestOccupiedCellKm(pt, tiles, { layer: 'any', maxKm: SEARCH_KM });
  const gatePending = cluster.pending || any.pending || !coverageComplete;
  const setback = openBuildingsSetbackFromLayers(cluster.km, any.km, { pending: gatePending, coverageComplete });

  let cause = null;
  if (setback.status === 'pending') {
    if (missingCountsRequired.length) cause = 'missing_counts_required_tile';
    else if (cluster.pending || any.pending) cause = 'occupancy_search_pending_cross_tile';
    else if (!coverageComplete) cause = 'missing_counts_required_tile';
    else cause = 'other';
  }

  return {
    ids,
    setback: setback.status,
    clusterKm: cluster.km,
    anyKm: any.km,
    coverageComplete,
    cause,
    missingCountsRequired,
    windowOutsideRequired,
  };
}