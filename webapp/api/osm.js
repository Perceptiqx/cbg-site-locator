// Live OpenStreetMap context around a point via Overpass: power, settlements, roads, agro-industries.
// GET /api/osm?lat=..&lon=..[&parts=power,places,roads,industry]
import { json, fail, fetchT, pointFrom, km, kmToSegment } from './_lib/util.js';
import {withRequestBudget} from './_lib/upstream.js';
import {classifyLivestock} from '../shared/livestock-classify.js';

const MIRRORS = [
  'https://ovp.dresel.systems/api-as/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

// Industry bbox scans avoid four expensive repeated around-geometry searches.
// Final results are distance-filtered back to the requested circle.
export function industryQuery([lon,lat],radiusKm=50){
 const dy=radiusKm/111.32,dx=radiusKm/(111.32*Math.max(.01,Math.cos(lat*Math.PI/180)));
 const box=[Math.max(-90,lat-dy),Math.max(-180,lon-dx),Math.min(90,lat+dy),Math.min(180,lon+dx)].join(',');
 return '[out:json][timeout:25];(nwr('+box+')[industrial];nwr('+box+')[man_made=works];nwr('+box+')[landuse=industrial][name];nwr('+box+')[craft~"^(sugar|oil_mill|rice|dairy|mill)$"];);out center;';
}
// Goshalas, dairy and cattle farms: tagged features plus name matches on a few tag families (a bare name scan of a 50 km box is too slow).
export function livestockQuery([lon,lat],radiusKm=50){
 const dy=radiusKm/111.32,dx=radiusKm/(111.32*Math.max(.01,Math.cos(lat*Math.PI/180)));
 const b=[Math.max(-90,lat-dy),Math.max(-180,lon-dx),Math.min(90,lat+dy),Math.min(180,lon+dx)].join(',');
 const gosh='["name"~"gau ?-?shala|go ?-?shala|go ?-?sala|gau ?sadan|pinjra ?pol|panjrapol",i]',farm='["name"~"dairy farm|milk farm|cow farm|buffalo farm|cattle farm|cattle unit|cow shelter",i]';
 return '[out:json][timeout:25];(nwr('+b+')[amenity=animal_shelter];nwr('+b+')[amenity=animal_breeding];nwr('+b+')[building=cowshed];nwr('+b+')[landuse=farmyard][animal~"cow|cattle|buffalo"];nwr('+b+')[farm=dairy];nwr('+b+')'+gosh+';nwr('+b+')[landuse=farmyard]'+farm+';nwr('+b+')[building~"^(farm|farm_auxiliary|barn)$"]'+farm+';);out center;';
}
// Independent parts run with at most two upstream operations.
function queries([lon, lat]) {
  const a = (r) => `(around:${r},${lat},${lon})`;
  const head = '[out:json][timeout:22];';
  return {
    power: `${head}nwr${a(30000)}[power~"^(substation|plant)$"];out center;way${a(12000)}[power~"^(line|minor_line|cable)$"];out geom;`,
    places: `${head}node${a(6000)}[place~"^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$"];out;way${a(3000)}[landuse=residential];out geom;`,
    water: `${head}(way${a(12000)}[waterway~"^(river|canal|stream)$"];nwr${a(12000)}[natural=water][name];);out geom;`,
    roads: `${head}way${a(8000)}[highway~"^(motorway|trunk|primary|secondary|tertiary)$"];out geom(${lat - 0.08},${lon - 0.085},${lat + 0.08},${lon + 0.085});`,
    industry: industryQuery([lon,lat]),
    livestock: livestockQuery([lon,lat]),
  };
}

// Independent parts, bounded failover and last-good data; never mark a timeout complete.
const partCache=new Map();
/** Parse an Overpass body only when status/content-type look like JSON; otherwise provider_busy. */
export function classifyOverpassBody(r, text) {
  const ct = (r.headers?.get?.('content-type') || '').toLowerCase();
  const snippet = String(text || '').trim().slice(0, 120);
  const looksJson = ct.includes('json') || ct.includes('javascript') || /^\s*[{[]/.test(text || '');
  if (!r.ok) {
    if (!looksJson) return { busy: true, error: `provider_busy HTTP ${r.status}: ${snippet}` };
    return { busy: false, error: `HTTP ${r.status}` };
  }
  if (!looksJson) return { busy: true, error: `provider_busy: ${snippet}` };
  try {
    const data = JSON.parse(text);
    if (data.remark || !Array.isArray(data.elements)) return { busy: false, error: data.remark || 'Malformed Overpass response', data };
    return { busy: false, data };
  } catch {
    return { busy: true, error: `provider_busy: ${snippet}` };
  }
}

async function overpass(q, seed = 0, part, pt) {
  const errors = [], t0 = Date.now();
  let allBusy = true;
  const heavy = part === 'industry' || part === 'livestock';
  const fetchMs = heavy ? 28000 : 6500;
  for (let n = 0; n < 3; n++) {
    const hostURL = MIRRORS[n === 0 ? 0 : 1 + ((seed + n - 1) % (MIRRORS.length - 1))], host = new URL(hostURL).host;
    const query = n === 2
      ? (part === 'industry' ? industryQuery(pt, 15) : part === 'livestock' ? livestockQuery(pt, 15) : q.replaceAll('around:30000', 'around:15000').replaceAll('around:12000', 'around:6000'))
      : q;
    // Keep short timeouts for light parts; livestock/industry keep their 25 s server budget.
    const dataQ = heavy ? query : query.replace('[timeout:22]', '[timeout:5]').replace('[timeout:25]', '[timeout:5]');
    try {
      const r = await fetchT(hostURL, { method: 'POST', body: new URLSearchParams({ data: dataQ }), headers: { accept: 'application/json' } }, fetchMs);
      const text = await r.text();
      const parsed = classifyOverpassBody(r, text);
      if (parsed.busy) { errors.push(host + ': ' + parsed.error); continue; }
      allBusy = false;
      if (parsed.error) throw Error(parsed.error);
      return {
        data: parsed.data, mirror: host, ms: Date.now() - t0, limited: n === 2,
        ...(heavy ? { radiusKm: n === 2 ? 15 : 50 } : part === 'power' ? { stationRadiusKm: n === 2 ? 15 : 30, lineRadiusKm: n === 2 ? 6 : 12 } : {}),
        fetched: new Date().toISOString(),
      };
    } catch (e) {
      allBusy = false;
      errors.push(host + ': ' + e.message);
    }
  }
  if (allBusy) throw Error('provider busy, retry: ' + errors.map(e => e.slice(0, 160)).join('; '));
  throw Error(errors.join('; '));
}
export const _test = { overpass, classifyOverpassBody, reset() { partCache.clear(); } };

const kv = v => {
  const n = String(v || '').split(/[;,]/).map(s => parseFloat(s)).filter(isFinite);
  return n.length ? Math.max(...n) / 1000 : null; // kV
};
const centre = el => el.type === 'node' ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : el.geometry?.[0] ? [el.geometry[0].lon, el.geometry[0].lat] : null;

function nearestOnWay(pt, el) {
  const g = (el.geometry || []).map(n => n && [n.lon, n.lat]); // bbox-clipped ways have null gaps
  let best = { d: Infinity, at: null };
  for (let i = 1; i < g.length; i++) { if (!g[i - 1] || !g[i]) continue; const s = kmToSegment(pt, g[i - 1], g[i]); if (s.d < best.d) best = s; }
  for (const p of g) if (p && best.at === null) { const d = km(pt, p); if (d < best.d) best = { d, at: p }; }
  return best;
}

function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function industryType(t) {
  const s = `${t.name || ''} ${t.industrial || ''} ${t.product || ''} ${t.craft || ''}`.toLowerCase();
  if (/sugar|jaggery/.test(s)) return 'Sugar mill (press mud, bagasse)';
  if (/distiller|ethanol/.test(s)) return 'Distillery (spent wash)';
  if (/rice/.test(s)) return 'Rice mill (husk, bran)';
  if (/palm/.test(s)) return 'Oil palm mill (POME, EFB)';
  if (/dairy|milk/.test(s)) return 'Dairy processing (organic effluent)';
  if (/feed.?mill|animal.?feed|cattle.?feed/.test(s)) return 'Feed mill';
  if (/poultry|hatcher|broiler/.test(s)) return 'Poultry';
  if (/oil ?mill|solvent/.test(s)) return 'Oil mill (de-oiled cake)';
  if (/starch|maize/.test(s)) return 'Starch / maize (cobs, effluent)';
  if (/cotton|ginning/.test(s)) return 'Cotton ginning (stalks, waste)';
  if (/cold storage|food|agro/.test(s)) return 'Food / agro processing';
  return 'Other industry';
}

// One place is often mapped as a node and a way; keep one record per kind, name and 250 m.
function dedupeLivestock(list){
 const out=[];
 for(const s of list.sort((a,b)=>a.d-b.d)){
  const nm=String(s.name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!out.some(o=>o.kind===s.kind&&(o.name?String(o.name).toLowerCase().replace(/[^a-z0-9]/g,''):'')===nm&&km(o.at,s.at)<.25))out.push(s);
 }
 return out;
}
export const GET=request=>withRequestBudget(()=>handle(request),42000);
async function handle(request) {
  const pt = pointFrom(request.url);
  if (!pt) return fail('lat and lon are required');
  const want = new URL(request.url).searchParams.get('parts')?.split(',');
  // Livestock sources are a separate, opt-in source check so the other parts keep their time budget.
  const parts = Object.entries(queries(pt)).filter(([k]) => want ? want.includes(k) : k !== 'livestock');
  if (!parts.length) return fail('unknown parts');
  const force=new URL(request.url).searchParams.has('refresh');
  const runPart=async([part,q],i)=>{
   const key=pt.map(v=>v.toFixed(4)).join(',')+':'+part,old=partCache.get(key);
   if(!force&&old&&Date.now()-old.t<300000)return {status:'fulfilled',value:old.value};
   try{const value=await overpass(q,i,part,pt);partCache.set(key,{value,t:Date.now()});if(partCache.size>150)partCache.delete(partCache.keys().next().value);return {status:'fulfilled',value};}
   catch(e){if(old&&Date.now()-old.t<864e5)return {status:'fulfilled',value:{...old.value,stale:true,error:e.message}};return {status:'rejected',reason:e};}
  };
  const results=new Array(parts.length);let cursor=0;
  await Promise.all([0,1].map(async()=>{while(cursor<parts.length){const i=cursor++;results[i]=await runPart(parts[i],i);}}));
  const status=Object.fromEntries(parts.map(([k],i)=>[k,results[i].status==='fulfilled'?{ok:!results[i].value.stale,...results[i].value,data:undefined}:{ok:false,error:results[i].reason.message}]));
  if(!results.some(r=>r.status==='fulfilled'))return fail('All OSM parts unavailable: '+results.map(r=>r.reason.message).join('; '),502);
  const els=results.flatMap(r=>r.status==='fulfilled'?r.value.data.elements:[]);

  const substations = [], lines = [], places = [], roads = [], industries = [], water = [], livestock = [], wantLivestock = parts.some(([k]) => k === 'livestock');
  let residential = { d: Infinity, at: null, name: null };
  const seen = new Set();
  for (const el of els) {
    const t = el.tags || {}, id = `${el.type}/${el.id}`;
    if (seen.has(id)) continue; seen.add(id);
    const lv = wantLivestock && !t.power && !t.waterway ? classifyLivestock(t) : null;
    if (lv) {
      const c = centre(el); if (!c) continue;
      const d = km(pt, c); if (d > (status.livestock?.radiusKm || 50)) continue;
      livestock.push({ id, name: t.name || t['name:en'] || '', kind: lv.kind, head: lv.head, operator: t.operator || '', at: c, d: +d.toFixed(2) });
      continue;
    }
    if (t.power === 'substation' || t.power === 'plant') {
      const c = centre(el); if (!c) continue;
      substations.push({ id, kind: t.power, name: t.name || t.operator || (t.power === 'plant' ? 'Power plant' : 'Substation'), voltage_kv: kv(t.voltage), voltages_kv: String(t.voltage||'').split(';').map(Number).filter(v=>v>0).map(v=>v/1000), operator: t.operator || '', sub_type: t.substation || t['plant:source'] || '', at: c, d: +km(pt, c).toFixed(2) });
    } else if (t.power === 'line' || t.power === 'minor_line' || t.power === 'cable') {
      const n = nearestOnWay(pt, el); if (!n.at) continue;
      lines.push({ id, kind: t.power, voltage_kv: kv(t.voltage), voltages_kv: String(t.voltage||'').split(';').map(Number).filter(v=>v>0).map(v=>v/1000), voltage_inferred: false, name: t.name || t.ref || '', operator: t.operator || '', geometry: (el.geometry || []).filter(Boolean).map(n => [n.lon, n.lat]), at: n.at, d: +n.d.toFixed(2) });
    } else if (t.waterway || t.natural === 'water') {
      const n = nearestOnWay(pt, el), c = n.at || centre(el); if (c) water.push({name:t.name || t.waterway || 'Water body',kind:t.waterway || 'water',at:c,d:+(n.at?n.d:km(pt,c)).toFixed(2),geometry:(el.geometry||[]).filter(Boolean).map(n=>[n.lon,n.lat])});
    } else if (t.place) {
      const c = centre(el); if (!c || km(pt, c) > 6.5) continue;
      places.push({ id, name: t.name || t['name:en'] || '(unnamed)', place: t.place, population: t.population || '', at: c, d: +km(pt, c).toFixed(2) });
    } else if (t.landuse === 'residential' && el.type === 'way') {
      const ring = (el.geometry || []).filter(Boolean).map(n => [n.lon, n.lat]);
      if (ring.length > 2 && insideRing(pt, ring)) residential = { d: 0, at: pt, name: t.name || null };
      const n = nearestOnWay(pt, el);
      if (n.d < residential.d) residential = { d: n.d, at: n.at, name: t.name || null };
    } else if (t.highway) {
      if (!/^(motorway|trunk|primary|secondary|tertiary)$/.test(t.highway)) continue;
      const n = nearestOnWay(pt, el); if (!n.at || n.d > 10.5) continue;
      roads.push({ id, class: t.highway, name: t.name || '', ref: t.ref || '', at: n.at, d: +n.d.toFixed(2) });
    } else if (t.amenity || t.shop || t.office || t.tourism || t.leisure || /bus (depot|stand)/i.test(t.name || '')) {
      continue; // name matches like "Food Court" or "Milk Booth" are not feedstock sources
    } else {
      if (!parts.some(([k]) => k === 'industry')) continue;
      const c = centre(el); if (!c) continue;
      const d = km(pt, c); if (d > (status.industry?.radiusKm||50)) continue;
      industries.push({ id, name: t.name || t.operator || '(unnamed works)', type: industryType(t), product: t.product || '', operator: t.operator || '', at: c, d: +d.toFixed(2) });
    }
  }

  const byD = (a, b) => a.d - b.d;
  const nearestWhere = (list, fn) => list.filter(fn).sort(byD)[0] || null;
  const lineClasses = [
    ['220 kV and above', l => l.voltage_kv >= 220], ['132 kV', l => l.voltage_kv >= 100 && l.voltage_kv < 220],
    ['33 kV / 66 kV', l => l.voltage_kv >= 30 && l.voltage_kv < 100], ['11 kV', l => l.voltage_kv > 5 && l.voltage_kv < 30],
    ['Voltage not tagged', l => l.voltage_kv == null],
  ];
  const roadClasses = [['National / state highway', r => /motorway|trunk|primary/.test(r.class)], ['Secondary road', r => r.class === 'secondary'], ['Tertiary road', r => r.class === 'tertiary']];

  return json({
    source: 'OpenStreetMap contributors via Overpass API', parts: status, fetched: new Date().toISOString(),
    substations: substations.sort(byD).slice(0, 12),
    water: water.sort(byD).slice(0,20),
    powerLines: lines.sort(byD).slice(0,50),
    lines: lineClasses.map(([label, fn]) => ({ label, nearest: nearestWhere(lines, fn) })).filter(x => x.nearest),
    places: places.sort(byD).slice(0, 10),
    residential: isFinite(residential.d) ? { ...residential, d: +residential.d.toFixed(2) } : null,
    roads: roadClasses.map(([label, fn]) => ({ label, nearest: nearestWhere(roads, fn) })).filter(x => x.nearest),
    livestockCount: livestock.length, livestockTruncated: livestock.length > 150,
    livestock: dedupeLivestock(livestock).sort(byD).slice(0, 150),
    industryCount: industries.length, industryTruncated: industries.length>60,
    industries: industries.sort(byD).slice(0, 60),
  }, { cache: !want && Object.values(status).every(s => s.ok) ? 43200 : 0 });
}
