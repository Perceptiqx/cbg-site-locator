// Dataset 4: OSM settlements (places + residential/industrial landuse polygons) in 0.25 deg tiles.
import path from 'node:path';
import { APTG_BBOX, GRIDS_DIR, tileId, tilesInBbox, inBbox } from '../lib/config.mjs';
import { fetchWithRetry, withConcurrency } from '../lib/io.mjs';

const OVERPASS_MIRRORS = [
  'https://ovp.dresel.systems/api-as/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
const centre = el => (el.type === 'node'
  ? (num(el.lon) != null && num(el.lat) != null ? [el.lon, el.lat] : null)
  : el.center ? [el.center.lon, el.center.lat]
    : el.geometry?.[0] ? [el.geometry[0].lon, el.geometry[0].lat] : null);

export function parseSettlementsOverpass(elements = []) {
  const places = [];
  const landuse = [];
  const seen = new Set();

  for (const el of elements) {
    const t = el?.tags || {};
    const id = `${el.type}/${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);

    if (t.place && /^(city|town|village|hamlet|suburb|neighbourhood)$/.test(t.place)) {
      const c = centre(el);
      if (!c || !inBbox(c)) continue;
      places.push({
        id,
        name: t.name || t['name:en'] || '(unnamed)',
        kind: t.place,
        population: num(t.population),
        coords: [+c[0].toFixed(6), +c[1].toFixed(6)],
      });
    } else if (t.landuse === 'residential' || t.landuse === 'industrial') {
      const ring = (el.geometry || []).filter(Boolean).map(n => [+n.lon.toFixed(6), +n.lat.toFixed(6)]);
      const c = centre(el) || (ring[0] || null);
      if (!c || !inBbox(c)) continue;
      landuse.push({
        id,
        kind: t.landuse,
        name: t.name || t['name:en'] || '',
        coords: [+c[0].toFixed(6), +c[1].toFixed(6)],
        ...(ring.length >= 3 ? { ring } : {}),
      });
    }
  }

  return { places, landuse };
}

export function tileSettlements(parsed, tiles = tilesInBbox(APTG_BBOX), fetchedAt = new Date().toISOString()) {
  const map = new Map(tiles.map(t => [t.id, { tileId: t.id, bounds: t.bounds, fetchedAt, places: [], landuse: [] }]));
  for (const p of parsed.places || []) {
    const id = tileId(p.coords[0], p.coords[1]);
    map.get(id)?.places.push(p);
  }
  for (const lu of parsed.landuse || []) {
    const id = tileId(lu.coords[0], lu.coords[1]);
    map.get(id)?.landuse.push(lu);
  }
  return map;
}

function overpassQueryForBox([w, s, e, n]) {
  const box = `${s},${w},${n},${e}`;
  return `[out:json][timeout:45];(node(${box})[place~"^(city|town|village|hamlet|suburb|neighbourhood)$"];way(${box})[landuse~"^(residential|industrial)$"];);out center geom;`;
}

function chunkBbox([minLon, minLat, maxLon, maxLat], step = 1.5) {
  const boxes = [];
  for (let lat = minLat; lat < maxLat - 1e-9; lat = +(lat + step).toFixed(4)) {
    for (let lon = minLon; lon < maxLon - 1e-9; lon = +(lon + step).toFixed(4)) {
      boxes.push([lon, lat, Math.min(maxLon, +(lon + step).toFixed(4)), Math.min(maxLat, +(lat + step).toFixed(4))]);
    }
  }
  return boxes;
}

async function queryBoxOverpass(box, fetchImpl, seed = 0) {
  const q = overpassQueryForBox(box);
  let lastErr;
  for (let i = 0; i < 3; i++) {
    const url = OVERPASS_MIRRORS[(seed + i) % OVERPASS_MIRRORS.length];
    try {
      const r = await fetchWithRetry(url, {
        method: 'POST',
        body: new URLSearchParams({ data: q }),
        headers: { accept: 'application/json' },
      }, { timeoutMs: 35000, retries: 0, fetchImpl });
      const data = await r.json();
      if (data.remark || !Array.isArray(data.elements)) throw new Error(data.remark || 'Malformed Overpass JSON');
      return data.elements;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export async function fetchSettlements({ seedLocal = false, fetchImpl = fetch, tiles = tilesInBbox(APTG_BBOX) } = {}) {
  const fetchedAt = new Date().toISOString();
  if (seedLocal) {
    return {
      tileMap: new Map(),
      records: 0,
      tilesWritten: 0,
      status: 'partial',
      notes: 'OSM settlements require live Overpass run (npm run data:monthly); no offline OSM dump in repo',
      sourceUrl: 'https://www.openstreetmap.org/copyright',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'settlements'),
    };
  }

  const boxes = chunkBbox(APTG_BBOX, 1.5);
  const results = await withConcurrency(boxes.map((box, i) => () => queryBoxOverpass(box, fetchImpl, i)), 2);
  const allElements = [];
  let failed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') allElements.push(...r.value);
    else failed++;
  }
  const parsed = parseSettlementsOverpass(allElements);
  const tileMap = tileSettlements(parsed, tiles, fetchedAt);
  const nonEmpty = new Map([...tileMap].filter(([, v]) => v.places.length || v.landuse.length));
  const records = parsed.places.length + parsed.landuse.length;
  const status = records === 0 ? 'stale' : failed > 0 ? 'partial' : 'ok';
  return {
    tileMap: nonEmpty,
    records,
    tilesWritten: nonEmpty.size,
    status,
    notes: failed ? `${failed} of ${boxes.length} Overpass sub-boxes failed` : '',
    sourceUrl: 'https://www.openstreetmap.org/copyright',
    fetchedAt,
    gridDir: path.join(GRIDS_DIR, 'settlements'),
  };
}
