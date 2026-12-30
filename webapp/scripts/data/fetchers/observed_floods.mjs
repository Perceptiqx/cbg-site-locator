/**
 * Model 8.3 Phase 5 — observed flood extents (NRSC / APSAC).
 * Publishes screening GeoJSON under public/data/observed_floods.json.
 * Live NRSC/APSAC machine-readable inundation products are not openly downloadable
 * from this environment; the committed file holds approximate event extents with
 * provenance. Re-run to validate schema; swap polygons when licensed copies arrive.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../public/data/observed_floods.json');

const REQUIRED = ['id', 'event', 'date', 'source', 'sourceUrl'];

export function validateObservedFloods(fc) {
  if (fc?.type !== 'FeatureCollection' || !Array.isArray(fc.features)) throw new Error('FeatureCollection required');
  for (const f of fc.features) {
    const p = f.properties || {};
    for (const k of REQUIRED) if (!p[k]) throw new Error(`Feature missing ${k}`);
    if (f.geometry?.type !== 'Polygon' && f.geometry?.type !== 'MultiPolygon') throw new Error(`Feature ${p.id}: polygon geometry required`);
  }
  return fc;
}

export async function fetchObservedFloods({ write = true } = {}) {
  if (!fs.existsSync(OUT)) throw new Error(`Missing ${OUT}; commit the screening GeoJSON first`);
  const fc = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  validateObservedFloods(fc);
  if (write) fs.writeFileSync(OUT, JSON.stringify(fc, null, 2) + '\n');
  return { path: OUT, features: fc.features.length, note: 'Validated committed screening extents; replace with official NRSC/APSAC polygons when available.' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fetchObservedFloods().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => { console.error(e); process.exit(1); });
}
