// Live site data: fetched when a point is analysed, cached per point in memory and localStorage.
//   place        village / mandal / district           /api/place      (Nominatim)
//   landcover    crops, rangeland, bare ground ha      /api/landcover  (Esri / Impact Observatory 10 m, latest year)
//   groundwater  well depths (CGWB + state telemetry), mandal category   /api/groundwater (India-WRIS, NWDP)
//   osm          substations, lines, villages, roads, agro-industries   /api/osm (Overpass)
//   rain         last 12 months and 10-year mean       Open-Meteo archive (ERA5), straight from the browser
//   research     Claude + web search                   /api/research (passcode)
import { store } from './lib/store.js';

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
const FETCHERS = {
  place: pt => getJSON(`${API}place?${q(pt)}`),
  landcover: pt => getJSON(`${API}landcover?${q(pt)}`),
  groundwater: pt => getJSON(`${API}groundwater?${q(pt)}&r=50&v=${VER.groundwater}`),
  osm: async pt => {
    const d = await getJSON(`${API}osm?${q(pt)}`);
    const failed = Object.keys(d.parts || {}).filter(k => !d.parts[k].ok);
    if (!failed.length) return d;
    try {
      const r = await getJSON(`${API}osm?${q(pt)}&parts=${failed.join(',')}`);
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
export const KINDS = Object.keys(FETCHERS);

const inflight = new Map();
export function load(kind, pt, { force = false, signal } = {}) {
  const hit = !force && cached(kind, pt);
  if (hit) return Promise.resolve(hit);
  const k = `${kind}:${keyOf(pt)}${force||signal?":"+Date.now()+":"+Math.random():""}`;
  if (!inflight.has(k)) {
    const partial = v => v?.parts && Object.values(v.parts).some(p => !p.ok); // retry partial OSM answers next time
    const fetcher = force || signal ? getJSON(`${API}${kind}?${q(pt)}${kind==='groundwater'?'&r=50&v='+VER.groundwater:''}${force||refreshEpoch?'&refresh='+(force?Date.now():refreshEpoch):''}`,{signal,cache:force?'no-store':'default'}) : FETCHERS[kind](pt);
    inflight.set(k, fetcher.then(v => { if (!partial(v)) remember(kind, pt, v); return v; }).finally(() => inflight.delete(k)));
  }
  return inflight.get(k);
}
export const peek = (kind, pt) => cached(kind, pt);

async function rainfall([lon, lat]) {
  const end = new Date(Date.now() - 6 * 864e5), start = new Date(end);
  start.setFullYear(end.getFullYear() - 10);
  const day = d => d.toISOString().slice(0, 10);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&start_date=${day(start)}&end_date=${day(end)}&daily=precipitation_sum&timezone=Asia%2FKolkata`;
  const d = await getJSON(url);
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
export const researchStatus=()=>Date.now()<pausedUntil?lastResearchError:unlocked?'Automatic AI enrichment enabled for this session.':'AI enrichment locked. Basic estimates do not require a passcode.';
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
    if(/credit|billing|quota|limit|429|502|unavailable/i.test(e.message)){pausedUntil=Date.now()+10*60000;lastResearchError='Automatic AI paused: '+e.message+' Planning estimates remain available.';}
    throw e;
  }
}
