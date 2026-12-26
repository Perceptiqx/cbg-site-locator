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
import { tileIdsWithinKm } from '../../src/open-buildings-tiles.js';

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

/**
 * @param {string} countsDir
 * @param {number} lon
 * @param {number} lat
 * @param {Set<string>} requiredSet mandals+2 km tile ids (bitmap index universe)
 */
export function evaluateSetbackFromCounts(countsDir, lon, lat, requiredSet, { tokensByteProven = false } = {}) {
  const pt = [lon, lat];
  const ids = tileIdsWithinKm(pt, MAX_KM);
  const cache = new Map();
  const load = (tid) => {
    if (!cache.has(tid)) cache.set(tid, loadCounts(countsDir, tid));
    return cache.get(tid);
  };

  const missingCountsRequired = [];
  const windowOutsideRequired = [];
  for (const id of ids) {
    if (requiredSet.has(id)) {
      if (!hasCountsFile(countsDir, id)) missingCountsRequired.push(id);
    } else {
      windowOutsideRequired.push(id);
    }
  }

  // Only mandal+2 km tiles must have settled counts; farther hinterland tiles are implicit empty.
  let coverageComplete = tokensByteProven;
  if (missingCountsRequired.length) coverageComplete = false;

  let primaryCause = null;
  if (missingCountsRequired.length) primaryCause = 'missing_counts_required_tile';
  else if (windowOutsideRequired.length) primaryCause = 'window_tile_outside_required_set';
  else primaryCause = null;

  const tiles = [];
  for (const id of ids) {
    const c = load(id);
    if (!c) continue;
    const bounds = bitmapTileBounds(id);
    const { nx, ny } = gridShapeForBounds(bounds);
    const { bits: ba } = anyBitsFromCounts(id, load);
    const { bits: bc } = clusterBitsFromCounts(id, load);
    if (!ba.some(Boolean) && !bc.some(Boolean)) continue;
    tiles.push({
      id, bounds, nx, ny, status: 'present',
      bitsAny: packBitsArray(nx, ny, ba),
      bitsCluster: bc.some(Boolean) ? packBitsArray(nx, ny, bc) : null,
    });
  }

  const cluster = nearestOccupiedCellKm(pt, tiles, { layer: 'cluster', maxKm: SEARCH_KM });
  const any = nearestOccupiedCellKm(pt, tiles, { layer: 'any', maxKm: SEARCH_KM });
  let cause = primaryCause;
  if (!tokensByteProven && !cause) cause = 's2_stream_not_byte_proven';
  if (!cause && (cluster.pending || any.pending)) cause = 'occupancy_search_pending_cross_tile';
  const pending = cluster.pending || any.pending || !coverageComplete;
  const setback = openBuildingsSetbackFromLayers(cluster.km, any.km, { pending, coverageComplete });
  if (setback.status === 'pending' && !cause) cause = 'other';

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