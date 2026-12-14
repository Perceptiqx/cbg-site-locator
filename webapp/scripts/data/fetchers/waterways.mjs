// Dataset 7 (monthly): OSM canals/rivers/drains + public India-WRIS canal layers in 0.25 deg tiles.
import path from 'node:path';
import { APTG_BBOX, GRIDS_DIR, tileId, tilesInBbox, inBbox } from '../lib/config.mjs';
import { fetchWithRetry, withConcurrency } from '../lib/io.mjs';

const OVERPASS_MIRRORS = [
  'https://ovp.dresel.systems/api-as/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export const INDIA_WRIS_CANAL_URL = 'https://indiawris.gov.in/wris/api/canals';

export function parseWaterwaysOverpass(elements = []) {
  const out = [];
  const seen = new Set();
  for (const el of elements) {
    const t = el?.tags || {};
    const id = `osm:${el.type}/${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = t.waterway || (t.natural === 'water' ? 'water_body' : '');
    if (!kind) continue;
    const geom = (el.geometry || []).filter(Boolean).map(n => [+n.lon.toFixed(6), +n.lat.toFixed(6)]);
    const pt = geom[Math.floor(geom.length / 2)] || (el.center ? [+el.center.lon.toFixed(6), +el.center.lat.toFixed(6)] : null);
    if (!pt || !inBbox(pt)) continue;
    out.push({
      id,
      name: t.name || t['name:en'] || kind,
      kind,
      coords: pt,
      geometry: geom.slice(0, 60),
      source: 'OpenStreetMap',
      sourceDate: el.timestamp || null,
    });
  }
  return out;
}

export function parseWrisCanals(raw) {
  const items = Array.isArray(raw?.features) ? raw.features : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw) ? raw : [];
  const out = [];
  items.forEach((item, i) => {
    const p = item?.properties || item || {};
    const g = item?.geometry;
    let coords = null;
    let geometry = [];
    if (g?.type === 'Point' && Array.isArray(g.coordinates)) coords = g.coordinates;
    else if (g?.type === 'LineString' && g.coordinates?.length) {
      geometry = g.coordinates;
      coords = geometry[Math.floor(geometry.length / 2)];
    } else if (Number.isFinite(+p.lon) && Number.isFinite(+p.lat)) {
      coords = [+p.lon, +p.lat];
    }
    if (!coords || !inBbox(coords)) return;
    out.push({
      id: `wris:${p.id || p.canal_id || i}`,
      name: p.name || p.canal_name || p.project_name || 'WRIS canal',
      kind: 'canal',
      coords: [+coords[0].toFixed(6), +coords[1].toFixed(6)],
      geometry: geometry.slice(0, 60),
      source: 'India-WRIS',
      sourceDate: p.updated_at || p.date || null,
    });
  });
  return out;
}

export function tileWaterways(records = [], tiles = tilesInBbox(APTG_BBOX), fetchedAt = new Date().toISOString()) {
  const map = new Map(tiles.map(t => [t.id, { tileId: t.id, bounds: t.bounds, fetchedAt, waterways: [] }]));
  for (const w of records) {
    const id = tileId(w.coords[0], w.coords[1]);
    map.get(id)?.waterways.push(w);
  }
  return new Map([...map].filter(([, v]) => v.waterways.length > 0));
}

function chunkBbox([minLon, minLat, maxLon, maxLat], step = 2.0) {
  const boxes = [];
  for (let lat = minLat; lat < maxLat - 1e-9; lat = +(lat + step).toFixed(4)) {
    for (let lon = minLon; lon < maxLon - 1e-9; lon = +(lon + step).toFixed(4)) {
      boxes.push([lon, lat, Math.min(maxLon, +(lon + step).toFixed(4)), Math.min(maxLat, +(lat + step).toFixed(4))]);
    }
  }
  return boxes;
}

export async function fetchWaterways({ seedLocal = false, fetchImpl = fetch, tiles = tilesInBbox(APTG_BBOX) } = {}) {
  const fetchedAt = new Date().toISOString();
  if (seedLocal) {
    return {
      tileMap: new Map(),
      records: 0,
      tilesWritten: 0,
      status: 'partial',
      notes: 'Monthly waterways dataset requires live Overpass / India-WRIS fetch (npm run data:monthly)',
      sourceUrl: 'https://indiawris.gov.in/',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'waterways'),
    };
  }

  const boxes = chunkBbox(APTG_BBOX, 2.0);
  const osmResults = await withConcurrency(boxes.map((box, idx) => async () => {
    const [w, s, e, n] = box;
    const q = `[out:json][timeout:40];(way(${s},${w},${n},${e})[waterway~"^(canal|river|drain)$"];way(${s},${w},${n},${e})[natural=water][name];);out center geom;`;
    let err;
    for (let i = 0; i < 2; i++) {
      const url = OVERPASS_MIRRORS[(idx + i) % OVERPASS_MIRRORS.length];
      try {
        const r = await fetchWithRetry(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { accept: 'application/json' } }, { timeoutMs: 30000, retries: 0, fetchImpl });
        const d = await r.json();
        if (d.remark || !Array.isArray(d.elements)) throw new Error(d.remark || 'Malformed Overpass JSON');
        return parseWaterwaysOverpass(d.elements);
      } catch (ex) { err = ex; }
    }
    throw err;
  }), 2);

  let wrisCanals = [];
  let wrisFailed = false;
  try {
    const r = await fetchWithRetry(INDIA_WRIS_CANAL_URL, {}, { timeoutMs: 12000, retries: 0, fetchImpl });
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('json')) wrisCanals = parseWrisCanals(await r.json());
    else wrisFailed = true;
  } catch {
    wrisFailed = true;
  }

  const osmRecords = osmResults.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  const osmFailed = osmResults.filter(r => r.status === 'rejected').length;
  const combined = [...osmRecords, ...wrisCanals];
  const tileMap = tileWaterways(combined, tiles, fetchedAt);

  return {
    tileMap,
    records: combined.length,
    tilesWritten: tileMap.size,
    status: combined.length === 0 ? 'stale' : (osmFailed > 0 || wrisFailed) ? 'partial' : 'ok',
    notes: [osmFailed ? `${osmFailed}/${boxes.length} Overpass sub-boxes failed` : '', wrisFailed ? 'India-WRIS canal API unavailable/non-JSON; retained OSM canals' : ''].filter(Boolean).join('; '),
    sourceUrl: 'https://indiawris.gov.in/',
    fetchedAt,
    gridDir: path.join(GRIDS_DIR, 'waterways'),
  };
}
