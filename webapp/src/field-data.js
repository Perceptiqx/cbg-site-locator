/**
 * Prompt C — field data (browser-local). CSV import of farmer plots; signed acres; yield after ≥3 cuts.
 */
import { summariseFieldPlots } from './feedstock-guarantee.js';

const fin = Number.isFinite;
const num = (v, d = null) => (fin(+v) ? +v : d);

const COLS = {
  farmer: ['farmer', 'farmer_name', 'name', 'grower'],
  village: ['village', 'revenue_village'],
  lat: ['lat', 'latitude', 'y'],
  lon: ['lon', 'lng', 'longitude', 'x'],
  acres: ['acres', 'area_acres', 'acre'],
  signedDate: ['signed_date', 'signed', 'contract_date', 'sign_date'],
  plantingDate: ['planting_date', 'planted', 'plant_date'],
  cutDate: ['cut_date', 'harvest_date', 'cut'],
  tonnes: ['tonnes', 'tons', 't', 'yield_t'],
};

function pick(row, keys) {
  for (const k of keys) {
    if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim();
  }
  return '';
}

function normHead(h) {
  return String(h || '').trim().toLowerCase().replace(/\s+/g, '_');
}

/** Parse CSV text → array of plot records (merge cuts by farmer+village+lat+lon). */
export function parseFieldDataCSV(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return { plots: [], errors: ['CSV needs a header and at least one row'] };
  const sep = (lines[0].match(/\t/g) || []).length > (lines[0].match(/,/g) || []).length ? '\t' : ',';
  const head = splitCSVLine(lines[0], sep).map(normHead);
  const errors = [];
  const byKey = new Map();

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCSVLine(lines[i], sep);
    if (!cells.some(Boolean)) continue;
    const row = Object.fromEntries(head.map((h, j) => [h, cells[j] ?? '']));
    const farmer = pick(row, COLS.farmer);
    const village = pick(row, COLS.village);
    const lat = num(pick(row, COLS.lat));
    const lon = num(pick(row, COLS.lon));
    const acres = num(pick(row, COLS.acres), 0);
    const signedDate = pick(row, COLS.signedDate) || null;
    const plantingDate = pick(row, COLS.plantingDate) || null;
    const cutDate = pick(row, COLS.cutDate) || null;
    const tonnes = num(pick(row, COLS.tonnes));

    if (!fin(lat) || !fin(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      errors.push(`Row ${i + 1}: invalid lat/lon`);
      continue;
    }
    const key = `${farmer}|${village}|${lat.toFixed(5)}|${lon.toFixed(5)}`;
    let p = byKey.get(key);
    if (!p) {
      p = {
        id: `plot-${byKey.size + 1}`,
        farmer, village, lat, lon, acres,
        signedDate, plantingDate,
        cuts: [],
      };
      byKey.set(key, p);
    } else {
      if (acres > p.acres) p.acres = acres;
      if (signedDate && !p.signedDate) p.signedDate = signedDate;
      if (plantingDate && !p.plantingDate) p.plantingDate = plantingDate;
    }
    if (cutDate || fin(tonnes)) {
      p.cuts.push({ cutDate: cutDate || null, tonnes: fin(tonnes) ? tonnes : 0 });
    }
  }

  const plots = [...byKey.values()];
  return { plots, errors, summary: summariseFieldPlots(plots) };
}

function splitCSVLine(line, sep) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** GeoJSON points for signed plots on the map. */
export function fieldPlotsGeoJSON(plots = []) {
  return {
    type: 'FeatureCollection',
    features: (plots || []).filter(p => fin(p.lon) && fin(p.lat)).map(p => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [+p.lon, +p.lat] },
      properties: {
        id: p.id,
        farmer: p.farmer || '',
        village: p.village || '',
        acres: p.acres || 0,
        signed: !!p.signedDate,
        cuts: Array.isArray(p.cuts) ? p.cuts.length : 0,
        color: p.signedDate ? '#0b8043' : '#e8710a',
      },
    })),
  };
}

export function mergeFieldPlots(existing = [], incoming = []) {
  const map = new Map();
  for (const p of existing || []) {
    const key = `${p.farmer}|${p.village}|${(+p.lat).toFixed(5)}|${(+p.lon).toFixed(5)}`;
    map.set(key, { ...p, cuts: [...(p.cuts || [])] });
  }
  for (const p of incoming || []) {
    const key = `${p.farmer}|${p.village}|${(+p.lat).toFixed(5)}|${(+p.lon).toFixed(5)}`;
    const prev = map.get(key);
    if (!prev) map.set(key, { ...p, cuts: [...(p.cuts || [])] });
    else {
      prev.acres = Math.max(prev.acres || 0, p.acres || 0);
      prev.signedDate = prev.signedDate || p.signedDate;
      prev.plantingDate = prev.plantingDate || p.plantingDate;
      prev.cuts = [...(prev.cuts || []), ...(p.cuts || [])];
    }
  }
  return [...map.values()];
}
