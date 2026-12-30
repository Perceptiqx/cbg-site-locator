// Dataset 8 (monthly): Power substations & lines from OSM + government GIS (APIIC/TGRAC), preserving voltage & sourceDate.
import path from 'node:path';
import { APTG_BBOX, GRIDS_DIR, tileId, tilesInBbox, inBbox } from '../lib/config.mjs';
import { fetchWithRetry, withConcurrency } from '../lib/io.mjs';

const OVERPASS_MIRRORS = [
  'https://ovp.dresel.systems/api-as/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export const APIIC_WFS_URL = 'https://gisviewer.apiic.in/geoserver/apiic/ows';
const APIIC_POWER_LAYERS = ['PWR_CPDCL_SUBSTATION', 'PWR_SPDCL_SUBSTATION', 'PWR_EPDCL_SUBSTATION', 'PWR_TRANSCO_SUBSTATION', 'PWR_SPDCL_LINE', 'PWR_TRANSCO_LINE'];

const parseVoltages = raw => [...new Set((String(raw || '').match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(x => x > 0).map(x => (x >= 1000 ? x / 1000 : x)).filter(x => x <= 765))];

export function parsePowerAssetsOverpass(elements = [], fetchedAt = new Date().toISOString()) {
  const out = [];
  const seen = new Set();
  for (const el of elements) {
    const t = el?.tags || {};
    const id = `osm:${el.type}/${el.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = (t.power === 'substation' || t.power === 'plant') ? t.power : /^(line|minor_line|cable)$/.test(t.power || '') ? t.power : null;
    if (!kind) continue;
    const geom = (el.geometry || []).filter(Boolean).map(n => [+n.lon.toFixed(6), +n.lat.toFixed(6)]);
    const coords = el.type === 'node'
      ? [el.lon, el.lat]
      : el.center ? [el.center.lon, el.center.lat] : geom[0] || null;
    if (!coords || !inBbox(coords)) continue;
    const voltagesKv = parseVoltages(t.voltage);
    out.push({
      id,
      name: t.name || t.ref || t.operator || kind,
      kind,
      operator: t.operator || '',
      voltage_kv: voltagesKv.length ? Math.max(...voltagesKv) : null,
      voltages_kv: voltagesKv,
      voltage_inferred: false,
      coords: [+coords[0].toFixed(6), +coords[1].toFixed(6)],
      ...(geom.length > 1 ? { geometry: geom.slice(0, 60) } : {}),
      source: 'OpenStreetMap',
      sourceDate: el.timestamp || fetchedAt,
    });
  }
  return out;
}

export function parseGovernmentPowerFeatures(features = [], layerName = 'APIIC', sourceUrl = APIIC_WFS_URL, fetchedAt = new Date().toISOString()) {
  const out = [];
  for (const f of features) {
    const p = f?.properties || {};
    const g = f?.geometry;
    const isSub = /SUBSTATION/i.test(layerName);
    const voltagesKv = parseVoltages(p.VOLTAGE ?? p.KV_TYPE ?? p.voltage ?? '');
    let coords = null;
    let geometry = null;
    if (g?.type === 'Point' && Array.isArray(g.coordinates)) coords = g.coordinates;
    else if (g?.type === 'LineString' && g.coordinates?.length) {
      geometry = g.coordinates.slice(0, 60);
      coords = geometry[Math.floor(geometry.length / 2)];
    } else if (g?.type === 'MultiLineString' && g.coordinates?.[0]?.length) {
      geometry = g.coordinates[0].slice(0, 60);
      coords = geometry[Math.floor(geometry.length / 2)];
    }
    if (!coords || !inBbox(coords)) continue;
    out.push({
      id: `apiic:${layerName}:${f.id || out.length}`,
      name: String(p.SUB_STATIO || p.LINE_NAME || p.NAME || layerName).trim(),
      kind: isSub ? 'substation' : 'line',
      operator: `APIIC public GIS / ${layerName}`,
      voltage_kv: voltagesKv.length ? Math.max(...voltagesKv) : null,
      voltages_kv: voltagesKv,
      voltage_inferred: false,
      coords: [+coords[0].toFixed(6), +coords[1].toFixed(6)],
      ...(geometry ? { geometry } : {}),
      source: sourceUrl,
      sourceDate: p.UPDATED_DATETIME || p.MODIFIED_DATE || fetchedAt,
    });
  }
  return out;
}

export function tilePowerAssets(assets = [], tiles = tilesInBbox(APTG_BBOX), fetchedAt = new Date().toISOString()) {
  const map = new Map(tiles.map(t => [t.id, { tileId: t.id, bounds: t.bounds, fetchedAt, substations: [], lines: [] }]));
  for (const a of assets) {
    const id = tileId(a.coords[0], a.coords[1]);
    const bucket = map.get(id);
    if (!bucket) continue;
    if (a.kind === 'substation' || a.kind === 'plant') bucket.substations.push(a);
    else bucket.lines.push(a);
  }
  return new Map([...map].filter(([, v]) => v.substations.length || v.lines.length));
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

export async function fetchPowerAssets({ seedLocal = false, fetchImpl = fetch, tiles = tilesInBbox(APTG_BBOX) } = {}) {
  const fetchedAt = new Date().toISOString();
  if (seedLocal) {
    return {
      tileMap: new Map(),
      records: 0,
      tilesWritten: 0,
      status: 'partial',
      notes: 'Monthly power assets dataset requires live Overpass + APIIC GIS fetch (npm run data:monthly)',
      sourceUrl: APIIC_WFS_URL,
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'power_assets'),
    };
  }

  const boxes = chunkBbox(APTG_BBOX, 2.0);
  const osmResults = await withConcurrency(boxes.map((box, idx) => async () => {
    const [w, s, e, n] = box;
    const q = `[out:json][timeout:40];(nwr(${s},${w},${n},${e})[power~"^(substation|plant)$"];way(${s},${w},${n},${e})[power~"^(line|minor_line|cable)$"];);out center geom;`;
    let err;
    for (let i = 0; i < 2; i++) {
      const url = OVERPASS_MIRRORS[(idx + i) % OVERPASS_MIRRORS.length];
      try {
        const r = await fetchWithRetry(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { accept: 'application/json' } }, { timeoutMs: 30000, retries: 0, fetchImpl });
        const d = await r.json();
        if (d.remark || !Array.isArray(d.elements)) throw new Error(d.remark || 'Malformed Overpass JSON');
        return parsePowerAssetsOverpass(d.elements, fetchedAt);
      } catch (ex) { err = ex; }
    }
    throw err;
  }), 2);

  const govResults = await withConcurrency(APIIC_POWER_LAYERS.map(layer => async () => {
    const q = new URLSearchParams({
      service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: `apiic:${layer}`,
      outputFormat: 'application/json', srsName: 'EPSG:4326', bbox: `${APTG_BBOX.join(',')},EPSG:4326`, count: '2000',
    });
    const r = await fetchWithRetry(`${APIIC_WFS_URL}?${q}`, {}, { timeoutMs: 15000, retries: 0, fetchImpl });
    const d = await r.json();
    if (d.type !== 'FeatureCollection' || !Array.isArray(d.features)) throw new Error(`APIIC ${layer} schema error`);
    return parseGovernmentPowerFeatures(d.features, layer, APIIC_WFS_URL, fetchedAt);
  }), 2);

  const allAssets = [
    ...osmResults.flatMap(r => r.status === 'fulfilled' ? r.value : []),
    ...govResults.flatMap(r => r.status === 'fulfilled' ? r.value : []),
  ];
  const osmFailed = osmResults.filter(r => r.status === 'rejected').length;
  const govFailed = govResults.filter(r => r.status === 'rejected').length;
  const tileMap = tilePowerAssets(allAssets, tiles, fetchedAt);

  return {
    tileMap,
    records: allAssets.length,
    tilesWritten: tileMap.size,
    status: allAssets.length === 0 ? 'stale' : (osmFailed > 0 || govFailed > 0) ? 'partial' : 'ok',
    notes: [osmFailed ? `${osmFailed}/${boxes.length} Overpass tiles failed` : '', govFailed ? `${govFailed}/${APIIC_POWER_LAYERS.length} APIIC layers unavailable` : ''].filter(Boolean).join('; '),
    sourceUrl: APIIC_WFS_URL,
    fetchedAt,
    gridDir: path.join(GRIDS_DIR, 'power_assets'),
  };
}
