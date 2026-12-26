/** Quick audit: touched count tiles vs polygon coverage. */
import { loadAptgPolygon, pointInGeometry, tileBounds, tilesForCoverage } from './lib/aptg-coverage.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prog = JSON.parse(fs.readFileSync(path.join(WEB, '.open-buildings-counts/.bitmap-progress.json'), 'utf8'));
const coverage = loadAptgPolygon(2);
const required = new Set(tilesForCoverage(coverage));
const ids = Object.keys(prog.touchedTiles || {});
let maxLat = -90; let minLat = 90; let outside = 0;
for (const id of ids) {
  if (!required.has(id)) { outside++; continue; }
  const b = tileBounds(id);
  const lat = (b.south + b.north) / 2;
  const lon = (b.west + b.east) / 2;
  maxLat = Math.max(maxLat, lat); minLat = Math.min(minLat, lat);
  if (!coverage.geoms.some((g) => pointInGeometry(lon, lat, g))) outside++;
}
console.log(JSON.stringify({
  bbox: coverage.bbox,
  requiredTiles: required.size,
  touchedTiles: ids.length,
  notInRequired: ids.filter((id) => !required.has(id)).length,
  outsidePolygonCentre: outside,
  latRange: [minLat, maxLat],
  oldBoxLatMax: 19.5,
  extendsNorthOfOldBox: maxLat > 19.5,
  tokensDone: prog.tokensDone,
}, null, 2));