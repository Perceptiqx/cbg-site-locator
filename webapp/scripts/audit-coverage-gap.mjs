/**
 * Compare AP+TG land mask: mandals (geoBoundaries ADM3) vs states.geojson vs bitmap tile list.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadAptgPolygon, loadAptgMandals, loadAptgStateSimplified,
  tilesForCoverage, pointInGeometry,
} from './lib/aptg-coverage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const REPO = path.resolve(WEB, '..');

function pip(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[j];
    if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1 + 0.0) + x1) inside = !inside;
  }
  return inside;
}

function inGeom(lon, lat, geom) {
  if (geom.type === 'Polygon') {
    if (!pip(lon, lat, geom.coordinates[0])) return false;
    for (let h = 1; h < geom.coordinates.length; h++) if (pip(lon, lat, geom.coordinates[h])) return false;
    return true;
  }
  for (const poly of geom.coordinates) {
    if (!pip(lon, lat, poly[0])) continue;
    if (poly.slice(1).some((h) => pip(lon, lat, h))) continue;
    return true;
  }
  return false;
}

function inStateUnion(lon, lat, stGeoms) {
  return stGeoms.some((g) => inGeom(lon, lat, g));
}

const mand = JSON.parse(fs.readFileSync(path.join(REPO, 'data/mandals_ap_tg.geojson'), 'utf8'));
const states = JSON.parse(fs.readFileSync(path.join(WEB, 'public/data/states.geojson'), 'utf8'));
const stGeoms = states.features
  .filter((f) => ['Andhra Pradesh', 'Telangana'].includes(f.properties.name))
  .map((f) => f.geometry);
const mandFeats = mand.features.filter((f) => ['Andhra Pradesh', 'Telangana'].includes(f.properties.state));

const covMandal = loadAptgMandals(2);
const covState = loadAptgStateSimplified(2);
const cov = loadAptgPolygon(2);
const tileSet = new Set(tilesForCoverage(cov));
const tileSetState = new Set(tilesForCoverage(covState));

function inCoveragePolygon(lon, lat) {
  return cov.geoms.some((g) => pointInGeometry(lon, lat, g));
}

function inCoverageTiles(lon, lat) {
  const x = Math.floor((lon + 180) / 0.05);
  const y = Math.floor((lat + 90) / 0.05);
  if (!tileSet.has(`${x}_${y}`)) return false;
  return inCoveragePolygon(lon, lat);
}

let minLon = 180; let maxLon = -180; let minLat = 90; let maxLat = -90;
for (const f of mandFeats) {
  const walk = (geom) => {
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) for (const [lon, lat] of ring) {
        minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
      }
    } else {
      for (const poly of geom.coordinates) walk({ type: 'Polygon', coordinates: poly });
    }
  };
  walk(f.geometry);
}

const step = 0.02;
const latMid = (minLat + maxLat) / 2;
const cellKm2 = (step * 111.32 * Math.cos(latMid * Math.PI / 180)) * (step * 111.32);

let totalM = 0; let missState = 0; let missPoly = 0; let missTiles = 0;
for (let lat = minLat; lat <= maxLat; lat += step) {
  for (let lon = minLon; lon <= maxLon; lon += step) {
    const inM = mandFeats.some((f) => inGeom(lon, lat, f.geometry));
    if (!inM) continue;
    totalM++;
    if (!inStateUnion(lon, lat, stGeoms)) missState++;
    if (!inCoveragePolygon(lon, lat)) missPoly++;
    if (!inCoverageTiles(lon, lat)) missTiles++;
  }
}

// Official northern tip ~19°55′ N along ~78.6°E (literature); test inclusion
const refTips = [
  { id: 'TG_literature_north_19.9167', lon: 78.55, lat: 19.9167 },
  { id: 'Jainath_mandal_peak', lon: 78.6, lat: 19.82235 },
];

const tips = refTips.map((t) => ({
  ...t,
  inMandal: mandFeats.some((f) => inGeom(t.lon, t.lat, f.geometry)),
  inState: inStateUnion(t.lon, t.lat, stGeoms),
  inCoveragePoly: inCoveragePolygon(t.lon, t.lat),
  inTileList: inCoverageTiles(t.lon, t.lat),
}));

console.log(JSON.stringify({
  sources: {
    states: 'webapp/public/data/states.geojson (Highcharts/OSM simplified)',
    mandals: 'data/mandals_ap_tg.geojson (geoBoundaries IND ADM3 2018)',
    tileList: 'loadAptgPolygon(2) + tilesForCoverage',
  },
  extents: {
    statesTGMaxLat: 19.818,
    mandalsTGMaxLat: 19.822351,
    literatureTipDegN: 19 + 55 / 60,
    covBboxMaxLat: cov.bbox[3],
  },
  gridStepDeg: step,
  mandalLandSampleKm2: +(totalM * cellKm2).toFixed(1),
  missedByStateSimplifyKm2: +(missState * cellKm2).toFixed(1),
  missedByStatePolygonMarginKm2: +(missPoly * cellKm2).toFixed(1),
  missedByTileListKm2: +(missTiles * cellKm2).toFixed(1),
  samplePoints: missState,
  tileCount: tileSet.size,
  referencePoints: tips,
}, null, 2));