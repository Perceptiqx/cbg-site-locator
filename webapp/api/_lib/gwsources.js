// Groundwater sources besides the India-WRIS CGWB dataset:
//  - National Water Data Portal (NWIC, CKAN datastore): Telangana Ground Water Department and CGWB telemetry
//    piezometers, 6-hourly, updated daily.
//  - APWRIMS (AP Water Resources Information and Management System): ~1,750 AP piezometers, latest reading.
//  - CGWB Dynamic Ground Water Resources assessment (NWIC ArcGIS): mandal category and stage of extraction.
// Plus the reading clean-up shared by every source.
import { fetchJSON } from './util.js';

const NWDP = 'https://nwdp.nwic.gov.in/api/3/action/datastore_search';
// "Ground Water Level ... (2026 - 2030) Telemetry Six Hourly" resources on nwdp.nwic.gov.in. The AP Ground Water
// Department resource stopped in June 2026; APWRIMS replaces it. District names: TG current, AP pre-2022.
export const NWDP_RES = [
  { id: 'ce37832e-2783-423f-90e2-ab40eaa32ed1', state: 'Telangana', agency: 'Telangana Ground Water Department', code: 'TGGWD',
    url: 'https://nwdp.nwic.gov.in/dataset/ground-water-level-telemetry-daily-telangana-gw' },
  { id: '137d0a1c-8fe0-4bb1-97a8-983c28ec96db', state: 'Telangana', agency: 'Central Ground Water Board', code: 'CGWB',
    url: 'https://nwdp.nwic.gov.in/dataset/ground-water-level-telemetry-daily-cgwb-as-assam' },
  { id: '1c162dd4-5376-412a-bcaa-135eecdece94', state: 'Andhra Pradesh', agency: 'Central Ground Water Board', code: 'CGWB',
    url: 'https://nwdp.nwic.gov.in/dataset/ground-water-level-telemetry-daily-cgwb-as-assam' },
];
const FIELDS = ['Station', 'District', 'Latitude', 'Longitude', 'Tehsil', 'Data Acquisition Time', 'Groundwater Level Telemetry 6 Hourly (meter)'];

// Midnight readings only: daily for the last 35 days, then the 1st and 15th of each month for a year.
// One small request per resource instead of paging ~1,300 readings per station.
function sampleTimes(now = new Date()) {
  const f = d => `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()} 00:00`;
  const out = new Set();
  for (let i = 0; i < 35; i++) out.add(f(new Date(now - i * 864e5)));
  for (let m = 0; m < 13; m++) for (const day of [1, 15]) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, day));
    if (d <= now) out.add(f(d));
  }
  return [...out];
}

/** Stations with sampled readings from one NWDP resource for the given districts. */
export async function nwdpStations(res, districts) {
  if (!districts.length) return [];
  const q = new URLSearchParams({ resource_id: res.id, limit: '32000', records_format: 'lists', fields: FIELDS.join(','),
    filters: JSON.stringify({ District: districts.map(d => d.toUpperCase()), 'Data Acquisition Time': sampleTimes() }) });
  const d = await fetchJSON(`${NWDP}?${q}`, {}, 30000);
  if (!d.success) throw new Error(d.error?.message || 'NWDP query failed');
  const by = new Map();
  for (const [name, district, lat, lon, tehsil, time, val] of d.result.records) {
    const m = /^(\d\d)-(\d\d)-(\d{4}) (\d\d:\d\d)/.exec(time || ''), v = parseFloat(val);
    if (!m || !isFinite(v) || !+lat || !+lon) continue;
    let s = by.get(name);
    if (!s) by.set(name, s = { code: `${res.code}:${name}`, name, lat: +lat, lon: +lon, district, state: res.state, tehsil: tehsil && tehsil !== '-' ? tehsil : null,
      agency: res.agency, source: res.code, source_url: res.url, mode: 'Telemetric', well_type: 'Piezometer', raw: [] });
    s.raw.push({ t: `${m[3]}-${m[2]}-${m[1]}T${m[4]}`, depth: -v }); // value is metres relative to ground, negative below
  }
  return [...by.values()];
}

const APWRIMS = 'https://apwrims2.0.vassarlabs.com/iot/api/groundwater/lastknown/aggregated';
const AP_UUID = '6f86292b-dd9a-4987-bb8f-c3940263b349';
const AP_KIND = { SENSOR_DATA: 'DWLR piezometer', APGW_350PIEZOMETER: 'State piezometer', APGW: 'Observation well' };

/** Latest reading at every APWRIMS groundwater station (public JSON the APWRIMS dashboard uses). */
export async function apwrimsStations() {
  const now = Date.now();
  const body = { pEUUID: AP_UUID, pUUID: AP_UUID, pType: 'STATE', cType: 'GROUNDWATER', src: 'MERGED_DWLR', format: 'HOURLY',
    sDate: String(now - 30 * 864e5), eDate: String(now), aggr: 'LATEST', includeAllLoc: true };
  const list = await fetchJSON(APWRIMS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, 25000);
  if (!Array.isArray(list)) throw new Error('Unexpected APWRIMS reply');
  return list.filter(x => x.lat && x.lng && isFinite(x.cl) && x.egt).map(x => {
    const ok = x.cl >= -1 && x.cl <= 150;
    return {
      code: `APWRIMS:${x.sensorName || x.uuid}`, name: String(x.name || '').replace(/\s*\(GW\)$/i, '').replace(/_gw$/i, ''), lat: x.lat, lon: x.lng,
      district: x.dt, state: 'Andhra Pradesh', tehsil: x.mnm, agency: 'APWRIMS (AP Water Resources Department)', source: 'APWRIMS',
      source_url: 'https://apwrims.ap.gov.in/', mode: 'Telemetric', well_type: AP_KIND[x.src] || x.src,
      readings: 1, rejected: ok ? 0 : 1,
      latest: ok ? { t: new Date(x.egt).toISOString().slice(0, 16), depth: +x.cl } : null,
      last_year: isFinite(x.lastYearLevel) ? { depth: +x.lastYearLevel } : null,
      qc: ok ? null : 'reading out of range',
    };
  });
}

const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
export { median };
const DAY = 864e5;

/**
 * Cleans one station's readings and summarises them. Telemetry has spikes and sign errors, so:
 * drop values above ground (> 1 m) or deeper than 150 m, then drop readings far from the station median.
 * latest.depth is the median of the last 3 days of readings, not a single reading.
 */
export function summarise(raw) {
  const all = raw.filter(r => isFinite(r.depth)).sort((a, b) => (a.t < b.t ? -1 : 1));
  let ok = all.filter(r => r.depth >= -1 && r.depth <= 150);
  if (ok.length >= 5) {
    const m = median(ok.map(r => r.depth)), mad = median(ok.map(r => Math.abs(r.depth - m)));
    const lim = Math.max(6, 5 * 1.4826 * mad);
    ok = ok.filter(r => Math.abs(r.depth - m) <= lim);
  }
  const rejected = all.length - ok.length;
  if (!ok.length) return { readings: all.length, rejected, latest: null, qc: 'no valid readings' };
  const lastT = ok.at(-1).t, last = Date.parse(lastT);
  const inDays = (a, b) => ok.filter(r => { const x = last - Date.parse(r.t); return x >= a * DAY && x <= b * DAY; }).map(r => r.depth);
  const latest = { t: lastT, depth: +median(inDays(0, 3)).toFixed(2) };
  const before = inDays(23, 37);
  const sorted = [...ok].sort((a, b) => a.depth - b.depth), at = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const monthly = Object.entries(ok.reduce((o, r) => ((o[r.t.slice(0, 7)] ||= []).push(r.depth), o), {})).map(([m, v]) => ({ m, depth: +median(v).toFixed(2) }));
  const yearAgo = ok.filter(r => Math.abs(last - 365 * DAY - Date.parse(r.t)) <= 10 * DAY).map(r => r.depth);
  return {
    readings: all.length, rejected, latest,
    shallowest: { t: at(0.05).t, depth: at(0.05).depth }, deepest: { t: at(0.95).t, depth: at(0.95).depth },
    trend30: before.length ? +(latest.depth - median(before)).toFixed(2) : null, // + means the water table fell (deeper)
    last_year: yearAgo.length ? { depth: +median(yearAgo).toFixed(2) } : null,
    monthly: monthly.slice(-13),
    qc: all.length >= 5 && rejected > 0.25 * all.length ? 'noisy: many readings rejected' : null,
  };
}

const GWR = y => `https://arc.indiawris.gov.in/server/rest/services/NWIC/GWR${y}_CGWB/MapServer/8/query`;

const DIST_GWRA = 'https://livingatlas.esri.in/server1/rest/services/Water/Dynamic_Ground_Water_Resource_Estimation/MapServer/0/query';
const pointQuery = ([lon, lat], outFields) => new URLSearchParams({ f: 'json', geometry: `${lon},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326',
  spatialRel: 'esriSpatialRelIntersects', outFields, returnGeometry: 'false' });

/** District summary of the 2025 assessment (Esri India Living Atlas copy of CGWB data): unit counts by category. */
async function districtGWRA(pt) {
  const d = await fetchJSON(`${DIST_GWRA}?${pointQuery(pt, 'district,state,totno25,safeno25,semcrino25,crino25,ovrexpno25,salno25,gwexstg25')}`, {}, 15000).catch(() => null);
  const a = d?.features?.[0]?.attributes;
  if (!a?.totno25) return null;
  return { year: 2025, district: a.district, units: a.totno25, safe: a.safeno25 || 0, semi_critical: a.semcrino25 || 0, critical: a.crino25 || 0,
    over_exploited: a.ovrexpno25 || 0, saline: a.salno25 || 0, stage_pct: a.gwexstg25,
    source: 'CGWB Dynamic Ground Water Resources 2025, district level (Esri India Living Atlas)', source_url: DIST_GWRA.replace(/\/0\/query$/, '') };
}

/**
 * CGWB groundwater category of the assessment unit (mandal / block) containing the point; latest year first.
 * If the NWIC server is down and every unit in the district is safe, the mandal is safe too (flagged from_district).
 */
export async function gwCategory(pt) {
  const dist = districtGWRA(pt);
  for (const year of [2025, 2024]) {
    const d = await fetchJSON(`${GWR(year)}?${pointQuery(pt, 'block,district,state,class,sgw_dev_pe,ar_gwr_tot,agwd_tot,na_gwa,agwd_irr')}`, {}, 15000).catch(() => null);
    const a = d?.features?.[0]?.attributes;
    if (!a?.class) continue;
    return {
      year, unit: a.block, district: a.district, state: a.state, category: a.class,
      stage_pct: a.sgw_dev_pe != null ? +(+a.sgw_dev_pe).toFixed(1) : null,
      recharge_ham: a.ar_gwr_tot, available_ham: a.na_gwa, draft_ham: a.agwd_tot, draft_irrigation_ham: a.agwd_irr,
      source: `CGWB Dynamic Ground Water Resources ${year} (India-WRIS / NWIC)`,
      source_url: `https://arc.indiawris.gov.in/server/rest/services/NWIC/GWR${year}_CGWB/MapServer`,
      district_summary: await dist,
    };
  }
  const s = await dist;
  if (!s) return null;
  const allSafe = s.safe === s.units;
  return {
    year: 2025, unit: allSafe ? `All ${s.units} units of ${s.district}` : null, district: s.district, category: allSafe ? 'Safe' : null,
    stage_pct: allSafe ? s.stage_pct : null, from_district: true, district_summary: s, source: s.source, source_url: s.source_url,
  };
}
