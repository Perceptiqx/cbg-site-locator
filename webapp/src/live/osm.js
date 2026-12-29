/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Live OpenStreetMap lookups around a point via the Overpass API (free, no key).
// Public Overpass servers get busy; we try several mirrors with timeouts and cache per point.
import { km } from '../lib/geo.js';
import { cacheCoordParams } from '../lib/cache-coords.js';

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const cache = new Map();
let refreshEpoch=0;

async function overpass(q, ms = 35000) {
  let last;
  for (const u of MIRRORS) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: c.signal });
      clearTimeout(t);
      if (r.ok) return (await r.json()).elements || [];
      last = new Error(`${new URL(u).host}: HTTP ${r.status}`);
    } catch (e) { clearTimeout(t); last = new Error(`${new URL(u).host}: ${e.name === 'AbortError' ? 'timeout' : e.message}`); }
  }
  throw last || new Error('Overpass unavailable');
}

// Industry classifier: what kind of feedstock or load each feature hints at.
const KINDS = [
  ['sugar', /sugar|cane/i, 'Press mud, cane trash'],
  ['distillery', /distill|ethanol|brew|spirit|alcohol/i, 'Spent wash lead; check existing treatment and reuse'],
  ['palm', /palm|oil ?palm|oilfed/i, 'POME, EFB'],
  ['dairy', /dairy|milk|creamer/i, 'Whey / organic effluent lead; processor does not prove dung supply'],
  ['poultry', /poultry|hatcher|broiler|layer|chicken|egg/i, 'Poultry litter'],
  ['rice', /rice|paddy|parboil|modern rice/i, 'Husk/bran (low biogas); paddy straw nearby'],
  ['food', /food|starch|agro|fruit|vegetable|pulp|cold storage|spice|chilli|chilly/i, 'Organic process waste'],
  ['feed', /feed|fodder/i, 'Feed processing losses lead; a feed mill does not prove poultry litter supply'],
  ['slaughter', /slaughter|abattoir|meat/i, 'Organic waste'],
  ['cotton', /cotton|ginning|spinning|textile/i, 'Potential gas-buyer / utility lead; voltage and spare capacity unverified'],
  ['minerals', /granite|cement|stone|crusher|quarry|lime|brick|steel|ferro/i, 'Potential gas-buyer / utility lead; no digestible residue assumed'],
  ['chemical', /pharma|chemical|drug|fertili|paper/i, 'Potential buyer / utility lead; waste compatibility requires analysis'],
];
export const classify = t => {
  const s = [t.name, t.industrial, t.product, t.craft, t.man_made, t.operator, t.description].filter(Boolean).join(' ');
  for (const [k, re, why] of KINDS) if (re.test(s)) return { kind: k, why };
  return { kind: 'other', why: 'Activity, residues and utility connection unverified' };
};

function segDist(p, a, b) {
  // approx point-to-segment distance in km using equirectangular projection
  const k = Math.cos(p[1] * Math.PI / 180) * 111.32, l = 110.57;
  const P = [p[0] * k, p[1] * l], A = [a[0] * k, a[1] * l], B = [b[0] * k, b[1] * l];
  const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
  let t = L2 ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(P[0] - (A[0] + t * dx), P[1] - (A[1] + t * dy));
}

/** Map /api/osm JSON (same shape the browser fetch returns) → feasibility `live.osm`. */
export function osmAroundFromApiBody(d) {
  if (!d || d.error) throw new Error(d?.error || 'OSM body invalid');
  return {
    fetched: d.fetched,
    parts: d.parts,
    industryCount: d.industryCount ?? d.industries?.length ?? 0,
    industryTruncated: !!d.industryTruncated,
    errors: Object.entries(d.parts || {}).filter(([, v]) => !v.ok || v.limited).map(([k, v]) => `${k}: ${v.error || 'Reduced search radius after fallback'}`),
    villages: (d.places || []).map(x => ({ ...x, c: x.at, kind: x.place })),
    residential: d.residential ? [{ ...d.residential, c: d.residential.at }] : [],
    substations: (d.substations || []).map(x => ({ ...x, c: x.at, voltage: x.voltage_kv == null ? '' : String(x.voltage_kv * 1000) })),
    industries: (d.industries || []).map(x => ({ ...x, c: x.at, ...classify({ name: x.name, industrial: x.type, product: x.product }) })),
    lines: (d.powerLines || []).map(x => ({ ...x, c: x.at, voltage: x.voltage_kv == null ? '' : String(x.voltage_kv * 1000) })),
    water: (d.water || []).map(x => ({ ...x, c: x.at })),
    roads: (d.roads || []).map(x => ({ ...x, c: x.at, class: x.class || x.highway })),
  };
}

/** Everything the feasibility panel needs from OSM around pt. */
export async function osmAround(pt, { signal, force = false } = {}) {
  const key = `${pt}`;
  if(!force && cache.has(key) && Date.now()-cache.get(key).t<300000)return cache.get(key).v;
  const q=new URLSearchParams({...cacheCoordParams(pt),parts:'power,places,industry,water,roads',...(force||refreshEpoch?{refresh:force?Date.now():refreshEpoch}: {})});
  const r=await fetch(`${import.meta.env.BASE_URL}api/osm?${q}`,{signal,cache:force?'no-store':'default'});
  const d=await r.json();if(!r.ok||d.error)throw new Error(d.error||`OSM HTTP ${r.status}`);
  const out = osmAroundFromApiBody(d);
  if(Object.values(d.parts||{}).every(p=>p.ok&&!p.limited))cache.set(key,{t:Date.now(),v:out});return out;
}
export const clearOsmCache=()=>{cache.clear();refreshEpoch=Date.now();};

export const kvLabel = v => {
  const n = String(v || '').split(';').map(x => +x).filter(Boolean);
  return n.length ? n.map(x => x >= 1000 ? `${x / 1000} kV` : `${x} V`).join(' / ') : 'voltage not tagged';
};
