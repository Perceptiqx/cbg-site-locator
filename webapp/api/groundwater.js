import {upstream,withRequestBudget} from './_lib/upstream.js';
// Groundwater near a point: depth to water at monitoring wells from every public source we can read,
// cleaned the same way, plus the CGWB category of the mandal.
//   CGWB stations           India-WRIS Ground Water Level dataset (manual and telemetric, often months old)
//   TG GWD + CGWB telemetry National Water Data Portal, 6-hourly piezometers, updated daily
//   AP piezometers          APWRIMS, latest reading at ~1,750 stations
//   Mandal category         CGWB Dynamic Ground Water Resources 2025 (fallback 2024)
// GET /api/groundwater?lat=..&lon=..&r=50
import https from 'node:https';
import tls from 'node:tls';
import { json, fail, pointFrom, km, UA, CACHE_7D } from './_lib/util.js';
import DISTRICTS from './_lib/districts.js';
import WRIS_CA from './_lib/wris-ca.js';
import { NWDP_RES, nwdpStations, apwrimsStations, summarise, gwCategory } from './_lib/gwsources.js';
import { applyDryEstFromSwing, ageDaysFromLatest } from '../src/lib/gw-snapshot-normalize.js';

const API = 'https://indiawris.gov.in/Dataset/Ground%20Water%20Level';
const PAGE = 5000, MAX_PAGES = 5, WINDOW_DAYS = 240;
const day = d => d.toISOString().slice(0, 10);
const DEADLINE_MS = 12000; // live well trend must not block the site verdict
const deadline = (p,label) => {let timer;return Promise.race([p,new Promise((_,no)=>{timer=setTimeout(()=>no(new Error(`${label} timed out`)),DEADLINE_MS);})]).finally(()=>clearTimeout(timer));};
const CA = [...tls.rootCertificates, WRIS_CA];

function postJSON(url, ms = 20000) {
  return upstream(signal=>new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', signal, ca: CA, timeout: ms, headers: { accept: 'application/json', 'user-agent': UA, 'content-length': 0 } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode} from India-WRIS`));
        try { resolve(JSON.parse(body)); } catch { reject(new Error('Non-JSON reply from India-WRIS')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('India-WRIS timed out')));
    req.on('error', reject);
    req.end();
  }));
}

async function wrisRows(state, district, start, end) {
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ stateName: state, districtName: district, agencyName: 'CGWB', startdate: start, enddate: end, download: 'false', page: String(page), size: String(PAGE) });
    const d = await postJSON(`${API}?${q}`);
    const got = d.data || [];
    rows.push(...got);
    if (got.length < PAGE) break;
  }
  return rows;
}

/** CGWB stations from India-WRIS, grouped with raw readings. */
function wrisStations(results) {
  const stations = new Map(), dup = new Set();
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const x of res.value) {
      if (x.dataValue == null || x.latitude == null) continue;
      const rk = `${x.stationCode}|${x.dataTime}`;
      if (dup.has(rk)) continue;
      dup.add(rk);
      let s = stations.get(x.stationCode);
      if (!s) stations.set(x.stationCode, s = {
        code: x.stationCode, name: x.stationName, lat: x.latitude, lon: x.longitude, district: x.district, state: x.state,
        agency: 'Central Ground Water Board', source: 'CGWB', source_url: 'https://indiawris.gov.in/wris/#/groundWater',
        mode: x.dataAcquisitionMode, well_type: x.wellType, well_depth_m: x.wellDepth, aquifer: x.wellAquiferType, raw: [],
      });
      s.raw.push({ t: x.dataTime, depth: -x.dataValue }); // dataValue is negative metres below ground level
    }
  }
  return [...stations.values()];
}

/** @internal test hook — skip upstream fetches and score these merged station rows. */
let _testMergedAll = null;
export const _test = {
  setMergedAll(rows) { _testMergedAll = rows; },
  reset() { _testMergedAll = null; },
};

function respondGroundwater({
  pt, r, end, start, names, errors, category, wantAP, all,
  wrisFailed = true, nwdpFailed = true, apFailed = false,
}) {
  if (!all.length && errors.length) return fail(`Groundwater sources unavailable (${errors[0]})`, 502);

  const norm = s => `${s.name.toLowerCase().replace(/[^a-z]/g, '')}|${s.lat.toFixed(2)}|${s.lon.toFixed(2)}`;
  const best = new Map();
  for (const s of all) {
    const k = s.source === 'CGWB' ? norm(s) : s.code, o = best.get(k);
    if (!o || (s.latest?.t || '') > (o.latest?.t || '')) best.set(k, s);
  }
  const endMs = end.getTime();
  let stations = [...best.values()]
    .map((s) => ({
      ...s,
      d: +km(pt, [s.lon, s.lat]).toFixed(2),
      age_days: ageDaysFromLatest(s.latest?.t, endMs),
    }))
    .filter((s) => s.d <= r)
    .sort((a, b) => a.d - b.d);
  const { stations: withDry, seasonal_swing_m, seasonal_swing_n } = applyDryEstFromSwing(stations, endMs);
  stations = withDry;

  const newest = list => list.map(s => s.latest?.t).filter(Boolean).sort().at(-1) || null;
  const countBy = pred => stations.filter(pred).length;
  const cgwbN = countBy(s => s.source === 'CGWB');
  const tgN = countBy(s => s.source !== 'CGWB' && s.source !== 'APWRIMS');
  const apN = countBy(s => s.source === 'APWRIMS');
  const row = (code, name, url, n, failed) => {
    const status = failed && n === 0 ? 'unavailable' : failed && stations.length ? 'partial' : 'updated';
    const newestReading = newest(stations.filter(s => (code === 'CGWB' ? s.source === 'CGWB' : code === 'APWRIMS' ? s.source === 'APWRIMS' : s.source !== 'CGWB' && s.source !== 'APWRIMS'))) || newest(stations);
    return {
      code, name, url, status, stations: n, newestReading,
      message: failed && n === 0
        ? (errors.find(e => e.toLowerCase().includes(code.toLowerCase()) || e.toLowerCase().includes(name.split(' ')[0].toLowerCase())) || 'Fetch failed')
        : `${n} stations in radius · newest ${newestReading || '—'}`,
    };
  };
  const sources = [
    row('CGWB', 'CGWB stations (India-WRIS and NWDP telemetry)', 'https://indiawris.gov.in/wris/#/groundWater', cgwbN, wrisFailed),
    row('TGGWD', 'Telangana Ground Water Department telemetry (NWDP)', NWDP_RES[0].url, tgN, nwdpFailed),
    ...(wantAP ? [row('APWRIMS', 'APWRIMS piezometers (AP)', 'https://apwrims.ap.gov.in/', apN, apFailed)] : []),
  ];
  if (stations.length && !errors.length) for (const s of sources) { s.status = 'updated'; }

  return json({
    source: 'CGWB (India-WRIS, NWDP), Telangana Ground Water Department (NWDP) and APWRIMS',
    source_url: 'https://indiawris.gov.in/wris/#/groundWater',
    sources,
    newestReading: newest(stations),
    stationCount: stations.length,
    window: { start: day(start), end: day(end) },
    districts_queried: names.map(([s, n]) => `${n} (${s})`),
    seasonal_swing_m, seasonal_swing_n,
    radius_km: r, errors, category, stations,
    partial: errors.length > 0,
  }, { cache: errors.length ? 0 : CACHE_7D, swr: CACHE_7D });
}

async function groundwater(request) {
  const pt = pointFrom(request.url);
  if (!pt) return fail('lat and lon are required');
  const r = Math.min(80, Math.max(5, +new URL(request.url).searchParams.get('r') || 50));
  const near = DISTRICTS.map(d => ({ ...d, d: km(pt, [d.lon, d.lat]) })).filter(d => d.d < r + 80).sort((a, b) => a.d - b.d).slice(0, 3);
  const end = new Date(), start = new Date(end - WINDOW_DAYS * 864e5);

  if (_testMergedAll) {
    return respondGroundwater({
      pt, r, end, start,
      names: [['Telangana', 'Khammam']],
      errors: [],
      category: { category: 'Safe', year: 2025 },
      wantAP: false,
      all: _testMergedAll,
      wrisFailed: false,
      nwdpFailed: false,
    });
  }

  // Both portals file stations under current or older district names, so query every variant once.
  const names = [...new Map(near.flatMap(d => [d.name, ...(d.alias || [])].map(n => [`${d.state}|${n}`, [d.state, n]]))).values()];
  const res = NWDP_RES.map(x => ({ ...x, districts: [...new Set(names.filter(([st]) => st === x.state).map(([, n]) => n.toUpperCase()))] })).filter(x => x.districts.length);
  const wantAP = near.some(d => d.state === 'Andhra Pradesh');
  const [nwdp,apw,category,wris]=await Promise.all([
    Promise.allSettled(res.map(x=>deadline(nwdpStations(x,x.districts),'NWDP'))),
    wantAP?deadline(apwrimsStations(),'APWRIMS').then(value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason})):{status:'fulfilled',value:[]},
    withRequestBudget(()=>gwCategory(pt),10000).catch(()=>null),
    Promise.allSettled(names.map(([st,n])=>deadline(wrisRows(st,n,day(start),day(end)),'India-WRIS'))),
  ]);
  const errors = [
    ...names.flatMap(([, n], i) => (wris[i].status === 'rejected' ? [`India-WRIS ${n}: ${wris[i].reason.message}`] : [])),
    ...res.flatMap((x, i) => (nwdp[i].status === 'rejected' ? [`NWDP ${x.agency} (${x.state}): ${nwdp[i].reason.message}`] : [])),
    ...(apw.status === 'rejected' ? [`APWRIMS: ${apw.reason.message}`] : []),
    ...(!category || category.from_district ? ['CGWB mandal category server unavailable; district summary used'] : []),
  ];
  const summarised = [...wrisStations(wris), ...nwdp.flatMap(x => (x.status === 'fulfilled' ? x.value : []))]
    .map(({ raw, ...s }) => ({ ...s, ...summarise(raw) }));
  const all = [...summarised, ...(apw.status === 'fulfilled' ? apw.value : [])];
  const wrisFailed = wris.every(x => x.status === 'rejected');
  const nwdpFailed = !nwdp.length || nwdp.every(x => x.status === 'rejected');
  const apFailed = wantAP && apw.status === 'rejected';
  return respondGroundwater({
    pt, r, end, start, names, errors, category, wantAP, all,
    wrisFailed, nwdpFailed, apFailed,
  });
}

export const GET=request=>withRequestBudget(()=>groundwater(request),12000);
