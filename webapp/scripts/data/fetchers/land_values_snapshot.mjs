#!/usr/bin/env node
/**
 * Mac-oriented AP/TG IGRS plant-land value harvest (Model 8.5.1).
 *
 * Official public entry points:
 *   AP: https://registration.ap.gov.in/igrs/newPropertyvalue
 *       (legacy hierarchy: /UnitRateMV.do?method=getDistrictList&uType=P)
 *   TG: https://registration.telangana.gov.in/UnitRateMV/getDistrictList.htm
 *       (agricultural survey values may redirect to Bhu Bharati)
 *
 * Both portals are session/form driven and commonly block cloud IPs. On a Mac,
 * save each agricultural result table as HTML using the browser, named
 * "<district>.html", and pass --html-dir. The parser also consumes a live result
 * when a district URL template is supplied through AP_IGRS_DISTRICT_URL_TEMPLATE
 * or TG_IGRS_DISTRICT_URL_TEMPLATE (use {district} in the URL).
 *
 *   node scripts/data/fetchers/land_values_snapshot.mjs --html-dir ~/Downloads/igrs
 *
 * Failed districts retain explicitly labelled mandal-median priors from the
 * existing snapshot. They are never replaced by a flat ₹30 lakh/acre row.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../public/data/snapshots/land_values.json');
const AP_URL = 'https://registration.ap.gov.in/igrs/newPropertyvalue';
const AP_LEGACY_URL = 'https://registration.ap.gov.in/UnitRateMV.do?method=getDistrictList&uType=P';
const TG_URL = 'https://registration.telangana.gov.in/UnitRateMV/getDistrictList.htm';
const DEFAULT_DISTRICTS = ['NTR', 'Krishna', 'Eluru', 'Guntur', 'Khammam', 'Suryapet'];
const AP_DISTRICTS = new Set(['NTR', 'Krishna', 'Eluru', 'Guntur']);

function args() {
  const districts = []; let htmlDir = null; let strictLive = false;
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === '--district' && process.argv[i + 1]) districts.push(process.argv[++i]);
    else if (process.argv[i] === '--html-dir' && process.argv[i + 1]) htmlDir = path.resolve(process.argv[++i]);
    else if (process.argv[i] === '--strict-live') strictLive = true;
  }
  return { districts: districts.length ? districts : DEFAULT_DISTRICTS, htmlDir, strictLive };
}

const clean = value => String(value || '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&#8377;|&\#x20b9;|₹/gi, '')
  .replace(/\s+/g, ' ')
  .trim();
const median = values => {
  const rows = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!rows.length) return null;
  const i = (rows.length - 1) / 2;
  return rows.length % 2 ? rows[i] : (rows[Math.floor(i)] + rows[Math.ceil(i)]) / 2;
};
const number = value => {
  const n = Number(String(value || '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const toLakhPerAcre = (value, unit) => {
  if (!Number.isFinite(value)) return null;
  const u = String(unit || '').toLowerCase();
  if (/sq\.?\s*y(?:ard|d)|square yard/.test(u)) return value * 4840 / 1e5;
  if (/sq\.?\s*m|square metre|square meter/.test(u)) return value * 4046.8564224 / 1e5;
  if (/hectare|\/\s*ha\b/.test(u)) return value / 2.4710538147 / 1e5;
  if (/lakh/.test(u)) return value;
  return value / 1e5; // IGRS agricultural tables normally publish INR/acre.
};

/** Parse an IGRS agricultural result table or browser-saved HTML export. */
export function parseIgrsHtml(html, { state, district, sourceUrl, asOf = new Date().toISOString() } = {}) {
  const tables = String(html || '').match(/<table\b[\s\S]*?<\/table>/gi) || [];
  const observations = [];
  for (const table of tables) {
    const rows = table.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
    if (rows.length < 2) continue;
    const headers = (rows[0].match(/<t[hd]\b[\s\S]*?<\/t[hd]>/gi) || []).map(clean);
    for (const row of rows.slice(1)) {
      const cells = (row.match(/<t[hd]\b[\s\S]*?<\/t[hd]>/gi) || []).map(clean);
      if (!cells.length) continue;
      const object = Object.fromEntries(headers.map((header, i) => [header.toLowerCase(), cells[i]]));
      const get = re => Object.entries(object).find(([key]) => re.test(key))?.[1];
      const mandal = get(/mandal|taluk|block/) || clean((html.match(/(?:Mandal|Taluk)\s*[:\-]\s*([^<\n]+)/i) || [])[1]);
      const village = get(/village|locality|habitation/) || null;
      const rateText = get(/market value|unit rate|land value|basic rate|value/) || cells.find(c => /\d[\d,]*/.test(c));
      const raw = number(rateText);
      const unit = get(/unit/) || `${rateText || ''} ${headers.join(' ')}`;
      const lakh = toLakhPerAcre(raw, unit);
      if (!mandal || !Number.isFinite(lakh) || lakh <= 0 || lakh > 1000) continue;
      observations.push({
        state, district, mandal, village,
        lakhPerAcre: +lakh.toFixed(3),
        effectiveDate: get(/effective|date/) || null,
        sourceUrl, asOf,
      });
    }
  }
  return observations;
}

export function aggregateMandalMedians(observations) {
  const groups = new Map();
  for (const row of observations) {
    const key = `${row.state}|${row.district}|${row.mandal}`.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()].map(rows => ({
    state: rows[0].state,
    district: rows[0].district,
    mandal: rows[0].mandal,
    medianLakhPerAcre: +median(rows.map(row => row.lakhPerAcre)).toFixed(2),
    step: 'live',
    sampleCount: rows.length,
    effectiveDates: [...new Set(rows.map(row => row.effectiveDate).filter(Boolean))],
    source: `${rows[0].state === 'AP' ? 'Andhra Pradesh' : 'Telangana'} Registration & Stamps public agricultural unit-rate table`,
    sourceUrl: rows[0].sourceUrl,
  })).sort((a, b) => a.district.localeCompare(b.district) || a.mandal.localeCompare(b.mandal));
}

async function fetchText(url, timeoutMs = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: ctl.signal,
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'cbg-siting-atlas-land-values/8.5.1' },
    });
    const html = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return html;
  } finally {
    clearTimeout(timer);
  }
}

function priorSnapshot() {
  try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); }
  catch { return { records: [], roadDistanceFactors: [] }; }
}

async function districtHtml(district, { htmlDir } = {}) {
  const state = AP_DISTRICTS.has(district) ? 'AP' : 'TG';
  const officialUrl = state === 'AP' ? AP_URL : TG_URL;
  if (htmlDir) {
    const candidates = [`${district}.html`, `${district.toLowerCase()}.html`];
    for (const name of candidates) {
      const file = path.join(htmlDir, name);
      if (fs.existsSync(file)) return { html: fs.readFileSync(file, 'utf8'), state, url: officialUrl, mode: 'browser export' };
    }
  }
  const template = process.env[`${state}_IGRS_DISTRICT_URL_TEMPLATE`];
  const url = template ? template.replaceAll('{district}', encodeURIComponent(district)) : officialUrl;
  return { html: await fetchText(url), state, url, mode: template ? 'district URL' : 'portal entry page' };
}

export async function fetchLandValuesSnapshot({ districts = DEFAULT_DISTRICTS, htmlDir = null, strictLive = false } = {}) {
  const asOf = new Date().toISOString();
  const prior = priorSnapshot(), live = [], attempts = [];
  for (const district of districts) {
    try {
      const page = await districtHtml(district, { htmlDir });
      const parsed = parseIgrsHtml(page.html, { state: page.state, district, sourceUrl: page.url, asOf });
      live.push(...parsed);
      attempts.push({ district, state: page.state, url: page.url, mode: page.mode, ok: parsed.length > 0, observations: parsed.length, message: parsed.length ? 'Agricultural rows parsed' : 'Portal reached but no result table was present; use a browser-saved district result HTML' });
    } catch (error) {
      const state = AP_DISTRICTS.has(district) ? 'AP' : 'TG';
      attempts.push({ district, state, url: state === 'AP' ? AP_URL : TG_URL, ok: false, observations: 0, message: error.name === 'AbortError' ? 'Timed out' : error.message });
    }
  }
  const liveRecords = aggregateMandalMedians(live);
  const liveKeys = new Set(liveRecords.map(row => `${row.district}|${row.mandal}`.toLowerCase()));
  const estimateRecords = (prior.records || []).filter(row =>
    districts.includes(row.district) && row.step === 'estimate' &&
    !liveKeys.has(`${row.district}|${row.mandal}`.toLowerCase()));
  if (strictLive && !liveRecords.length) throw new Error('No IGRS rows harvested. Save district result HTML on the Mac and pass --html-dir.');
  const records = [...liveRecords, ...estimateRecords];
  const districtRows = districts.map(district => {
    const values = records.filter(row => row.district === district).map(row => row.medianLakhPerAcre);
    return {
      district,
      plantLandLakhPerAcre: median(values),
      napierLeaseInrPerAcreYr: null,
      step: records.some(row => row.district === district && row.step === 'live') ? 'live' : 'estimate',
    };
  });
  return {
    schema: 2,
    asOf,
    status: liveRecords.length ? (estimateRecords.length ? 'mixed' : 'live') : 'estimate',
    source: liveRecords.length
      ? 'AP/TG Registration & Stamps public agricultural unit-rate tables; remaining rows are labelled interim priors'
      : 'Model 8.5.1 interim mandal-median planning priors; IGRS portal harvest returned no result rows',
    note: 'IGRS values are registration benchmarks, not sale prices or title evidence. Estimate rows are mandal-specific and receive a road-distance factor in the app; the project-cost fallback is used only when no median matches.',
    officialUrls: { ap: AP_URL, apLegacy: AP_LEGACY_URL, tg: TG_URL },
    nearestMandalMaxKm: prior.nearestMandalMaxKm ?? 60,
    roadDistanceFactors: prior.roadDistanceFactors || [],
    attempts,
    districts: districtRows,
    records,
  };
}

async function main() {
  const options = args();
  const snap = await fetchLandValuesSnapshot(options);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(snap, null, 2) + '\n');
  console.log(`Wrote ${OUT} (${snap.districts.length} districts, ${snap.records.length} records, status=${snap.status})`);
  if (!snap.records.some(row => row.step === 'live')) console.log('No live rows parsed. On the Mac, save each IGRS agricultural result table as <district>.html and re-run with --html-dir.');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1); });
