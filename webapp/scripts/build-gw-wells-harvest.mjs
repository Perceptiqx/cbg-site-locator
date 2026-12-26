/**
 * Harvest GW stations for all AP+TG districts (NWDP + APWRIMS + India-WRIS attempts).
 * Resumable progress in test-results/gw-harvest-progress.json (not shipped in public/)
 *
 * Usage: node scripts/build-gw-wells-harvest.mjs [--wris-only DISTRICT]
 */
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import DISTRICTS from '../api/_lib/districts.js';
import WRIS_CA from '../api/_lib/wris-ca.js';
import { NWDP_RES, nwdpStations, apwrimsStations, summarise } from '../api/_lib/gwsources.js';
import { newestReadingIso, stampAgeDaysOnStation } from '../src/lib/gw-snapshot-normalize.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const OUT = path.join(WEB, 'public/data/snapshots/gw_wells_ap_tg.json');
const PROG = path.join(WEB, 'test-results/gw-harvest-progress.json');

const API = 'https://indiawris.gov.in/Dataset/Ground%20Water%20Level';
const CA = [...tls.rootCertificates, WRIS_CA];
const PAGE = 500;

function day(d) {
  return d.toISOString().slice(0, 10);
}

function districtQueries() {
  const rows = [];
  for (const d of DISTRICTS) {
    const names = [d.name, ...(d.alias || [])];
    for (const n of names) rows.push([d.state, n]);
  }
  const seen = new Set();
  return rows.filter(([st, n]) => {
    const k = `${st}|${n}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function wrisRows(state, district, start, end) {
  const out = [];
  for (let page = 0; ; page++) {
    const q = new URLSearchParams({
      stateName: state, districtName: district, agencyName: 'CGWB',
      startdate: day(start), enddate: day(end), download: 'false', page: String(page), size: String(PAGE),
    });
    const url = `${API}?${q}`;
    const data = await new Promise((resolve, reject) => {
      const req = https.request(url, {
        method: 'POST', ca: CA, timeout: 120000,
        headers: { accept: 'application/json', 'content-length': 0 },
      }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
        });
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.end();
    });
    const rows = data?.data || [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

function wrisStations(rows) {
  const map = new Map();
  for (const x of rows) {
    const code = x.stationCode || x.stationName;
    if (!code || !x.latitude || !x.longitude) continue;
    let s = map.get(code);
    if (!s) {
      s = {
        code, name: x.stationName, lat: +x.latitude, lon: +x.longitude,
        district: x.district, state: x.state,
        agency: 'Central Ground Water Board', source: 'CGWB',
        source_url: 'https://indiawris.gov.in/wris/#/groundWater',
        raw: [],
      };
      map.set(code, s);
    }
    if (x.dataTime) s.raw.push({ t: x.dataTime, depth: x.dataValue });
  }
  return [...map.values()].map(summarise);
}

function loadProg() {
  if (!fs.existsSync(PROG)) return { districts: {}, stations: [] };
  return JSON.parse(fs.readFileSync(PROG, 'utf8'));
}

function saveProg(p) {
  fs.mkdirSync(path.dirname(PROG), { recursive: true });
  fs.writeFileSync(PROG, JSON.stringify(p));
}

function stationKey(s) {
  return `${s.lon?.toFixed(5)},${s.lat?.toFixed(5)},${s.code || s.name}`;
}

/** Map NWDP/WRIS district labels onto canonical DISTRICTS.name for reporting. */
function buildDistrictIndex() {
  const idx = new Map();
  for (const d of DISTRICTS) {
    for (const label of [d.name, ...(d.alias || [])]) {
      idx.set(`${d.state}|${String(label).toLowerCase()}`, d.name);
    }
  }
  return idx;
}

function normalizeStation(s, districtIdx) {
  if (!s?.state) return s;
  const key = `${s.state}|${String(s.district || '').toLowerCase()}`;
  const canon = districtIdx.get(key);
  if (!canon) return s;
  return canon === s.district ? s : { ...s, district: canon };
}

function newestReadingIso(stations) {
  let best = '';
  let bestMs = 0;
  for (const s of stations) {
    const t = s.latest?.t || s.raw?.at(-1)?.t;
    if (!t) continue;
    const ms = Date.parse(t);
    if (!Number.isFinite(ms)) continue;
    if (ms > bestMs) {
      bestMs = ms;
      best = t.length >= 10 ? t.slice(0, 10) : t;
    }
  }
  return best || null;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const retryWris = args.has('--retry-wris-failed');
  const rewriteOnly = args.has('--rewrite-only');
  const districtIdx = buildDistrictIndex();
  const end = new Date();
  const start = new Date(end - 240 * 864e5);
  const prog = loadProg();
  const byKey = new Map((prog.stations || []).map(s => [stationKey(s), s]));
  const queries = districtQueries();
  const nwdpByState = Object.fromEntries(NWDP_RES.map(r => [r.state, r]));

  let apwrimsAll = null;
  if (!prog.apwrimsFetched) {
    try {
      apwrimsAll = await apwrimsStations();
      for (const s of apwrimsAll) byKey.set(stationKey(s), s);
      prog.apwrimsFetched = { ok: true, n: apwrimsAll.length, at: new Date().toISOString() };
    } catch (e) {
      prog.apwrimsFetched = { ok: false, error: e.message };
    }
    saveProg({ ...prog, stations: [...byKey.values()] });
  }

  if (retryWris) {
    for (const [key, rec] of Object.entries(prog.districts || {})) {
      if (rec?.wris?.ok === false) {
        rec.done = false;
        prog.districts[key] = rec;
      }
    }
    saveProg(prog);
  }

  if (rewriteOnly) {
    for (const s of byKey.values()) {
      const n = normalizeStation(s, districtIdx);
      byKey.set(stationKey(n), n);
    }
    prog.stations = [...byKey.values()];
    saveProg(prog);
  } else for (const [state, district] of queries) {
    const key = `${state}|${district}`;
    if (prog.districts[key]?.done) continue;
    const rec = prog.districts[key] || { nwdp: null, apwrims: null, wris: null, count: 0 };
    console.error(`Harvest ${district} (${state})…`);

    try {
      const res = nwdpByState[state];
      if (res) {
        const list = await nwdpStations(res, [district.toUpperCase()]);
        rec.nwdp = { ok: true, n: list.length };
        for (const s of list.map((x) => normalizeStation({ ...x, ...summarise(x.raw || []) }, districtIdx))) {
          byKey.set(stationKey(s), s);
        }
      }
    } catch (e) {
      rec.nwdp = { ok: false, error: e.message };
    }

    if (state === 'Andhra Pradesh' && apwrimsAll) {
      const list = apwrimsAll.filter(s => (s.district || '').toLowerCase() === district.toLowerCase());
      rec.apwrims = { ok: true, n: list.length };
    }

    try {
      const rows = await wrisRows(state, district, start, end);
      const list = wrisStations(rows);
      rec.wris = { ok: true, n: list.length, source: 'vm' };
      for (const s of list.map((x) => normalizeStation({ ...x, ...summarise(x.raw || []) }, districtIdx))) {
        byKey.set(stationKey(s), s);
      }
    } catch (e) {
      rec.wris = { ok: false, error: e.message, source: 'vm' };
    }

    rec.count = [...byKey.values()].filter(s => (s.district || '').toLowerCase() === district.toLowerCase()).length;
    rec.done = true;
    rec.finishedAt = new Date().toISOString();
    prog.districts[key] = rec;
    prog.stations = [...byKey.values()];
    saveProg(prog);
  }

  let stations = [...byKey.values()].map(s => normalizeStation(s, districtIdx));
  const asOf = newestReadingIso(stations) || day(end);
  const asOfMs = Date.parse(asOf);
  stations = stations.map((s) => stampAgeDaysOnStation(s, asOfMs));

  const districtSummary = {};
  for (const d of DISTRICTS) {
    const n = stations.filter(s => s.district === d.name && s.state === d.state).length;
    districtSummary[`${d.name} (${d.state})`] = n;
  }
  const emptyDistricts = Object.entries(districtSummary).filter(([, n]) => n === 0).map(([k]) => k);

  const out = {
    asOf: asOf || null,
    source: 'NWDP + APWRIMS + India-WRIS (per-district harvest)',
    harvest: { districts: prog.districts, emptyDistricts, districtCounts: districtSummary },
    stations,
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.error(`Wrote ${out.stations.length} stations, asOf=${out.asOf}, empty districts: ${emptyDistricts.length}`);
  if (emptyDistricts.length) {
    for (const name of emptyDistricts) {
      const d = DISTRICTS.find(x => `${x.name} (${x.state})` === name);
      if (!d) continue;
      const keys = [d.name, ...(d.alias || [])].map(n => `${d.state}|${n}`);
      const why = keys.map(k => prog.districts[k]).filter(Boolean).map(r => `wris:${r.wris?.ok === false ? r.wris.error : 'ok'} nwdp:${r.nwdp?.n ?? '—'}`).join(' · ') || 'no harvest row';
      console.error(`  empty ${name}: ${why}`);
    }
  }
}

main().catch(e => { console.error(e); process.exit(1); });