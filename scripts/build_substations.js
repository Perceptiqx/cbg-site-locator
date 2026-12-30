#!/usr/bin/env node
/**
 * Model 9.0 — build data/substations_ap_tg.geojson once.
 *
 * Sources (priority order for duplicates):
 *  1. APTRANSCO / APIIC TRANSCO + DISCOM layers (APCPDCL, APEPDCL, APSPDCL)
 *  2. Curated TRANSCO/DISCOM name lists under data/power/ (TG + extras), geocoded
 *  3. Every OSM power=substation in AP+TG (snapshot tiles + optional Overpass)
 *
 * Untagged OSM: infer voltage from name ('33/11', '132', '220 kV'); else unknown.
 * Geocoded list rows: drop matches >3 km from the named village centroid.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const insecureAgent = new https.Agent({ rejectUnauthorized: false });
function fetchText(url, opts = {}) {
  if (!/^https:/i.test(url)) return fetch(url, opts).then(r => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  });
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent: insecureAgent, headers: opts.headers || {} }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) reject(new Error(`HTTP ${res.statusCode}`));
        else resolve(body);
      });
    });
    req.on('error', reject);
  });
}
async function fetchJson(url, opts = {}) {
  const text = await fetchText(url, opts);
  return JSON.parse(text);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'substations_ap_tg.geojson');
const PUBLIC = path.join(ROOT, 'webapp', 'public', 'data', 'substations_ap_tg.geojson');
const TILE_DIR = path.join(ROOT, 'webapp', 'public', 'data', 'snapshots', 'tiles', 'power');
const LISTS_DIR = path.join(ROOT, 'data', 'power');

const APTG_BBOX = [76.5, 12.5, 85.0, 20.0]; // lon/lat
const APIIC = 'https://gisviewer.apiic.in/geoserver/apiic/ows';
const APIIC_LAYERS = [
  { layer: 'PWR_TRANSCO_SUBSTATION', operator: 'APTRANSCO', source: 'APIIC / APTRANSCO' },
  { layer: 'PWR_CPDCL_SUBSTATION', operator: 'APCPDCL', source: 'APIIC / APCPDCL' },
  { layer: 'PWR_SPDCL_SUBSTATION', operator: 'APSPDCL', source: 'APIIC / APSPDCL' },
  { layer: 'PWR_EPDCL_SUBSTATION', operator: 'APEPDCL', source: 'APIIC / APEPDCL' },
];
const OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://ovp.dresel.systems/api-as/interpreter',
];

const inBbox = ([lon, lat]) => lon >= APTG_BBOX[0] && lon <= APTG_BBOX[2] && lat >= APTG_BBOX[1] && lat <= APTG_BBOX[3];

/** Parse kV tags / names → sorted unique kV list. */
export function parseVoltages(...raws) {
  const out = new Set();
  for (const raw of raws) {
    if (raw == null || raw === '') continue;
    const s = String(raw);
    // Prefer explicit kV patterns before bare integers so "33/11 kV" wins.
    for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*kV/gi)) {
      out.add(+m[1]); out.add(+m[2]);
    }
    for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*kV/gi)) out.add(+m[1]);
    for (const m of s.matchAll(/\b(\d{2,3})(?:\/(\d{2,3}))?\b/g)) {
      const a = +m[1], b = m[2] ? +m[2] : null;
      for (const v of [a, b].filter(Boolean)) {
        if ([11, 33, 66, 110, 132, 220, 400, 765].includes(v)) out.add(v);
        else if (v >= 1000 && v <= 765000) out.add(v / 1000);
      }
    }
    for (const n of (s.match(/\d+(?:\.\d+)?/g) || []).map(Number)) {
      if (n >= 1000 && n <= 765000) out.add(n / 1000);
      else if ([11, 33, 66, 110, 132, 220, 400, 765].includes(n)) out.add(n);
    }
  }
  return [...out].filter(v => v > 0 && v <= 765).sort((a, b) => a - b);
}

export function inferVoltageFromName(name) {
  const volts = parseVoltages(name);
  if (!volts.length) return { voltages_kv: [], voltage_kv: null, voltage_inferred: false, voltage_label: 'unknown voltage' };
  return {
    voltages_kv: volts,
    voltage_kv: Math.max(...volts),
    voltage_inferred: true,
    voltage_label: volts.includes(33) && volts.includes(11) ? '33/11 kV' : `${Math.max(...volts)} kV`,
  };
}

function haversineKm(a, b) {
  const R = 6371, toR = d => d * Math.PI / 180;
  const dLat = toR(b[1] - a[1]), dLon = toR(b[0] - a[0]);
  const lat1 = toR(a[1]), lat2 = toR(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function feature(id, name, lon, lat, {
  voltages_kv = [], voltage_kv = null, voltage_inferred = false, voltage_label = null,
  operator = '', source = '', match_confidence = 'high', village = null, mandal = null, state = null,
} = {}) {
  const volts = voltages_kv.length ? voltages_kv : (voltage_kv != null ? [voltage_kv] : []);
  const kv = voltage_kv ?? (volts.length ? Math.max(...volts) : null);
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [+lon.toFixed(6), +lat.toFixed(6)] },
    properties: {
      id, name: name || 'Substation',
      voltage_kv: kv,
      voltages_kv: volts,
      voltage_inferred: !!voltage_inferred || (!kv && !volts.length),
      voltage_label: voltage_label || (kv == null ? 'unknown voltage' : (volts.includes(33) && volts.includes(11) ? '33/11 kV' : `${kv} kV`)),
      operator, source, match_confidence, village, mandal, state,
      eligible_33kv: kv != null && kv >= 33,
    },
  };
}

async function fetchApiicLayer({ layer, operator, source }) {
  const q = new URLSearchParams({
    service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: `apiic:${layer}`,
    outputFormat: 'application/json', srsName: 'EPSG:4326', count: '5000',
  });
  const j = await fetchJson(`${APIIC}?${q}`, { headers: { accept: 'application/json' } });
  const out = [];
  for (const f of j.features || []) {
    const p = f.properties || {};
    const g = f.geometry;
    if (!g || g.type !== 'Point' || !Array.isArray(g.coordinates)) continue;
    const [lon, lat] = g.coordinates;
    if (!inBbox([lon, lat])) continue;
    const name = String(p.SS_NAME || p.SUB_STATIO || p.SS_SHORT_N || layer).trim();
    const volts = parseVoltages(p.VOLTAGE, p.Voltage, name);
    const inferred = !volts.length ? inferVoltageFromName(name) : null;
    out.push(feature(`apiic:${layer}:${p.FID ?? out.length}`, name, lon, lat, {
      voltages_kv: volts.length ? volts : inferred.voltages_kv,
      voltage_kv: volts.length ? Math.max(...volts) : inferred.voltage_kv,
      voltage_inferred: !volts.length,
      voltage_label: volts.length ? undefined : inferred.voltage_label,
      operator, source, match_confidence: 'high',
      village: p.VILLAGE || null, mandal: p.MANDAL || null,
      state: 'Andhra Pradesh',
    }));
  }
  return out;
}

function loadOsmFromTiles() {
  if (!fs.existsSync(TILE_DIR)) return [];
  const out = [];
  for (const file of fs.readdirSync(TILE_DIR).filter(f => f.endsWith('.json.gz'))) {
    const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(TILE_DIR, file))));
    for (const f of j.features || []) {
      const p = f.properties || {};
      if ((p.power || p.kind) !== 'substation') continue;
      const c = f.geometry?.type === 'Point' ? f.geometry.coordinates
        : f.geometry?.coordinates?.[0];
      if (!Array.isArray(c) || c.length < 2 || !inBbox(c)) continue;
      const name = p.name || p.operator || 'OSM substation';
      let volts = parseVoltages(p.voltage, p.voltage_kv, ...(Array.isArray(p.voltages_kv) ? p.voltages_kv : []));
      let inferred = false, label = null;
      if (!volts.length) {
        const inf = inferVoltageFromName(name);
        volts = inf.voltages_kv;
        inferred = true;
        label = inf.voltage_label;
      }
      out.push(feature(p.osm_id || `osm-tile:${file}:${out.length}`, name, c[0], c[1], {
        voltages_kv: volts, voltage_kv: volts.length ? Math.max(...volts) : null,
        voltage_inferred: inferred || !volts.length, voltage_label: label,
        operator: p.operator || '', source: 'OpenStreetMap (Geofabrik southern-zone tile)',
        match_confidence: volts.length ? 'medium' : 'low',
      }));
    }
  }
  return out;
}

async function fetchOverpassSubstitions() {
  const [w, s, e, n] = APTG_BBOX;
  const q = `[out:json][timeout:90];(nwr(${s},${w},${n},${e})[power=substation];);out center tags;`;
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!Array.isArray(j.elements)) throw new Error(j.remark || 'bad overpass');
      const out = [];
      for (const el of j.elements) {
        const t = el.tags || {};
        const lon = el.lon ?? el.center?.lon, lat = el.lat ?? el.center?.lat;
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || !inBbox([lon, lat])) continue;
        const name = t.name || t.ref || t.operator || 'OSM substation';
        let volts = parseVoltages(t.voltage, name);
        let inferred = false, label = null;
        if (!volts.length) {
          const inf = inferVoltageFromName(name);
          volts = inf.voltages_kv; inferred = true; label = inf.voltage_label;
        }
        out.push(feature(`osm:${el.type}/${el.id}`, name, lon, lat, {
          voltages_kv: volts, voltage_kv: volts.length ? Math.max(...volts) : null,
          voltage_inferred: inferred || !volts.length, voltage_label: label,
          operator: t.operator || '', source: 'OpenStreetMap Overpass',
          match_confidence: volts.length ? 'medium' : 'low',
        }));
      }
      return out;
    } catch (e) { lastErr = e; }
  }
  console.warn('Overpass unavailable:', lastErr?.message || lastErr);
  return [];
}

/** Geocode curated CSV rows: name,village,mandal,state,voltage,operator[,lat,lon] */
async function geocodeLists() {
  if (!fs.existsSync(LISTS_DIR)) return [];
  const files = fs.readdirSync(LISTS_DIR).filter(f => f.endsWith('.csv'));
  const out = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(LISTS_DIR, file), 'utf8');
    const lines = text.trim().split(/\r?\n/).slice(1);
    for (const line of lines) {
      if (!line.trim() || line.startsWith('#')) continue;
      const cols = line.split(',').map(s => (s || '').trim());
      const [name, village, mandal, state, voltage, operator, latCol, lonCol] = cols;
      if (!name) continue;
      const seededLat = latCol != null && latCol !== '' ? +latCol : NaN;
      const seededLon = lonCol != null && lonCol !== '' ? +lonCol : NaN;
      try {
        let lon, lat, confidence = 'medium';
        if (Number.isFinite(seededLat) && Number.isFinite(seededLon)) {
          lon = seededLon; lat = seededLat; confidence = 'high';
        } else {
          const q = [name.replace(/substation/i, '').trim(), village, mandal, state, 'India'].filter(Boolean).join(', ');
          await new Promise(r => setTimeout(r, 1100));
          const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: 'json', limit: '1' })}`;
          const r = await fetch(url, { headers: { 'User-Agent': 'cbg-site-locator/9.0 (research; substations build)' } });
          const j = await r.json();
          if (!j?.[0]) { console.warn('No geocode for', name); continue; }
          lon = +j[0].lon; lat = +j[0].lat;
          // Village check: geocode village alone; drop if >3 km.
          if (village) {
            const vq = `${village}, ${mandal || ''}, ${state || ''}, India`;
            await new Promise(r => setTimeout(r, 1100));
            const vr = await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: vq, format: 'json', limit: '1' })}`,
              { headers: { 'User-Agent': 'cbg-site-locator/9.0 (research; substations build)' } });
            const vj = await vr.json();
            if (vj?.[0]) {
              const d = haversineKm([lon, lat], [+vj[0].lon, +vj[0].lat]);
              if (d > 3) { console.warn(`Drop ${name}: ${d.toFixed(1)} km from village ${village}`); continue; }
              confidence = d <= 1 ? 'high' : 'medium';
            } else confidence = 'low';
          }
        }
        const volts = parseVoltages(voltage, name);
        const inf = volts.length ? null : inferVoltageFromName(name);
        out.push(feature(`list:${file}:${out.length}`, name, lon, lat, {
          voltages_kv: volts.length ? volts : inf.voltages_kv,
          voltage_kv: volts.length ? Math.max(...volts) : inf.voltage_kv,
          voltage_inferred: !volts.length,
          operator: operator || path.basename(file, '.csv'),
          source: `Curated list ${file}`,
          match_confidence: confidence, village, mandal, state,
        }));
      } catch (e) {
        console.warn('Geocode failed', name, e.message);
      }
    }
  }
  return out;
}

function dedupe(features) {
  const byCell = new Map();
  for (const f of features) {
    const [lon, lat] = f.geometry.coordinates;
    const key = `${lon.toFixed(3)}|${lat.toFixed(3)}|${(f.properties.name || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)}`;
    const prev = byCell.get(key);
    if (!prev) { byCell.set(key, f); continue; }
    // Prefer government / higher confidence / tagged voltage.
    const score = x => ( /APIIC|APTRANSCO|DISCOM|TGTRANSCO|TGSPDCL|TGNPDCL/i.test(x.properties.source) ? 4 : 0)
      + (x.properties.match_confidence === 'high' ? 2 : x.properties.match_confidence === 'medium' ? 1 : 0)
      + (x.properties.voltage_kv != null && !x.properties.voltage_inferred ? 2 : 0)
      + (x.properties.eligible_33kv ? 1 : 0);
    if (score(f) > score(prev)) byCell.set(key, f);
  }
  return [...byCell.values()];
}

async function main() {
  const skipLive = process.argv.includes('--tiles-only');
  const skipGeocode = process.argv.includes('--skip-geocode') || skipLive;
  console.log('Building substations_ap_tg.geojson…');

  let apiic = [];
  if (!skipLive) {
    for (const L of APIIC_LAYERS) {
      try {
        const rows = await fetchApiicLayer(L);
        console.log(L.layer, rows.length);
        apiic.push(...rows);
      } catch (e) {
        console.warn(L.layer, e.message);
      }
    }
  }

  const tiles = loadOsmFromTiles();
  console.log('OSM tiles', tiles.length);

  let overpass = [];
  if (!skipLive) {
    overpass = await fetchOverpassSubstitions();
    console.log('Overpass', overpass.length);
  }

  let listed = [];
  if (!skipGeocode) {
    listed = await geocodeLists();
    console.log('Geocoded lists', listed.length);
  }

  // Priority: APIIC/TRANSCO/DISCOM → curated lists → Overpass → tiles
  const features = dedupe([...apiic, ...listed, ...overpass, ...tiles]);
  const fc = {
    type: 'FeatureCollection',
    meta: {
      asOf: new Date().toISOString(),
      count: features.length,
      eligible_33kv: features.filter(f => f.properties.eligible_33kv).length,
      unknown_voltage: features.filter(f => f.properties.voltage_kv == null).length,
      sources: ['APIIC APTRANSCO/DISCOM', 'curated data/power/*.csv', 'OSM Overpass', 'OSM Geofabrik tiles'],
      note: 'Plant supply is 33 kV (1,950 kVA). Use nearest ≥33 kV substation by road.',
    },
    features,
  };

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(fc));
  fs.mkdirSync(path.dirname(PUBLIC), { recursive: true });
  fs.writeFileSync(PUBLIC, JSON.stringify(fc));
  console.log('Wrote', OUT, 'and', PUBLIC, `(${features.length} features, ${fc.meta.eligible_33kv} ≥33 kV)`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch(e => { console.error(e); process.exit(1); });
