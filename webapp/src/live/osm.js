// Live OpenStreetMap lookups around a point via the Overpass API (free, no key).
// Public Overpass servers get busy; we try several mirrors with timeouts and cache per point.
import { km } from '../lib/geo.js';

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const cache = new Map();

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
  ['distillery', /distill|ethanol|brew|spirit|alcohol/i, 'Spent wash'],
  ['palm', /palm|oil ?palm|oilfed/i, 'POME, EFB'],
  ['dairy', /dairy|milk|creamer/i, 'Whey, effluent, dung nearby'],
  ['poultry', /poultry|hatcher|broiler|layer|chicken|egg/i, 'Poultry litter'],
  ['rice', /rice|paddy|parboil|modern rice/i, 'Husk/bran (low biogas); paddy straw nearby'],
  ['food', /food|starch|agro|fruit|vegetable|pulp|cold storage|spice|chilli|chilly/i, 'Organic process waste'],
  ['feed', /feed|fodder/i, 'Feed industry'],
  ['slaughter', /slaughter|abattoir|meat/i, 'Organic waste'],
  ['cotton', /cotton|ginning|spinning|textile/i, 'Large HT load (33 kV likely)'],
  ['minerals', /granite|cement|stone|crusher|quarry|lime|brick|steel|ferro/i, 'Large HT load (33 kV likely)'],
  ['chemical', /pharma|chemical|drug|fertili|paper/i, 'Large HT load'],
];
export const classify = t => {
  const s = [t.name, t.industrial, t.product, t.craft, t.man_made, t.operator, t.description].filter(Boolean).join(' ');
  for (const [k, re, why] of KINDS) if (re.test(s)) return { kind: k, why };
  return { kind: 'other', why: 'Industry (HT load possible)' };
};

function segDist(p, a, b) {
  // approx point-to-segment distance in km using equirectangular projection
  const k = Math.cos(p[1] * Math.PI / 180) * 111.32, l = 110.57;
  const P = [p[0] * k, p[1] * l], A = [a[0] * k, a[1] * l], B = [b[0] * k, b[1] * l];
  const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
  let t = L2 ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(P[0] - (A[0] + t * dx), P[1] - (A[1] + t * dy));
}

/** Everything the feasibility panel needs from OSM around pt. */
export async function osmAround([lon, lat], { industryKm = 25, nearKm = 6 } = {}) {
  const key = `${lon.toFixed(3)},${lat.toFixed(3)}`;
  if (cache.has(key)) return cache.get(key);
  const R = industryKm * 1000, N = nearKm * 1000, at = `${lat},${lon}`;
  const qPoints = `[out:json][timeout:30];(
    node(around:${N},${at})[place~"^(village|hamlet|town|city|suburb|isolated_dwelling)$"];
    nwr(around:${R},${at})[power~"^(substation|plant)$"];
    nwr(around:${R},${at})[man_made=works];
    nwr(around:${R},${at})[industrial];
    nwr(around:${R},${at})[landuse=industrial][name];
    nwr(around:${R},${at})[craft~"distillery|brewery"];
    nwr(around:${R},${at})[building~"^(industrial|factory)$"][name];
    nwr(around:${R},${at})[landuse=farmyard][name];
    way(around:${N},${at})[landuse=residential];
  );out center tags qt 800;`;
  const qLines = `[out:json][timeout:30];(
    way(around:${N},${at})[power~"^(line|minor_line|cable)$"];
    way(around:${N * 2},${at})[waterway~"^(river|canal)$"];
    nwr(around:${N * 2},${at})[natural=water][name];
  );out geom qt 300;`;
  const [pts, lines] = await Promise.all([overpass(qPoints), overpass(qLines).catch(() => [])]);
  const p0 = [lon, lat];
  const C = e => e.lat != null ? [e.lon, e.lat] : e.center ? [e.center.lon, e.center.lat] : null;
  const out = { villages: [], residential: [], substations: [], industries: [], lines: [], water: [], fetched: new Date().toISOString() };
  for (const e of pts) {
    const t = e.tags || {}, c = C(e); if (!c) continue;
    const d = km(p0, c);
    if (t.place) out.villages.push({ name: t.name || t['name:en'] || t.place, kind: t.place, d, c });
    else if (t.landuse === 'residential') out.residential.push({ d, c });
    else if (t.power) out.substations.push({ name: t.name || (t.power === 'plant' ? 'Power plant' : 'Substation'), voltage: t.voltage || '', operator: t.operator || '', kind: t.power, d, c });
    else { const k = classify(t); out.industries.push({ name: t.name || t.industrial || t.man_made || 'Industrial site', ...k, d, c, tags: t }); }
  }
  for (const e of lines) {
    const t = e.tags || {}; const g = e.geometry || [];
    let d = Infinity;
    for (let i = 1; i < g.length; i++) d = Math.min(d, segDist(p0, [g[i - 1].lon, g[i - 1].lat], [g[i].lon, g[i].lat]));
    if (!g.length && e.center) d = km(p0, [e.center.lon, e.center.lat]);
    if (t.power) out.lines.push({ name: t.name || '', voltage: t.voltage || '', kind: t.power, d });
    else out.water.push({ name: t.name || t.waterway || 'Water body', kind: t.waterway || 'water', d });
  }
  for (const k of ['villages', 'residential', 'substations', 'industries', 'lines', 'water']) out[k].sort((a, b) => a.d - b.d);
  cache.set(key, out);
  return out;
}

export const kvLabel = v => {
  const n = String(v || '').split(';').map(x => +x).filter(Boolean);
  return n.length ? n.map(x => x >= 1000 ? `${x / 1000} kV` : `${x} V`).join(' / ') : 'voltage not tagged';
};
