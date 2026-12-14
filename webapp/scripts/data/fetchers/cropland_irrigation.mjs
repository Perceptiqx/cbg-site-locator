// Dataset 6 (heavy, quarterly): ESA WorldCover 250 m cropland + MODIS MOD13Q1 250 m kharif/rabi NDVI -> 1 km irrigated proxy.
import path from 'node:path';
import { APTG_BBOX, GRIDS_DIR, GRID_CELL_M, LIB_GLOBALS, tilesInBbox, cellCoord, gridShapeForTile } from '../lib/config.mjs';
import { fetchWithRetry, withConcurrency } from '../lib/io.mjs';

export const PC_STAC_SEARCH = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
export const PC_MODIS_SAS = 'https://planetarycomputer.microsoft.com/api/sas/v1/token/modis-13Q1-061';
export const WORLDCOVER_BASE = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map';
const NDVI_THRESHOLD = LIB_GLOBALS.cropland_ndvi_threshold.value;
const MODIS_SCALE = 0.0001; // MODIS MOD13Q1 NDVI scale factor

const monthOfIso = dateStr => Number(String(dateStr || '').slice(5, 7));

export function computeSeasonalNdvi(samples = [], threshold = NDVI_THRESHOLD) {
  let kharifPeak = null;
  let rabiPeak = null;
  for (const s of samples) {
    const m = Number.isInteger(s.month) ? s.month : monthOfIso(s.date);
    const v = Number(s.ndvi);
    if (!Number.isFinite(v) || v < -0.2 || v > 1.0) continue;
    if (m >= 8 && m <= 10) {
      if (kharifPeak == null || v > kharifPeak) kharifPeak = +v.toFixed(4);
    } else if (m === 12 || (m >= 1 && m <= 3)) {
      if (rabiPeak == null || v > rabiPeak) rabiPeak = +v.toFixed(4);
    }
  }
  const doubleCropped = kharifPeak != null && rabiPeak != null && kharifPeak > threshold && rabiPeak > threshold;
  return { kharifPeak, rabiPeak, doubleCropped };
}

export function aggregateCropland250m(wcGrid, ndviSeriesByCell, bounds, threshold = NDVI_THRESHOLD) {
  const fineShape = gridShapeForTile(bounds, GRID_CELL_M.fine);
  const fineMap = new Map();

  if (wcGrid && Array.isArray(wcGrid.data)) {
    for (let y = 0; y < wcGrid.H; y++) {
      const lat = wcGrid.n - (y + 0.5) * wcGrid.resY;
      for (let x = 0; x < wcGrid.W; x++) {
        const cls = wcGrid.data[y * wcGrid.W + x];
        if (!cls) continue;
        const lon = wcGrid.w + (x + 0.5) * wcGrid.res;
        const c = cellCoord(bounds, lon, lat, GRID_CELL_M.fine);
        if (!c) continue;
        let row = fineMap.get(c.idx);
        if (!row) {
          row = { idx: c.idx, lon: c.lon, lat: c.lat, totalPx: 0, cropPx: 0, waterPx: 0, treePx: 0, builtPx: 0 };
          fineMap.set(c.idx, row);
        }
        row.totalPx += 1;
        if (cls === 40) row.cropPx += 1;
        else if (cls === 80) row.waterPx += 1;
        else if (cls === 10) row.treePx += 1;
        else if (cls === 50) row.builtPx += 1;
      }
    }
  }

  for (const [idx, samples] of Object.entries(ndviSeriesByCell || {})) {
    const k = Number(idx);
    if (!fineMap.has(k)) {
      const col = k % fineShape.cols;
      const row = Math.floor(k / fineShape.cols);
      const lon = +(bounds[0] + (col + 0.5) * fineShape.dLon).toFixed(6);
      const lat = +(bounds[3] - (row + 0.5) * fineShape.dLat).toFixed(6);
      fineMap.set(k, { idx: k, lon, lat, totalPx: 0, cropPx: 0, waterPx: 0, treePx: 0, builtPx: 0 });
    }
    const cell = fineMap.get(k);
    const seasonal = computeSeasonalNdvi(samples, threshold);
    Object.assign(cell, seasonal);
  }

  const cells250m = [...fineMap.values()].map(c => {
    const croplandShare = c.totalPx > 0 ? +(c.cropPx / c.totalPx).toFixed(4) : (c.croplandShare ?? 0);
    return {
      idx: c.idx,
      lon: c.lon,
      lat: c.lat,
      croplandShare,
      waterShare: c.totalPx > 0 ? +(c.waterPx / c.totalPx).toFixed(4) : 0,
      treeShare: c.totalPx > 0 ? +(c.treePx / c.totalPx).toFixed(4) : 0,
      builtShare: c.totalPx > 0 ? +(c.builtPx / c.totalPx).toFixed(4) : 0,
      kharifPeak: c.kharifPeak ?? null,
      rabiPeak: c.rabiPeak ?? null,
      doubleCropped: Boolean(c.doubleCropped),
    };
  });

  return { fineShape, cells250m };
}

export function aggregateIrrigation1km(cells250m = [], bounds) {
  const coarseShape = gridShapeForTile(bounds, GRID_CELL_M.coarse);
  const buckets = new Map();
  for (const c of cells250m) {
    const coarse = cellCoord(bounds, c.lon, c.lat, GRID_CELL_M.coarse);
    if (!coarse) continue;
    let cur = buckets.get(coarse.idx);
    if (!cur) {
      cur = { idx: coarse.idx, lon: coarse.lon, lat: coarse.lat, cropWeight: 0, doubleWeight: 0, sumCropShare: 0, n: 0 };
      buckets.set(coarse.idx, cur);
    }
    const crop = Number(c.croplandShare) || 0;
    cur.sumCropShare += crop;
    cur.cropWeight += crop;
    if (c.doubleCropped) cur.doubleWeight += (crop > 0 ? crop : 1);
    cur.n += 1;
  }
  const cells1km = [...buckets.values()].map(b => {
    const croplandShare = b.n > 0 ? +(b.sumCropShare / b.n).toFixed(4) : 0;
    const denom = b.cropWeight > 0 ? b.cropWeight : b.n;
    const irrigatedProxy = denom > 0 ? +Math.min(1, b.doubleWeight / denom).toFixed(4) : 0;
    return {
      idx: b.idx,
      lon: b.lon,
      lat: b.lat,
      croplandShare,
      irrigatedProxy,
      cells250m: b.n,
    };
  });
  return { coarseShape, cells1km };
}

export function buildCroplandIrrigationTile(wcGrid, ndviSeriesByCell, tile, { fetchedAt = new Date().toISOString(), threshold = NDVI_THRESHOLD } = {}) {
  const { fineShape, cells250m } = aggregateCropland250m(wcGrid, ndviSeriesByCell, tile.bounds, threshold);
  const { coarseShape, cells1km } = aggregateIrrigation1km(cells250m, tile.bounds);
  return {
    tileId: tile.id,
    bounds: tile.bounds,
    fetchedAt,
    threshold,
    fineCellM: GRID_CELL_M.fine,
    coarseCellM: GRID_CELL_M.coarse,
    fineShape,
    coarseShape,
    cells250m,
    cells1km,
  };
}

function worldCoverHref(lon, lat) {
  const y = Math.floor(lat / 3) * 3;
  const x = Math.floor(lon / 3) * 3;
  const id = `${y >= 0 ? 'N' : 'S'}${String(Math.abs(y)).padStart(2, '0')}${x >= 0 ? 'E' : 'W'}${String(Math.abs(x)).padStart(3, '0')}`;
  return `${WORLDCOVER_BASE}/ESA_WorldCover_10m_2021_v200_${id}_Map.tif`;
}

export async function fetchCroplandIrrigation({ seedLocal = false, fetchImpl = fetch, tiles = tilesInBbox(APTG_BBOX) } = {}) {
  const fetchedAt = new Date().toISOString();
  if (seedLocal) {
    return {
      tileMap: new Map(),
      records: 0,
      tilesWritten: 0,
      status: 'partial',
      notes: 'Heavy quarterly dataset: run npm run data:heavy locally to fetch ESA WorldCover + MODIS MOD13Q1 NDVI',
      sourceUrl: 'https://planetarycomputer.microsoft.com/dataset/modis-13Q1-061',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'cropland_irrigation'),
    };
  }

  try {
    const { fromUrl } = await import('geotiff');
    const end = new Date();
    const start = new Date(end.getTime() - 730 * 864e5);
    const datetime = `${start.toISOString().slice(0, 10)}/${end.toISOString().slice(0, 10)}`;

    const sasRes = await fetchWithRetry(PC_MODIS_SAS, {}, { timeoutMs: 15000, retries: 1, fetchImpl });
    const sasJson = await sasRes.json();
    const token = sasJson?.token || '';

    const stacRes = await fetchWithRetry(PC_STAC_SEARCH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ collections: ['modis-13Q1-061'], bbox: APTG_BBOX, datetime, limit: 150 }),
    }, { timeoutMs: 25000, retries: 1, fetchImpl });
    const stac = await stacRes.json();
    const modisItems = Array.isArray(stac?.features) ? stac.features : [];

    const wcCache = new Map();
    const getWc = async href => {
      if (!wcCache.has(href)) wcCache.set(href, await fromUrl(href));
      return wcCache.get(href);
    };

    const tileMap = new Map();
    const results = await withConcurrency(tiles.map(tile => async () => {
      const [w, s, e, n] = tile.bounds;
      const cx = (w + e) / 2, cy = (s + n) / 2;
      const wcTiff = await getWc(worldCoverHref(cx, cy));
      const base = await wcTiff.getImage(0);
      const count = await wcTiff.getImageCount();
      const [bx0, by0, bx1, by1] = base.getBoundingBox();
      let img = base, res = (bx1 - bx0) / base.getWidth();
      for (let i = 1; i < count; i++) {
        const ov = await wcTiff.getImage(i);
        const r = (bx1 - bx0) / ov.getWidth();
        if (r <= 0.0008) { img = ov; res = r; } else break;
      }
      const x0 = Math.max(0, Math.floor((w - bx0) / res)), x1 = Math.min(img.getWidth(), Math.ceil((e - bx0) / res));
      const y0 = Math.max(0, Math.floor((by1 - n) / res)), y1 = Math.min(img.getHeight(), Math.ceil((by1 - s) / res));
      if (x1 <= x0 || y1 <= y0) return null;
      const [raw] = await img.readRasters({ window: [x0, y0, x1, y1], samples: [0] });
      const wcGrid = { w: bx0 + x0 * res, n: by1 - y0 * res, res, resY: res, W: x1 - x0, H: y1 - y0, data: Array.from(raw) };

      const ndviSeriesByCell = {};
      for (const item of modisItems) {
        const href = item?.assets?.['250m_16_days_NDVI']?.href;
        const date = item?.properties?.datetime || item?.properties?.start_datetime || '';
        const month = monthOfIso(date);
        if (!href || !((month >= 8 && month <= 10) || month === 12 || (month >= 1 && month <= 3))) continue;
        try {
          const signedHref = token ? `${href}${href.includes('?') ? '&' : '?'}${token}` : href;
          const mtiff = await fromUrl(signedHref);
          const mimg = await mtiff.getImage(0);
          const [mox, moy] = mimg.getOrigin(), [mrx, mry] = mimg.getResolution();
          const mx0 = Math.max(0, Math.floor((w - mox) / mrx)), mx1 = Math.min(mimg.getWidth(), Math.ceil((e - mox) / mrx));
          const my0 = Math.max(0, Math.floor((moy - n) / Math.abs(mry))), my1 = Math.min(mimg.getHeight(), Math.ceil((moy - s) / Math.abs(mry)));
          if (mx1 <= mx0 || my1 <= my0) continue;
          const [mraw] = await mimg.readRasters({ window: [mx0, my0, mx1, my1] });
          const mw = mx1 - mx0;
          for (let py = 0; py < my1 - my0; py++) {
            const plat = moy - (my0 + py + 0.5) * Math.abs(mry);
            for (let px = 0; px < mw; px++) {
              const rawVal = mraw[py * mw + px];
              if (!Number.isFinite(rawVal) || rawVal < -2000 || rawVal > 10000) continue;
              const plon = mox + (mx0 + px + 0.5) * mrx;
              const c = cellCoord(tile.bounds, plon, plat, GRID_CELL_M.fine);
              if (!c) continue;
              (ndviSeriesByCell[c.idx] ||= []).push({ date: date.slice(0, 10), month, ndvi: rawVal * MODIS_SCALE });
            }
          }
        } catch { /* keep partial MODIS coverage */ }
      }

      const out = buildCroplandIrrigationTile(wcGrid, ndviSeriesByCell, tile, { fetchedAt });
      if (out.cells250m.length || out.cells1km.length) tileMap.set(tile.id, out);
      return out;
    }), 2);

    const failed = results.filter(r => r.status === 'rejected').length;
    const records = [...tileMap.values()].reduce((s, t) => s + t.cells1km.length, 0);
    return {
      tileMap,
      records,
      tilesWritten: tileMap.size,
      status: records === 0 ? 'stale' : (failed > 0 || !modisItems.length) ? 'partial' : 'ok',
      notes: `ESA WorldCover 250 m + ${modisItems.length} MODIS MOD13Q1 scenes (${failed} tile errors)`,
      sourceUrl: 'https://planetarycomputer.microsoft.com/dataset/modis-13Q1-061',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'cropland_irrigation'),
    };
  } catch (e) {
    return {
      tileMap: new Map(),
      records: 0,
      tilesWritten: 0,
      status: 'stale',
      notes: `Cropland/irrigation fetch failed: ${e.message}`,
      sourceUrl: 'https://planetarycomputer.microsoft.com/dataset/modis-13Q1-061',
      fetchedAt,
      gridDir: path.join(GRIDS_DIR, 'cropland_irrigation'),
    };
  }
}
