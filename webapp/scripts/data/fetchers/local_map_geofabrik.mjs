#!/usr/bin/env node
// Weekly Geofabrik AP+TG extract → static GeoJSON (power, industrial, landuse, water, residential).
// Overpass remains the live fallback in /api/osm. Run on a machine that can download Geofabrik PBF.
// Usage: node scripts/data/fetchers/local_map_geofabrik.mjs [--pbf path/to/southern-zone-latest.osm.pbf]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../public/data/snapshots/local_map_aptg.json');
const GEOFABRIK = 'https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf';

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

export function emptyLocalMapSnapshot(notes = []) {
  return {
    version: 1,
    source: 'Geofabrik southern-zone OSM extract (filtered)',
    sourceUrl: GEOFABRIK,
    snapshotDate: new Date().toISOString().slice(0, 10),
    filter: ['power', 'industrial', 'landuse', 'water', 'residential'],
    notes: notes.length ? notes : [
      'Placeholder until osmium/osm2geojson filtering is run locally.',
      'Live /api/osm Overpass remains the fallback for pin analysis.',
    ],
    features: { power: [], industrial: [], landuse: [], water: [], residential: [] },
  };
}

async function main() {
  const pbf = arg('pbf');
  const notes = [];
  if (!pbf) {
    notes.push(`No --pbf path supplied. Download ${GEOFABRIK} and re-run with --pbf <file>.`);
  } else if (!fs.existsSync(pbf)) {
    notes.push(`PBF not found at ${pbf}.`);
  } else {
    notes.push(`PBF present at ${pbf}; install osmium-tool to filter tags into GeoJSON layers (not bundled in this VM).`);
  }
  const out = emptyLocalMapSnapshot(notes);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`Wrote ${OUT}`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('local_map_geofabrik.mjs')) {
  main().catch(e => { console.error(e.message || e); process.exit(1); });
}
