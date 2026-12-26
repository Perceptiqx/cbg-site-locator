/**
 * AP + Telangana coverage from state polygons + margin for gridded datasets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATES_PATH = path.resolve(HERE, '../../public/data/states.geojson');
const MANDALS_PATH = path.resolve(HERE, '../../../data/mandals_ap_tg.geojson');

/** Build scripts use ADM3 mandals; states.geojson is Highcharts-simplified. */
export const COVERAGE_SOURCE = 'mandals_ap_tg.geojson';

const KM_PER_DEG_LAT = 111.32;

export const TILE_DEG = 0.05;
export const CELL_M = 50;
export const MIN_CONFIDENCE = 0.75;

function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    a += (xj + xi) * (yj - yi);
  }
  return a / 2;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    const intersect = ((yi > lat) !== (yj > lat))
      && (lon < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInGeometry(lon, lat, geom) {
  if (geom.type === 'Polygon') {
    const rings = geom.coordinates;
    if (!pointInRing(lon, lat, rings[0])) return false;
    for (let r = 1; r < rings.length; r++) {
      if (pointInRing(lon, lat, rings[r])) return false;
    }
    return true;
  }
  if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      if (!pointInRing(lon, lat, poly[0])) continue;
      let inHole = false;
      for (let h = 1; h < poly.length; h++) {
        if (pointInRing(lon, lat, poly[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }
  return false;
}

function iterCoords(geom, fn) {
  if (geom.type === 'Polygon') {
    for (const ring of geom.coordinates) for (const c of ring) fn(c[0], c[1]);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) for (const ring of poly) for (const c of ring) fn(c[0], c[1]);
  }
}

export function loadAptgStateSimplified(marginKm = 2) {
  const geo = JSON.parse(fs.readFileSync(STATES_PATH, 'utf8'));
  const geoms = [];
  let minLon = Infinity; let minLat = Infinity; let maxLon = -Infinity; let maxLat = -Infinity;
  for (const f of geo.features) {
    const n = f.properties?.name;
    if (n !== 'Andhra Pradesh' && n !== 'Telangana') continue;
    geoms.push(f.geometry);
    iterCoords(f.geometry, (lon, lat) => {
      minLon = Math.min(minLon, lon); minLat = Math.min(minLat, lat);
      maxLon = Math.max(maxLon, lon); maxLat = Math.max(maxLat, lat);
    });
  }
  return extentWithMargin(geoms, marginKm, minLon, minLat, maxLon, maxLat);
}

function extentWithMargin(geoms, marginKm, minLon, minLat, maxLon, maxLat) {
  const dLat = marginKm / KM_PER_DEG_LAT;
  const dLon = marginKm / (KM_PER_DEG_LAT * Math.cos(((minLat + maxLat) / 2) * Math.PI / 180));
  return {
    geoms,
    bbox: [minLon - dLon, minLat - dLat, maxLon + dLon, maxLat + dLat],
    marginKm,
    source: COVERAGE_SOURCE,
  };
}

export function loadAptgMandals(marginKm = 2) {
  const geo = JSON.parse(fs.readFileSync(MANDALS_PATH, 'utf8'));
  const geoms = [];
  let minLon = Infinity; let minLat = Infinity; let maxLon = -Infinity; let maxLat = -Infinity;
  for (const f of geo.features) {
    const st = f.properties?.state;
    if (st !== 'Andhra Pradesh' && st !== 'Telangana') continue;
    geoms.push(f.geometry);
    iterCoords(f.geometry, (lon, lat) => {
      minLon = Math.min(minLon, lon); minLat = Math.min(minLat, lat);
      maxLon = Math.max(maxLon, lon); maxLat = Math.max(maxLat, lat);
    });
  }
  return extentWithMargin(geoms, marginKm, minLon, minLat, maxLon, maxLat);
}

/** AP+TG service extent for gridded builds (mandals + margin). */
export function loadAptgPolygon(marginKm = 2) {
  const c = loadAptgMandals(marginKm);
  c.source = COVERAGE_SOURCE;
  return c;
}

export function tileId(lon, lat, tileDeg = TILE_DEG) {
  const x = Math.floor((lon + 180) / tileDeg);
  const y = Math.floor((lat + 90) / tileDeg);
  return `${x}_${y}`;
}

export function tileBounds(id, tileDeg = TILE_DEG) {
  const [xs, ys] = id.split('_');
  const x = +xs; const y = +ys;
  const west = x * tileDeg - 180;
  const south = y * tileDeg - 90;
  return { west, south, east: west + tileDeg, north: south + tileDeg };
}

export function tileIntersectsCoverage(id, { geoms, bbox }) {
  const b = tileBounds(id);
  if (b.east < bbox[0] || b.west > bbox[2] || b.north < bbox[1] || b.south > bbox[3]) return false;
  const probes = [
    [b.west, b.south], [b.east, b.south], [b.west, b.north], [b.east, b.north],
    [(b.west + b.east) / 2, (b.south + b.north) / 2],
  ];
  for (const [lon, lat] of probes) {
    for (const g of geoms) {
      if (pointInGeometry(lon, lat, g)) return true;
    }
  }
  return false;
}

export function tilesForCoverage(coverage) {
  const [minLon, minLat, maxLon, maxLat] = coverage.bbox;
  const x0 = Math.floor((minLon + 180) / TILE_DEG);
  const x1 = Math.floor((maxLon + 180) / TILE_DEG);
  const y0 = Math.floor((minLat + 90) / TILE_DEG);
  const y1 = Math.floor((maxLat + 90) / TILE_DEG);
  const ids = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const id = `${x}_${y}`;
      if (tileIntersectsCoverage(id, coverage)) ids.push(id);
    }
  }
  return ids.sort();
}

/** Mandal +2 km tiles plus any tile in the same bbox that touches simplified AP/TG (closes inter-mandal gaps). */
export function tilesForBuildCoverage(mandalCoverage) {
  const stateGeoms = loadAptgStateSimplified(mandalCoverage.marginKm ?? 2).geoms;
  const set = new Set(tilesForCoverage(mandalCoverage));
  const stateSlice = { geoms: stateGeoms, bbox: mandalCoverage.bbox };
  for (const id of tilesForCoverage(stateSlice)) set.add(id);
  return [...set].sort();
}

export function gridShape(bounds, cellM = CELL_M) {
  const midLat = (bounds.south + bounds.north) / 2;
  const mPerDegLon = KM_PER_DEG_LAT * 1000 * Math.cos(midLat * Math.PI / 180);
  const mPerDegLat = KM_PER_DEG_LAT * 1000;
  const tileWm = (bounds.east - bounds.west) * mPerDegLon;
  const tileHm = (bounds.north - bounds.south) * mPerDegLat;
  const nx = Math.max(1, Math.round(tileWm / cellM));
  const ny = Math.max(1, Math.round(tileHm / cellM));
  return { nx, ny, mPerDegLon, mPerDegLat };
}

export function cellIndex(bounds, lon, lat, shape) {
  if (lon < bounds.west || lon >= bounds.east || lat < bounds.south || lat >= bounds.north) return -1;
  const ix = Math.min(shape.nx - 1, Math.floor(((lon - bounds.west) / (bounds.east - bounds.west)) * shape.nx));
  const iy = Math.min(shape.ny - 1, Math.floor(((lat - bounds.south) / (bounds.north - bounds.south)) * shape.ny));
  return iy * shape.nx + ix;
}

export function cellCenter(bounds, shape, idx) {
  const ix = idx % shape.nx;
  const iy = Math.floor(idx / shape.nx);
  const lon = bounds.west + ((ix + 0.5) / shape.nx) * (bounds.east - bounds.west);
  const lat = bounds.south + ((iy + 0.5) / shape.ny) * (bounds.north - bounds.south);
  return [lon, lat];
}