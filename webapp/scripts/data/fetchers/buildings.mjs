// Dataset 5 (heavy, quarterly): Google Open Buildings v3 250 m count + footprint grid, GHSL COG fallback.
import path from 'node:path';
import zlib from 'node:zlib';
import { APTG_BBOX, GRIDS_DIR, GRID_CELL_M, LIB_GLOBALS, tileId, tilesInBbox, cellCoord, inBbox, gridShapeForTile } from '../lib/config.mjs';
import { fetchWithRetry, withConcurrency } from '../lib/io.mjs';

export const OPEN_BUILDINGS_INDEX_URL = 'https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/index.json';
export const OPEN_BUILDINGS_PREFIX = 'https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/';
export const GHSL_COG_URL = 'https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_S_GLOBE_R2023A/GHS_BUILT_S_E2025_GLOBE_R2023A_4326_3ss/V1-0/GHS_BUILT_S_E2025_GLOBE_R2023A_4326_3ss_V1_0.tif';
const DEFAULT_MIN_CONFIDENCE = LIB_GLOBALS.buildings_min_confidence.value;

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseOpenBuildingsRows(csvText, minConfidence = DEFAULT_MIN_CONFIDENCE) {
  const lines = String(csvText || '').split(/\r?\n/).filter(l => l.trim().length > 0);
  if (!lines.length) return [];
  const header = parseCsvLine(lines[0]).map(h => h.trim().toLowerCase());
  const iLat = header.indexOf('latitude');
  const iLon = header.indexOf('longitude');
  const iArea = header.indexOf('area_in_meters');
  const iConf = header.indexOf('confidence');
  if (iLat < 0 || iLon < 0 || iConf < 0) throw new Error('Open Buildings CSV missing latitude/longitude/confidence columns');

  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const lat = Number(cols[iLat]);
    const lon = Number(cols[iLon]);
    const conf = Number(cols[iConf]);
    const areaM2 = iArea >= 0 ? Number(cols[iArea]) : 0;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(conf)) continue;
    if (conf < minConfidence) continue;
    if (!inBbox([lon, lat])) continue;
    out.push({ lat, lon, areaM2: Number.isFinite(areaM2) && areaM2 >= 0 ? areaM2 : 0, confidence: conf });
  }
  return out;
}

export function aggregateBuildings250m(buildings, bounds, cellM = GRID_CELL_M.fine) {
  const shape = gridShapeForTile(bounds, cellM);
  const buckets = new Map();
  for (const b of buildings || []) {
    const cell = cellCoord(bounds, b.lon, b.lat, cellM);
    if (!cell) continue;
    let cur = buckets.get(cell.idx);
    if (!cur) {
      cur = { idx: cell.idx, lon: cell.lon, lat: cell.lat, count: 0, footprintAreaM2: 0 };
      buckets.set(cell.idx, cur);
    }
    cur.count += 1;
    cur.footprintAreaM2 += b.areaM2 || 0;
  }
  const cells = [...buckets.values()].map(c => ({
    idx: c.idx,
    lon: c.lon,
    lat: c.lat,
    count: c.count,
    footprintAreaM2: +c.footprintAreaM2.toFixed(1),
    footprintShare: +Math.min(1, c.footprintAreaM2 / shape.cellAreaM2).toFixed(4),
  }));
  return { shape, cells };
}

export function tileBuildings(buildings, tiles = tilesInBbox(APTG_BBOX), { source = 'Google Open Buildings v3', fetchedAt = new Date().toISOString(), cellM = GRID_CELL_M.fine } = {}) {
  const byTile = new Map();
  for (const b of buildings || []) {
    const id = tileId(b.lon, b.lat);
    if (!byTile.has(id)) byTile.set(id, []);
    byTile.get(id).push(b);
  }
  const tileMap = new Map();
  for (const t of tiles) {
    const list = byTile.get(t.id);
    if (!list?.length) continue;
    const agg = aggregateBuildings250m(list, t.bounds, cellM);
    tileMap.set(t.id, {
      tileId: t.id,
      bounds: t.bounds,
      source,
      cellM,
      fetchedAt,
      shape: agg.shape,
      cells: agg.cells,
    });
  }
  return tileMap;
}

export function parseGhslWindow(rasterGrid, bounds, cellM = GRID_CELL_M.fine) {
  if (!rasterGrid || !Array.isArray(rasterGrid.data)) return { shape: gridShapeForTile(bounds, cellM), cells: [] };
  const shape = gridShapeForTile(bounds, cellM);
  const buckets = new Map();
  for (let y = 0; y < rasterGrid.H; y++) {
    const lat = rasterGrid.n - (y + 0.5) * rasterGrid.resY;
    for (let x = 0; x < rasterGrid.W; x++) {
      const val = rasterGrid.data[y * rasterGrid.W + x];
      if (!Number.isFinite(val) || val <= 0) continue;
      const lon = rasterGrid.w + (x + 0.5) * rasterGrid.res;
      const cell = cellCoord(bounds, lon, lat, cellM);
      if (!cell) continue;
      const share = Math.min(1, val > 1 ? val / 10000 : val);
      let cur = buckets.get(cell.idx);
      if (!cur) {
        cur = { idx: cell.idx, lon: cell.lon, lat: cell.lat, sumShare: 0, n: 0 };
        buckets.set(cell.idx, cur);
      }
      cur.sumShare += share;
      cur.n += 1;
    }
  }
  const cells = [...buckets.values()].filter(c => c.n > 0).map(c => ({
    idx: c.idx,
    lon: c.lon,
    lat: c.lat,
    count: null,
    footprintAreaM2: +((c.sumShare / c.n) * shape.cellAreaM2).toFixed(1),
    footprintShare: +(c.sumShare / c.n).toFixed(4),
  }));
  return { shape, cells };
}

// Known S2 level-4 cell tokens intersecting AP+TG (76.5-85.0E, 12.5-20.0N).
export const APTG_OPEN_BUILDINGS_TILES = ['3a3', '3a5', '3a7', '3b9', '3bb', '3bd', '3bc', '3a1', '3b1', '3b3', '3cb'];

async function readGhslFallback(tiles, fetchedAt) {
  const { fromUrl } = await import('geotiff');
  const tiff = await fromUrl(GHSL_COG_URL);
  const img = await tiff.getImage(0);
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution();
  const resX = rx, resY = Math.abs(ry);
  const W0 = img.getWidth(), H0 = img.getHeight();
  const tileMap = new Map();
  let totalCells = 0;

  await withConcurrency(tiles.map(t => async () => {
    const [w, s, e, n] = t.bounds;
    const x0 = Math.max(0, Math.floor((w - ox) / resX)), x1 = Math.min(W0, Math.ceil((e - ox) / resX));
    const y0 = Math.max(0, Math.floor((oy - n) / resY)), y1 = Math.min(H0, Math.ceil((oy - s) / resY));
    if (x1 <= x0 || y1 <= y0) return;
    const [raw] = await img.readRasters({ window: [x0, y0, x1, y1] });
    const agg = parseGhslWindow({ w: ox + x0 * resX, n: oy - y0 * resY, res: resX, resY, W: x1 - x0, H: y1 - y0, data: Array.from(raw) }, t.bounds);
    if (agg.cells.length) {
      totalCells += agg.cells.length;
      tileMap.set(t.id, { tileId: t.id, bounds: t.bounds, source: 'GHSL JRC built-up COG fallback', cellM: GRID_CELL_M.fine, fetchedAt, ...agg });
    }
  }), 2);

  return { tileMap, totalCells };
}

export async function fetchBuildings({ seedLocal = false, fetchImpl = fetch, tiles = tilesInBbox(APTG_BBOX), minConfidence = DEFAULT_MIN_CONFIDENCE } = {}) {
  const fetchedAt = new Date().toISOString();
  if (seedLocal) {
    return {
      tileMap: new Map(),
      records: 0,
      tilesWritten: 0,
      status: 'partial',
      notes: 'Heavy quarterly dataset: run npm run data:heavy locally to fetch Google Open Buildings v3 / GHSL COG',
      sourceUrl: 'https://sites.research.google/open-buildings/',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'buildings'),
    };
  }

  try {
    const allBuildings = [];
    const results = await withConcurrency(APTG_OPEN_BUILDINGS_TILES.map(token => async () => {
      const url = `${OPEN_BUILDINGS_PREFIX}${token}_buildings.csv.gz`;
      const r = await fetchWithRetry(url, {}, { timeoutMs: 120000, retries: 1, fetchImpl });
      const buf = Buffer.from(await r.arrayBuffer());
      const csv = zlib.gunzipSync(buf).toString('utf8');
      return parseOpenBuildingsRows(csv, minConfidence);
    }), 2);

    let okCount = 0;
    for (const res of results) {
      if (res.status === 'fulfilled') {
        okCount++;
        allBuildings.push(...res.value);
      }
    }
    if (okCount === 0) throw new Error('No Open Buildings S2 tiles fetched');
    const tileMap = tileBuildings(allBuildings, tiles, { fetchedAt });
    const cellRecords = [...tileMap.values()].reduce((s, t) => s + t.cells.length, 0);
    return {
      tileMap,
      records: cellRecords,
      tilesWritten: tileMap.size,
      status: okCount < APTG_OPEN_BUILDINGS_TILES.length ? 'partial' : 'ok',
      notes: `Google Open Buildings v3 (confidence >= ${minConfidence}): ${allBuildings.length} buildings aggregated into ${cellRecords} 250 m cells`,
      sourceUrl: 'https://sites.research.google/open-buildings/',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'buildings'),
    };
  } catch (e) {
    try {
      const ghsl = await readGhslFallback(tiles, fetchedAt);
      return {
        tileMap: ghsl.tileMap,
        records: ghsl.totalCells,
        tilesWritten: ghsl.tileMap.size,
        status: ghsl.totalCells > 0 ? 'partial' : 'stale',
        notes: `Open Buildings unavailable (${e.message}); used GHSL JRC built-up COG fallback`,
        sourceUrl: GHSL_COG_URL,
        fetchedAt,
        gridDir: path.join(GRIDS_DIR, 'buildings'),
      };
    } catch (e2) {
      return {
        tileMap: new Map(),
        records: 0,
        tilesWritten: 0,
        status: 'stale',
        notes: `Both Open Buildings (${e.message}) and GHSL fallback (${e2.message}) failed`,
        sourceUrl: 'https://sites.research.google/open-buildings/',
        fetchedAt,
        gridDir: path.join(GRIDS_DIR, 'buildings'),
      };
    }
  }
}
