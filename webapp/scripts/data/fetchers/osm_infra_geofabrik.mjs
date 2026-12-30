#!/usr/bin/env node
/**
 * Model 8.5.2 — Weekly Geofabrik AP+TG extract → osm_infra_{ap,tg}.geojson
 * Prefers a local southern-zone PBF + pyosmium helper; Overpass tiled fallback otherwise.
 *
 * Usage:
 *   node scripts/data/fetchers/osm_infra_geofabrik.mjs [--pbf path] [--overpass]
 *   python3 scripts/data/fetchers/osm_infra_extract.py --pbf path --out-dir public/data/snapshots
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../../../public/data/snapshots');
const GEOFABRIK = 'https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf';
const MIRRORS = [
  'https://ovp.dresel.systems/api-as/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const STATE_BBOX = {
  AP: [76.55, 12.55, 84.85, 19.25],
  TG: [77.15, 15.75, 81.85, 19.95],
};

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const hasFlag = name => process.argv.includes(`--${name}`);

function emptyCollection(state, notes = []) {
  return {
    type: 'FeatureCollection',
    asOf: new Date().toISOString(),
    snapshotDate: new Date().toISOString().slice(0, 10),
    source: 'Geofabrik southern-zone OSM extract (filtered)',
    sourceUrl: GEOFABRIK,
    state,
    filter: ['power=substation', 'power=line|minor_line|cable', 'waterway', 'water', 'highway'],
    notes,
    features: [],
  };
}

function writeState(state, fc) {
  const file = path.join(OUT_DIR, `osm_infra_${state.toLowerCase()}.geojson`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(fc)}\n`);
  console.log(`Wrote ${file} (${fc.features.length} features)`);
  return file;
}

async function overpass(q) {
  const errors = [];
  for (const url of MIRRORS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        body: new URLSearchParams({ data: q }),
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(90000),
      });
      const text = await r.text();
      if (!r.ok || !/^\s*[{[]/.test(text)) {
        errors.push(`${new URL(url).host}: HTTP ${r.status}`);
        continue;
      }
      const data = JSON.parse(text);
      if (!Array.isArray(data.elements)) throw Error(data.remark || 'bad body');
      return data.elements;
    } catch (e) {
      errors.push(`${new URL(url).host}: ${e.message}`);
    }
  }
  throw Error(errors.join('; '));
}

function featureFromEl(el, layer) {
  const t = el.tags || {};
  let geometry = null;
  if (el.type === 'node') geometry = { type: 'Point', coordinates: [el.lon, el.lat] };
  else if (el.geometry?.length) {
    const coords = el.geometry.filter(Boolean).map(n => [n.lon, n.lat]);
    if (coords.length === 1) geometry = { type: 'Point', coordinates: coords[0] };
    else if (coords.length > 1) {
      const closed = coords.length > 3 && coords[0][0] === coords.at(-1)[0] && coords[0][1] === coords.at(-1)[1];
      geometry = closed && (t.natural === 'water' || t.water || t.landuse === 'reservoir')
        ? { type: 'Polygon', coordinates: [coords] }
        : { type: 'LineString', coordinates: coords };
    }
  } else if (el.center) geometry = { type: 'Point', coordinates: [el.center.lon, el.center.lat] };
  if (!geometry) return null;

  let kind = null, props = { layer, osm_id: `${el.type}/${el.id}`, name: t.name || t.ref || t.operator || '' };
  if (layer === 'power') {
    if (t.power === 'plant') return null; // never snapshot plants for nearest-substation
    kind = t.power;
    props = { ...props, kind, power: t.power, voltage: t.voltage || '', operator: t.operator || '', substation: t.substation || '' };
  } else if (layer === 'water') {
    kind = t.waterway || t.water || (t.natural === 'water' ? 'water' : null);
    const impounded = /^(reservoir|basin|pond|tank)$/i.test(t.water || '') || /^(reservoir|basin)$/i.test(t.waterway || '');
    props = { ...props, kind, waterway: t.waterway || null, water: t.water || null, natural: t.natural || null, impounded };
  } else if (layer === 'roads') {
    kind = t.highway;
    props = { ...props, kind, highway: t.highway, ref: t.ref || '', class: t.highway };
  }
  if (!kind) return null;
  return { type: 'Feature', geometry, properties: props };
}

function chunkBbox([w, s, e, n], step = 1.5) {
  const boxes = [];
  for (let lat = s; lat < e - 1e-9 && lat < n; lat = +(lat + step).toFixed(4)) {
    for (let lon = w; lon < e - 1e-9; lon = +(lon + step).toFixed(4)) {
      boxes.push([lon, lat, Math.min(e, +(lon + step).toFixed(4)), Math.min(n, +(lat + step).toFixed(4))]);
    }
  }
  // Fix: loop used wrong bound — regenerate properly
  const out = [];
  for (let lat = s; lat < n - 1e-9; lat = +(lat + step).toFixed(4)) {
    for (let lon = w; lon < e - 1e-9; lon = +(lon + step).toFixed(4)) {
      out.push([lon, lat, Math.min(e, +(lon + step).toFixed(4)), Math.min(n, +(lat + step).toFixed(4))]);
    }
  }
  return out;
}

async function overpassState(state) {
  const bbox = STATE_BBOX[state];
  const features = [];
  const seen = new Set();
  const boxes = chunkBbox(bbox, state === 'TG' ? 1.2 : 1.5);
  console.log(`${state}: ${boxes.length} Overpass tiles`);
  for (let i = 0; i < boxes.length; i++) {
    const [w, s, e, n] = boxes[i];
    const box = `${s},${w},${n},${e}`;
    const q = `[out:json][timeout:60];(
      nwr(${box})[power=substation];
      way(${box})[power~"^(line|minor_line|cable)$"][voltage];
      way(${box})[waterway~"^(river|canal|stream)$"];
      nwr(${box})[natural=water];
      nwr(${box})[water~"^(reservoir|basin|pond|lake|tank)$"];
      way(${box})[highway~"^(motorway|trunk|primary|secondary|tertiary)$"];
    );out center geom;`;
    try {
      const els = await overpass(q);
      for (const el of els) {
        const id = `${el.type}/${el.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const t = el.tags || {};
        const layer = t.power ? 'power' : (t.highway ? 'roads' : 'water');
        const f = featureFromEl(el, layer);
        if (f) features.push(f);
      }
      console.log(`  tile ${i + 1}/${boxes.length}: +${els.length} raw → ${features.length} total`);
    } catch (err) {
      console.warn(`  tile ${i + 1}/${boxes.length} failed: ${err.message}`);
    }
    await new Promise(r => setTimeout(r, 1200));
  }
  return {
    ...emptyCollection(state, [`Overpass tiled harvest ${new Date().toISOString()}`, 'Geofabrik PBF preferred when osmium available']),
    source: 'OpenStreetMap via Overpass (Geofabrik weekly preferred)',
    features,
  };
}

function tryPyosmium(pbf) {
  const py = path.resolve(__dirname, 'osm_infra_extract.py');
  if (!fs.existsSync(py) || !fs.existsSync(pbf)) return false;
  const r = spawnSync('python3', [py, '--pbf', pbf, '--out-dir', OUT_DIR], { stdio: 'inherit' });
  return r.status === 0;
}

function tileAndPruneMonolith() {
  const tileScript = path.resolve(__dirname, 'tile_osm_infra.mjs');
  const r = spawnSync(process.execPath, [tileScript], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('tile_osm_infra.mjs failed');
  // Model 8.6: once tiles live, drop monolithic gz/json from the deploy tree.
  for (const state of ['ap', 'tg']) {
    for (const ext of ['.geojson.gz', '.geojson', '.json']) {
      const p = path.join(OUT_DIR, `osm_infra_${state}${ext}`);
      if (fs.existsSync(p) && !p.endsWith('osm_tiles.json')) {
        // keep only osm_tiles.json sidecar — remove state monoliths
        if (ext === '.json' && state) { /* osm_infra_ap.json */ }
        try { fs.unlinkSync(p); console.log('Removed monolith', path.basename(p)); } catch { /* ignore */ }
      }
    }
  }
}

export async function main() {
  const pbf = arg('pbf', process.env.GEOFABRIK_PBF || '');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  if (pbf && fs.existsSync(pbf) && !hasFlag('overpass')) {
    console.log(`Extracting from PBF ${pbf}`);
    if (tryPyosmium(pbf)) {
      tileAndPruneMonolith();
      return;
    }
    console.warn('pyosmium extract failed; falling back to Overpass');
  }

  for (const state of ['AP', 'TG']) {
    const fc = await overpassState(state);
    writeState(state, fc);
  }
  tileAndPruneMonolith();
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('osm_infra_geofabrik.mjs')) {
  main().catch(e => { console.error(e); process.exit(1); });
}
