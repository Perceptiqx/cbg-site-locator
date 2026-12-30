// Public CGD station parsers & multi-operator merge for Megha, BGL, Torrent, MNGL, AGP.
import { MEGHA_URL, meghaLayer } from './refresh-data.js';

export const CGD_OPERATOR_SOURCES = {
  megha: { operator: 'Megha City Gas', url: MEGHA_URL, licence: 'Public ArcGIS REST view' },
  bgl: { operator: 'Bhagyanagar Gas', url: 'https://engage.bglgas.com/FrontPage.aspx?pid=2', licence: 'Public station directory' },
  torrent: { operator: 'Torrent Gas', url: 'https://torrentgas.com/User/Info/BusinessAreas', licence: 'Public station directory' },
  mngl: { operator: 'MNGL', url: 'https://mngl.in/cng/cylinders-filling-stations', licence: 'Public station directory' },
  agp: { operator: 'AGP City Gas', url: 'https://www.agppratham.com/', licence: 'Public website / press disclosures' },
};

const GA_CODE_BY_NAME = {
  cgd_krishna: '5.06', cgd_khammam: '9.68', cgd_nalgonda: '9.73',
  cgd_rangareddy: '9.72', cgd_warangal: '9.70', cgd_mahabubnagar: '11.55',
};

const clean = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();
const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
const validCoord = (lon, lat) => Number.isFinite(lon) && Number.isFinite(lat) && lon >= 66 && lon <= 99 && lat >= 5 && lat <= 38;
const gaCodeOf = (rawGa, explicitCode) => {
  if (explicitCode && /^\d+(?:\.\d+)?$/.test(String(explicitCode).trim())) return String(explicitCode).trim();
  const low = String(rawGa || '').toLowerCase();
  if (GA_CODE_BY_NAME[low]) return GA_CODE_BY_NAME[low];
  const m = String(rawGa || '').match(/\b(\d+\.\d+)\b/);
  return m ? m[1] : '';
};

export function inferStationType(rawType, layerHint = null) {
  const t = String(rawType || '').toLowerCase().trim();
  if (layerHint === 3 || layerHint === 4 || /\bcgs\b|city\s*gate/.test(t)) return 'CGS';
  if (layerHint === 1 || layerHint === 2 || /mother|\blcng\b|\bms\b/.test(t)) return 'mother';
  if (/\bdbs\b|daughter|booster/.test(t) || t === '2') return 'DBS';
  return 'CNG';
}

export function normalizeCgdStation(row, defaults = {}) {
  const coords = Array.isArray(row.coords) ? row.coords : Array.isArray(row.coordinates) ? row.coordinates
    : (num(row.lon ?? row.lng ?? row.longitude) != null && num(row.lat ?? row.latitude) != null ? [+num(row.lon ?? row.lng ?? row.longitude), +num(row.lat ?? row.latitude)] : null);
  if (!coords || !validCoord(coords[0], coords[1])) return null;
  const status = clean(row.status || defaults.status || 'Unknown');
  const stage = clean(row.stage || (/operational/i.test(status) ? 'Operational' : /wip|construction/i.test(status) ? 'Under construction' : /proposed|planned/i.test(status) ? 'Proposed' : 'Unknown'));
  const ga = clean(row.ga || defaults.ga || '');
  const gaCode = gaCodeOf(ga, row.gaCode ?? row.ga_code ?? defaults.gaCode);
  return {
    id: clean(row.id || `${defaults.idPrefix || 'cgd'}-${coords[0].toFixed(4)}-${coords[1].toFixed(4)}`),
    name: clean(row.name || defaults.name || 'CGD station'),
    operator: clean(row.operator || defaults.operator || 'Unknown operator'),
    ga,
    gaCode,
    type: inferStationType(row.type || row.station_type || defaults.type),
    status,
    stage,
    coords: [+coords[0].toFixed(6), +coords[1].toFixed(6)],
    precision: clean(row.precision || defaults.precision || 'Operator locator'),
    source: row.source || defaults.source || '',
    sourceDate: row.sourceDate || row.source_date || defaults.sourceDate || null,
  };
}

export function parseMeghaStations(rows, layer, sourceDate = new Date().toISOString()) {
  const normRows = (Array.isArray(rows) ? rows : []).map(r => (r && typeof r === 'object' && 'attributes' in r ? r : { attributes: r }));
  const adapted = meghaLayer(normRows, layer);
  return adapted.features.map(f => {
    const p = f.properties || {};
    const type = inferStationType(layer === 0 ? (p.station_type === '2' ? 'DBS' : 'CNG') : adapted.id, layer);
    return normalizeCgdStation({
      id: p.id, name: p.name, operator: p.operator || 'Megha City Gas',
      ga: p.ga, gaCode: p.ga_code, type, status: p.status, stage: p.stage,
      coords: f.geometry?.coordinates, precision: p.precision || 'Operator GIS',
      source: p.source || MEGHA_URL, sourceDate: p.source_date || sourceDate,
    });
  }).filter(Boolean);
}

const extractCoordsFromText = str => {
  const s = String(str || '');
  const m = s.match(/(?:@|[?&]q=|[?&]query=|ll=)(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i)
    || s.match(/"lat(?:itude)?"\s*:\s*(-?\d{1,2}\.\d+)[^}]*"l(?:on|ng|ongitude)"\s*:\s*(-?\d{1,3}\.\d+)/i);
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return validCoord(lon, lat) ? [lon, lat] : null;
};

export function parseBglHtml(html, { pid = 2, sourceUrl = CGD_OPERATOR_SOURCES.bgl.url, sourceDate = null } = {}) {
  const gaByPid = { 2: ['Hyderabad GA', '4.01'], 3: ['Vijayawada GA', '5.06'], 4: ['Kakinada GA', '4.05'] };
  const [ga, gaCode] = gaByPid[pid] || ['Bhagyanagar Gas GA', ''];
  const stations = [];
  const rowMatches = String(html || '').match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
  rowMatches.forEach((tr, i) => {
    const cells = (tr.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(clean);
    if (cells.length < 2 || /station\s*name|sr\.?\s*no|sl\.?\s*no/i.test(cells.join(' '))) return;
    const coords = extractCoordsFromText(tr);
    if (!coords) return;
    const name = cells.find(c => c.length > 3 && !/^\d+$/.test(c)) || `BGL Station ${i + 1}`;
    const textAll = cells.join(' ');
    stations.push(normalizeCgdStation({
      id: `bgl-${pid}-${i}`, name, operator: 'Bhagyanagar Gas', ga, gaCode,
      type: /mother/i.test(textAll) ? 'mother' : /cgs/i.test(textAll) ? 'CGS' : /dbs/i.test(textAll) ? 'DBS' : 'CNG',
      status: /wip|construction|upcoming/i.test(textAll) ? 'Under construction' : 'Operational',
      coords, precision: 'Operator locator (BGL)', source: sourceUrl, sourceDate,
    }));
  });
  return stations.filter(Boolean);
}

export function parseTorrentHtml(html, { sourceUrl = CGD_OPERATOR_SOURCES.torrent.url, sourceDate = null } = {}) {
  const stations = [];
  const raw = String(html || '');
  const jsonBlocks = raw.match(/\[\s*\{[\s\S]*?\}\s*\]/g) || [];
  for (const blk of jsonBlocks) {
    try {
      const arr = JSON.parse(blk);
      if (!Array.isArray(arr)) continue;
      arr.forEach((item, i) => {
        const lat = num(item.lat ?? item.latitude ?? item.Latitude), lon = num(item.lng ?? item.lon ?? item.longitude ?? item.Longitude);
        if (!validCoord(lon, lat)) return;
        stations.push(normalizeCgdStation({
          id: `torrent-${item.id ?? i}`, name: item.name || item.station_name || item.title || `Torrent station ${i + 1}`,
          operator: 'Torrent Gas', ga: item.ga || item.ga_name || item.city || '', gaCode: item.gaCode || item.ga_code || '',
          type: item.type || item.station_type || 'CNG', status: item.status || 'Operational',
          coords: [lon, lat], precision: 'Operator locator (Torrent)', source: sourceUrl, sourceDate,
        }));
      });
    } catch { /* ignore non-JSON blocks */ }
  }
  const optMatches = raw.match(/<option\b[^>]*data-lat="([^"]+)"[^>]*data-(?:lng|lon)="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi) || [];
  optMatches.forEach((opt, i) => {
    const m = /data-lat="([^"]+)"[^>]*data-(?:lng|lon)="([^"]+)"[^>]*>([\s\S]*?)<\/option>/i.exec(opt);
    if (!m) return;
    const lat = Number(m[1]), lon = Number(m[2]);
    if (!validCoord(lon, lat)) return;
    stations.push(normalizeCgdStation({
      id: `torrent-opt-${i}`, name: clean(m[3]) || `Torrent station ${i + 1}`, operator: 'Torrent Gas',
      ga: 'Torrent GA', type: 'CNG', status: 'Operational', coords: [lon, lat],
      precision: 'Operator locator (Torrent)', source: sourceUrl, sourceDate,
    }));
  });
  return stations.filter(Boolean);
}

export function parseMnglHtml(html, { sourceUrl = CGD_OPERATOR_SOURCES.mngl.url, sourceDate = null } = {}) {
  const stations = [];
  const raw = String(html || '');
  const linkBlocks = raw.match(/<(?:tr|li|div|article)\b[^>]*>[\s\S]*?(?:maps\.google|goo\.gl\/maps|google\.com\/maps)[\s\S]*?<\/(?:tr|li|div|article)>/gi) || [];
  const chunks = linkBlocks.length ? linkBlocks : raw.split(/<\/tr>|<\/li>/i);
  chunks.forEach((chunk, i) => {
    const coords = extractCoordsFromText(chunk);
    if (!coords) return;
    const titleMatch = chunk.match(/<(?:b|strong|h[2-5]|td)[^>]*>([\s\S]*?)<\/(?:b|strong|h[2-5]|td)>/i);
    const name = clean(titleMatch?.[1] || chunk).slice(0, 120) || `MNGL station ${i + 1}`;
    const isAptg = /nizamabad|kamareddy|adilabad|nirmal|mancherial|asifabad|telangana|andhra/i.test(chunk) || (coords[0] >= 76.5 && coords[0] <= 85.0 && coords[1] >= 12.5 && coords[1] <= 20.0);
    if (!isAptg) return;
    stations.push(normalizeCgdStation({
      id: `mngl-${i}`, name, operator: 'MNGL', ga: /nizamabad/i.test(chunk) ? 'Nizamabad GA' : '',
      type: /mother/i.test(chunk) ? 'mother' : /dbs/i.test(chunk) ? 'DBS' : 'CNG',
      status: /upcoming|wip|under/i.test(chunk) ? 'Under construction' : 'Operational',
      coords, precision: 'Operator map pin (MNGL)', source: sourceUrl, sourceDate,
    }));
  });
  return stations.filter(Boolean);
}

export function parseAgpData(input, { sourceUrl = CGD_OPERATOR_SOURCES.agp.url, sourceDate = null } = {}) {
  let arr = [];
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { return parseTorrentHtml(input, { sourceUrl, sourceDate }).map(s => ({ ...s, operator: 'AGP City Gas', precision: 'Operator locator (AGP)' })); }
  }
  arr = Array.isArray(input) ? input : Array.isArray(input?.stations) ? input.stations : Array.isArray(input?.features) ? input.features : Array.isArray(input?.data) ? input.data : [];
  return arr.map((item, i) => {
    const p = item.properties || item;
    const coords = item.geometry?.coordinates || [num(p.lon ?? p.lng ?? p.longitude), num(p.lat ?? p.latitude)];
    return normalizeCgdStation({
      id: p.id || `agp-${i}`, name: p.name || p.stationName || p.ro_name || `AGP station ${i + 1}`,
      operator: 'AGP City Gas', ga: p.ga || p.gaName || p.district || '', gaCode: p.gaCode || p.ga_code || '',
      type: p.type || p.stationType || 'CNG', status: p.status || 'Operational',
      coords, precision: 'Operator locator (AGP)', source: sourceUrl, sourceDate,
    });
  }).filter(Boolean);
}

export function stationsFromGeoJson(fc, fallbackType = 'CNG', sourceDate = null) {
  return (fc?.features || []).map(f => {
    const p = f?.properties || {};
    return normalizeCgdStation({
      id: p.id, name: p.name, operator: p.operator || 'CGD Operator', ga: p.ga || '', gaCode: p.ga_code || '',
      type: inferStationType(p.type || p.station_type || fallbackType), status: p.status || p.stage || 'Unknown',
      stage: p.stage, coords: f?.geometry?.coordinates, precision: p.precision || 'Bundled station snapshot',
      source: p.source || '', sourceDate: p.source_date || sourceDate,
    });
  }).filter(Boolean);
}

export function mergeCgdStations(liveByOperator = {}, fallbackRecords = []) {
  const byOp = new Map();
  for (const r of fallbackRecords) {
    if (!r?.operator) continue;
    if (!byOp.has(r.operator)) byOp.set(r.operator, []);
    byOp.get(r.operator).push(r);
  }
  const operatorStatus = {};
  const finalRecords = [];
  const liveOps = new Set(Object.keys(liveByOperator));
  for (const [op, res] of Object.entries(liveByOperator)) {
    const rows = Array.isArray(res?.records) ? res.records.filter(Boolean) : [];
    if (rows.length > 0 && res.ok !== false) {
      finalRecords.push(...rows);
      operatorStatus[op] = { status: 'ok', records: rows.length, fallbackUsed: false, error: null, url: res.url || '' };
    } else {
      const fb = byOp.get(op) || [];
      finalRecords.push(...fb);
      operatorStatus[op] = { status: fb.length ? 'fallback' : 'failed', records: fb.length, fallbackUsed: true, error: res?.error || 'No machine-readable live records', url: res?.url || '' };
    }
  }
  for (const [op, rows] of byOp) {
    if (liveOps.has(op)) continue;
    finalRecords.push(...rows);
    operatorStatus[op] = { status: 'fallback', records: rows.length, fallbackUsed: true, error: 'Curated reference snapshot', url: '' };
  }
  const deduped = [...new Map(finalRecords.map(r => [`${r.operator}|${r.id}|${r.coords[0].toFixed(4)},${r.coords[1].toFixed(4)}`, r])).values()];
  const hasFallback = Object.values(operatorStatus).some(s => s.fallbackUsed);
  return { records: deduped, operatorStatus, status: deduped.length === 0 ? 'stale' : hasFallback ? 'partial' : 'ok' };
}
