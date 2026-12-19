/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Live site data: fetched when a point is analysed, cached per point in memory and localStorage.
//   place        village / mandal / district           /api/place      (Nominatim)
//   landcover    crops, rangeland, bare ground ha      /api/landcover  (Esri / Impact Observatory 10 m, latest year)
//   groundwater  well depths (CGWB + state telemetry), mandal category   /api/groundwater (India-WRIS, NWDP)
//   osm          substations, lines, villages, roads, agro-industries   /api/osm (Overpass)
//   rain         last 12 months and 10-year mean       Open-Meteo archive (ERA5), straight from the browser
//   research     Claude + web search                   /api/research (passcode)
import { store } from './lib/store.js';
import { cacheCoordParams } from './lib/cache-coords.js';

const API = import.meta.env.BASE_URL + 'api/';
const OSM_FIELDS = { power: ['substations', 'lines'], places: ['places', 'residential'], roads: ['roads'], industry: ['industries'] };
const TTL = { place: 30, landcover: 30, groundwater: 1, osm: 7, rain: 3 }; // days
const VER = { groundwater: 4 }; // bump when an API's response shape changes
const mem = new Map();
let refreshEpoch=0;

export const keyOf = ([lon, lat]) => `${lat.toFixed(4)},${lon.toFixed(4)}`;

function cached(kind, pt) {
  const k = `${kind}${VER[kind] || ''}:${keyOf(pt)}`;
  if (mem.has(k)) { const h=mem.get(k); if(Date.now()-h.t<TTL[kind]*864e5)return h.v; mem.delete(k); }
  const hit = store.get('live:' + k);
  if (hit && Date.now() - hit.t < TTL[kind] * 864e5) { mem.set(k, hit); return hit.v; }
  return null;
}
function remember(kind, pt, v) {
  const k = `${kind}${VER[kind] || ''}:${keyOf(pt)}`;
  mem.set(k, {t:Date.now(),v});
  if (!store.set('live:' + k, { t: Date.now(), v })) pruneCache();
}
function pruneCache() {
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('cbg-atlas:live:'));
    keys.slice(0, Math.ceil(keys.length / 2)).forEach(k => localStorage.removeItem(k));
  } catch { /* storage unavailable */ }
}

async function getJSON(url, opts) {
  const r = await fetch(url, opts);
  let d;
  try { d = await r.json(); } catch { throw new Error(`HTTP ${r.status}`); }
  if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}

const q = ([lon, lat]) => `lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`;
const qCache = pt => {
  const c = cacheCoordParams(pt);
  return `lat=${c.lat}&lon=${c.lon}`;
};
const FETCHERS = {
  osm: async (pt, signal) => {
    const d = await fetchWithPolicy(`${API}osm?${qCache(pt)}`, { signal }, { timeout: TIMEOUT_MS.osm });
    const failed = Object.keys(d.parts || {}).filter(k => !d.parts[k].ok);
    if (!failed.length) return d;
    try {
      const r = await fetchWithPolicy(`${API}osm?${qCache(pt)}&parts=${failed.join(',')}`, { signal }, { timeout: TIMEOUT_MS.osm, retries: 0 });
      for (const k of failed) {
        if (!r.parts[k]?.ok) continue;
        d.parts[k] = r.parts[k];
        for (const f of OSM_FIELDS[k]) d[f] = r[f];
      }
    } catch { /* keep the partial answer */ }
    return d;
  },
  rain: rainfall,
};
export const KINDS = ['place', 'landcover', 'groundwater', ...Object.keys(FETCHERS)];

// One shared request per kind/point. Each caller can abort its own wait; the upstream request is
// aborted only when every waiting caller has gone. Forced refreshes never join an older request.
const inflight = new Map();
const TIMEOUT_MS = { place: 30000, landcover: 75000, groundwater: 12000, osm: 75000, rain: 30000 };
const transient = e => e?.name === 'TimeoutError' || e instanceof TypeError || e?.status >= 500 || e?.status === 429;
const pause = (ms, signal) => new Promise((resolve, reject) => { const t = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason); }, { once: true }); });
/** Default 2 retries — Vercel Hobby cold starts often 502 once before succeeding. */
export async function fetchWithPolicy(url, opts = {}, { timeout = 60000, retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(new DOMException('Source check timed out', 'TimeoutError')), timeout);
    const onAbort = () => ctl.abort(opts.signal.reason);
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const r = await fetch(url, { ...opts, signal: ctl.signal });
      let d; try { d = await r.json(); } catch { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
      if (!r.ok || d.error) { const e = new Error(d.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
      return d;
    } catch (e) {
      const err = ctl.signal.aborted && !opts.signal?.aborted ? Object.assign(new Error('Source check timed out'), { name: 'TimeoutError' }) : e;
      if (opts.signal?.aborted || !transient(err) || attempt >= retries) throw err;
      await pause(1000 * 2 ** attempt + Math.random() * 400, opts.signal);
    } finally { clearTimeout(timer); opts.signal?.removeEventListener('abort', onAbort); }
  }
}
function joinShared(key, start, signal) {
  let entry = inflight.get(key);
  if (!entry) {
    const ctl = new AbortController();
    entry = { ctl, users: 0, promise: start(ctl.signal).finally(() => { if (inflight.get(key) === entry) inflight.delete(key); }) };
    inflight.set(key, entry);
  }
  entry.users++;
  if (!signal) return entry.promise.finally(() => entry.users--);
  return new Promise((resolve, reject) => {
    const leave = () => { entry.users--; if (entry.users <= 0) { entry.ctl.abort(signal.reason); if (inflight.get(key) === entry) inflight.delete(key); } };
    if (signal.aborted) { leave(); return reject(signal.reason); }
    const onAbort = () => { leave(); reject(signal.reason); };
    signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(v => { signal.removeEventListener('abort', onAbort); entry.users--; resolve(v); }, e => { signal.removeEventListener('abort', onAbort); entry.users--; reject(e); });
  });
}
let forceSeq = 0;
export const inflightCount = () => inflight.size;
export function load(kind, pt, { force = false, signal } = {}) {
  const hit = !force && cached(kind, pt);
  if (hit) return Promise.resolve(hit);
  const partial = v => v?.parts && Object.values(v.parts).some(p => !p.ok); // retry partial OSM answers next time
  const url = s => `${API}${kind}?${kind === 'place' ? q(pt) : qCache(pt)}${kind==='groundwater'?'&r=50&v='+VER.groundwater:''}${force||refreshEpoch?'&refresh='+(force?Date.now():refreshEpoch):''}`;
  const start = s => (kind !== 'rain' && (force || !FETCHERS[kind]) ? fetchWithPolicy(url(), { signal: s, cache: force ? 'no-store' : 'default' }, { timeout: TIMEOUT_MS[kind] || 60000, retries: kind === 'groundwater' ? 0 : 2 }) : FETCHERS[kind](pt, s))
    .then(v => { if (!partial(v)) remember(kind, pt, v); return v; });
  return joinShared(`${kind}:${keyOf(pt)}${force ? ':force:' + (++forceSeq) : ''}`, start, signal);
}
export const peek = (kind, pt) => cached(kind, pt);

async function rainfall([lon, lat], signal) {
  const end = new Date(Date.now() - 6 * 864e5), start = new Date(end);
  start.setFullYear(end.getFullYear() - 10);
  const day = d => d.toISOString().slice(0, 10);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&start_date=${day(start)}&end_date=${day(end)}&daily=precipitation_sum&timezone=Asia%2FKolkata`;
  const d = await fetchWithPolicy(url, { signal }, { timeout: TIMEOUT_MS.rain });
  const t = d.daily?.time || [], p = d.daily?.precipitation_sum || [];
  const cut = day(new Date(end - 365 * 864e5));
  let last12 = 0, total = 0, n = 0;
  t.forEach((x, i) => { const v = p[i] ?? 0; total += v; n++; if (x > cut) last12 += v; });
  return {
    source: 'Open-Meteo historical weather API (ERA5 reanalysis)', source_url: 'https://open-meteo.com/en/docs/historical-weather-api',
    last12_mm: Math.round(last12), mean_annual_mm: Math.round((total / n) * 365.25), through: day(end),
  };
}

// ---------- research agent ----------
export const researchKey = (pt, tpd) => `research:v3:${store.get('researchProvider','openai')}:${keyOf(pt)}:${tpd}`;
export const researchCached = (pt, tpd) => {const h=store.get('live:' + researchKey(pt,tpd));return h && Date.now()-Date.parse(h.searched_at)<7*864e5?h:null;};
let sessionPass = '';
store.del('researchPass');
let unlocked=false, pausedUntil=0, lastResearchError='';
if(typeof document!=='undefined')document.addEventListener('research-unlocked',e=>{if(e.detail===true)unlocked=true;});
export const researchReady=()=>unlocked&&Date.now()>=pausedUntil;
export const researchStatus=()=>Date.now()<pausedUntil?lastResearchError:unlocked?'Research unlocked. Click Run to search this pin.':'AI enrichment locked. Basic estimates do not require a passcode.';
export const setResearchPass = async value => {
  const d=await getJSON(`${API}research-session`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({passcode:value})});
  sessionPass='';unlocked=d.unlocked;pausedUntil=0;lastResearchError='';document.dispatchEvent(new CustomEvent('research-unlocked',{detail:true}));
};
export function clearLiveCache(){mem.clear();refreshEpoch=Date.now();try{for(const k of Object.keys(localStorage))if(k.startsWith('cbg-atlas:live:')&&!k.includes('research:'))localStorage.removeItem(k);}catch{/* Browser storage can be unavailable. */}}

export async function research(pt, tpd, place, context, {signal}={}) {
  let pass = sessionPass;
  if (!pass && !unlocked) {
    pass = prompt('Passcode for the AI research agent (ask the site owner):');
    if (!pass) throw new Error('Passcode needed.');
  }
  if(Date.now()<pausedUntil)throw new Error(lastResearchError);
  try {
    if(pass&&!unlocked)await setResearchPass(pass);
    const d = await getJSON(`${API}research`, {
      method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-research-passcode': pass },
      body: JSON.stringify({ lat: pt[1], lon: pt[0], tpd, place, context,provider:store.get('researchProvider','openai') }),
    });
    unlocked=true;
    store.set('live:' + researchKey(pt, tpd), d);
    return d;
  } catch (e) {
    if (/passcode/i.test(e.message)){sessionPass='';unlocked=false;}
    if(/credit|billing|quota|limit|429|502|unavailable/i.test(e.message)){pausedUntil=Date.now()+10*60000;lastResearchError='AI research paused: '+e.message+' Planning estimates remain available.';}
    throw e;
  }
}
