// Live OpenStreetMap context around a point: Geofabrik AP/TG snapshots first, Overpass fallback.
// GET /api/osm?lat=..&lon=..[&parts=power,places,roads,industry,water]
// Model 8.6: places + industry prefer Overture tiles (Overpass only as fallback).
import { json, fail, fetchT, pointFrom, km, kmToSegment, coordCacheKey, CACHE_7D } from './_lib/util.js';
import {withRequestBudget, requestSignal} from './_lib/upstream.js';
import {classifyLivestock} from '../shared/livestock-classify.js';
import { querySnapshot, snapshotHasLayer, statesForPoint } from './_lib/osm-infra.js';
import { inferVoltages, GATI_SHAKTI_PLACEHOLDER } from '../shared/voltage-inference.js';
import { loadOvertureNear, mergeIndustryLeads } from './_lib/overture.js';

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
    // Model 8.5.2: substations only (exclude power=plant from nearest-substation scoring).
    power: `${head}nwr${a(30000)}[power=substation];out center;way${a(12000)}[power~"^(line|minor_line|cable)$"];out geom;`,
    // Model 9.0.2: dwelling setback uses building=* footprints + landuse=residential; place nodes are amber-only.
    places: `${head}node${a(6000)}[place~"^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$"];out;way${a(3000)}[landuse=residential];out geom;way${a(1500)}[building];out center;`,
    water: `${head}(way${a(12000)}[waterway~"^(river|canal|stream)$"];nwr${a(12000)}[natural=water];nwr${a(12000)}[water];);out geom;`,
    roads: `${head}(way${a(8000)}[highway~"^(motorway|trunk|primary|secondary|tertiary)$"];way${a(8000)}[highway~"^(unclassified|residential|road)$"][surface~"^(paved|asphalt|concrete|cement|chipseal|paving_stones)$"];);out geom(${lat - 0.08},${lon - 0.085},${lat + 0.08},${lon + 0.085});`,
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
let forceOverpass = false;
export const _test = {
  overpass, classifyOverpassBody,
  reset() { partCache.clear(); forceOverpass = false; },
  setForceOverpass(v) { forceOverpass = !!v; },
};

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
  const want = new URL(request.url).searchParams.get('parts')?.split(',').filter(Boolean);
  // Livestock sources are a separate, opt-in source check so the other parts keep their time budget.
  const parts = Object.entries(queries(pt)).filter(([k]) => want ? want.includes(k) : k !== 'livestock');
  if (!parts.length) return fail('unknown parts');
  const urlParams = new URL(request.url).searchParams;
  const force=urlParams.has('refresh');
  const skipSnap = forceOverpass || urlParams.get('overpass') === '1' || urlParams.get('source') === 'overpass';
  const states = statesForPoint(pt);
  const SNAP_PARTS = new Set(['power', 'water', 'roads']);
  const OVERTURE_PARTS = new Set(['places', 'industry']);

  // One shared Overture load for places + industry (cold target ≪2 s for corridor pins).
  let overturePack = null;
  const needOverture = !skipSnap && parts.some(([k]) => OVERTURE_PARTS.has(k));
  if (needOverture) {
    try {
      overturePack = await loadOvertureNear(pt, { radiusKm: 12 });
    } catch (e) {
      overturePack = { step: 'missing', error: e.message, places: [], industryLeads: [], ms: 0 };
    }
  }

  const runPart=async([part,q],i)=>{
   const key=coordCacheKey(pt)+':'+part,old=partCache.get(key);
   if(!force&&old&&Date.now()-old.t<300000)return {status:'fulfilled',value:old.value};

   // Snapshot-first for power/water/roads — tiled 0.25° extracts; never mark ✗ when tiles exist.
   if (!skipSnap && SNAP_PARTS.has(part) && snapshotHasLayer(states, part)) {
     const snap = await querySnapshot(pt, part, { states });
     if (snap) {
       const value = {
         data: { elements: [] }, mirror: 'snapshot', ms: snap.ms || 0, fromSnapshot: true,
         fetched: snap.asOf || new Date().toISOString(),
         source: snap.source, sourceUrl: snap.sourceUrl, step: 'snapshot',
         ...(part === 'power' ? { stationRadiusKm: 30, lineRadiusKm: 12, _snap: snap } : {}),
         ...(part === 'water' || part === 'roads' ? { _snap: snap } : {}),
       };
       partCache.set(key,{value,t:Date.now()});
       if(partCache.size>150)partCache.delete(partCache.keys().next().value);
       return {status:'fulfilled',value};
     }
   }

   // Model 8.6: places + industry from Overture tiles; Overpass only when that part has no tile hits.
   if (!skipSnap && OVERTURE_PARTS.has(part) && overturePack && overturePack.step !== 'missing') {
     const hasPlaces = part === 'places' && (overturePack.places?.length > 0 || overturePack.habitation?.length > 0);
     const hasIndustry = part === 'industry' && (overturePack.industryLeads?.length > 0);
     if ((part === 'places' && hasPlaces) || (part === 'industry' && hasIndustry)) {
       const value = {
         data: { elements: [] }, mirror: 'overture', ms: overturePack.ms || 0, fromSnapshot: true, fromOverture: true,
         fetched: new Date().toISOString(),
         source: overturePack.source || 'Overture Maps', step: 'snapshot',
         _overture: overturePack,
         ...(part === 'industry' ? { radiusKm: 12 } : {}),
       };
       partCache.set(key,{value,t:Date.now()});
       if(partCache.size>150)partCache.delete(partCache.keys().next().value);
       return {status:'fulfilled',value};
     }
   }

   try{const value=await overpass(q,i,part,pt);partCache.set(key,{value,t:Date.now()});if(partCache.size>150)partCache.delete(partCache.keys().next().value);return {status:'fulfilled',value};}
   catch(e){
     // Livestock-only has no snapshot fallback. A cold instance with no cache returns 502,
     // so take one more Overpass pass while the request budget is still open.
     if(part==='livestock'&&!old&&!requestSignal()?.aborted){
       try{
         const value=await overpass(q,i+3,part,pt);
         partCache.set(key,{value,t:Date.now()});
         if(partCache.size>150)partCache.delete(partCache.keys().next().value);
         return {status:'fulfilled',value};
       }catch(e2){e=e2;}
     }
     // Prefer extract over Overpass failure (never ✗) — but not when Overpass was forced (?overpass=1 / tests).
     if (!skipSnap && SNAP_PARTS.has(part) && snapshotHasLayer(states, part)) {
       const snap = await querySnapshot(pt, part, { states });
       if (snap) {
         const value = { data: { elements: [] }, mirror: 'snapshot', ms: snap.ms || 0, fromSnapshot: true, fetched: snap.asOf || new Date().toISOString(), source: snap.source, step: 'snapshot', _snap: snap, overpassError: e.message };
         partCache.set(key,{value,t:Date.now()});
         return {status:'fulfilled',value};
       }
     }
     if (!skipSnap && OVERTURE_PARTS.has(part) && overturePack && overturePack.step !== 'missing') {
       const value = {
         data: { elements: [] }, mirror: 'overture', ms: overturePack.ms || 0, fromSnapshot: true, fromOverture: true,
         fetched: new Date().toISOString(), source: overturePack.source || 'Overture Maps', step: 'snapshot',
         _overture: overturePack, overpassError: e.message,
       };
       partCache.set(key,{value,t:Date.now()});
       return {status:'fulfilled',value};
     }
     if(old&&Date.now()-old.t<864e5)return {status:'fulfilled',value:{...old.value,stale:true,error:e.message}};
     return {status:'rejected',reason:e};
   }
  };
  const results=new Array(parts.length);let cursor=0;
  await Promise.all([0,1].map(async()=>{while(cursor<parts.length){const i=cursor++;results[i]=await runPart(parts[i],i);}}));
  const status=Object.fromEntries(parts.map(([k],i)=>[k,results[i].status==='fulfilled'?{ok:!results[i].value.stale,fromSnapshot:!!results[i].value.fromSnapshot,...results[i].value,data:undefined,_snap:undefined}:{ok:false,error:results[i].reason.message}]));
  if(!results.some(r=>r.status==='fulfilled')){
    const livestockOnly=parts.length===1&&parts[0][0]==='livestock';
    // Livestock is an optional source check. A 200 partial keeps smoke honest on unrecovered 5xx
    // while the Water/Supply panels still show the lookup as unavailable.
    if(!livestockOnly)return fail('All OSM parts unavailable: '+results.map(r=>r.reason?.message||'error').join('; '),502);
  }
  const els=results.flatMap(r=>r.status==='fulfilled'&&!r.value.fromSnapshot?(r.value.data?.elements||[]):[]);

  const substations = [], lines = [], places = [], roads = [], industries = [], water = [], livestock = [], buildings = [], wantLivestock = parts.some(([k]) => k === 'livestock');
  let residential = { d: Infinity, at: null, name: null };
  const seen = new Set();

  // Merge snapshot / Overture rows first.
  let overtureHabitation = [], overtureUsed = false, overtureHabNearest = null;
  for (let i = 0; i < parts.length; i++) {
    const [part] = parts[i], r = results[i];
    if (r.status !== 'fulfilled') continue;
    if (r.value._snap) {
      const s = r.value._snap;
      if (part === 'power') { substations.push(...(s.substations || [])); lines.push(...(s.lines || [])); }
      if (part === 'water') water.push(...(s.water || []));
      if (part === 'roads') roads.push(...(s.roads || []));
    }
    if (r.value._overture) {
      overtureUsed = true;
      const o = r.value._overture;
      if (part === 'places') {
        for (const p of o.places || []) {
          places.push({
            id: p.id || `overture:${p.at}`, name: p.name || '(unnamed)', place: p.place || 'place',
            population: '', at: p.at, d: p.d, source: p.source || 'Overture places', step: 'snapshot',
          });
        }
        // Keep habitation grid separate from OSM residential (Model 9.0.2 dwelling sources).
        if (o.habitationNearest && Number.isFinite(o.habitationNearest.km)) {
          overtureHabNearest = o.habitationNearest;
        }
        overtureHabitation = o.habitation || o.settlements || [];
      }
      if (part === 'industry') {
        const leads = mergeIndustryLeads([], o.industryLeads || [], [], 250);
        for (const lead of leads) {
          industries.push({
            id: lead.id, name: lead.name || '(unnamed works)', type: lead.type || 'Other industry',
            product: '', operator: '', at: lead.at, d: lead.d,
            source: lead.source || 'Overture places', step: 'snapshot',
          });
        }
      }
    }
  }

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
    // Model 8.5.2: exclude power=plant from nearest-substation candidates.
    if (t.power === 'substation') {
      const c = centre(el); if (!c) continue;
      substations.push({ id, kind: 'substation', name: t.name || t.operator || 'Substation', voltage_kv: kv(t.voltage), voltages_kv: String(t.voltage||'').split(';').map(Number).filter(v=>v>0).map(v=>v/1000), operator: t.operator || '', sub_type: t.substation || '', at: c, d: +km(pt, c).toFixed(2) });
    } else if (t.power === 'line' || t.power === 'minor_line' || t.power === 'cable') {
      const n = nearestOnWay(pt, el); if (!n.at) continue;
      lines.push({ id, kind: t.power, voltage_kv: kv(t.voltage), voltages_kv: String(t.voltage||'').split(';').map(Number).filter(v=>v>0).map(v=>v/1000), voltage_inferred: false, name: t.name || t.ref || '', operator: t.operator || '', geometry: (el.geometry || []).filter(Boolean).map(n => [n.lon, n.lat]), at: n.at, d: +n.d.toFixed(2) });
    } else if (t.waterway || t.natural === 'water' || t.water) {
      const n = nearestOnWay(pt, el), c = n.at || centre(el);
      if (c) water.push({
        name: t.name || t.waterway || t.water || 'Water body',
        kind: t.waterway || t.water || 'water',
        water: t.water || null,
        impounded: /^(reservoir|basin|pond|tank)$/i.test(t.water || '') || /^(reservoir|basin)$/i.test(t.waterway || ''),
        at: c, d: +(n.at ? n.d : km(pt, c)).toFixed(2),
        geometry: (el.geometry || []).filter(Boolean).map(n => [n.lon, n.lat]),
      });
    } else if (t.place) {
      const c = centre(el); if (!c || km(pt, c) > 6.5) continue;
      places.push({ id, name: t.name || t['name:en'] || '(unnamed)', place: t.place, population: t.population || '', at: c, d: +km(pt, c).toFixed(2) });
    } else if (t.building && (el.type === 'way' || el.type === 'relation' || el.center)) {
      const c = centre(el); if (!c || km(pt, c) > 1.6) continue;
      buildings.push({
        id, name: t.name || t['addr:housename'] || 'Building',
        building: t.building, at: c, d: +km(pt, c).toFixed(3),
        areaM2: null, step: 'live', source: 'OSM building=*',
      });
    } else if (t.landuse === 'residential' && el.type === 'way') {
      const ring = (el.geometry || []).filter(Boolean).map(n => [n.lon, n.lat]);
      if (ring.length > 2 && insideRing(pt, ring)) residential = { d: 0, at: pt, name: t.name || null, basis: 'residential' };
      const n = nearestOnWay(pt, el);
      if (n.d < residential.d) residential = { d: n.d, at: n.at, name: t.name || null, basis: 'residential' };
    } else if (t.highway) {
      const surface = String(t.surface || '').toLowerCase();
      const pavedDistrict = /^(unclassified|residential|road)$/.test(t.highway)
        && /^(paved|asphalt|concrete|cement|chipseal|paving_stones)$/.test(surface);
      if (!/^(motorway|trunk|primary|secondary|tertiary)$/.test(t.highway) && !pavedDistrict) continue;
      const n = nearestOnWay(pt, el); if (!n.at || n.d > 10.5) continue;
      roads.push({ id, class: t.highway, name: t.name || '', ref: t.ref || '', surface: t.surface || null, at: n.at, d: +n.d.toFixed(2) });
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
  // Border pins load AP+TG snapshots; collapse duplicate osm ids before the top-N cut.
  const dedupeById = (list) => {
    const seen = new Set();
    return list.filter(x => {
      const id = x.id || `${x.at?.[0]},${x.at?.[1]},${x.name || ''}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };
  // Model 8.6: infer missing voltages (labelled estimate + DISCOM check); never silent.
  const inferred = inferVoltages(dedupeById(substations), dedupeById(lines));
  const pickSubstations = (list, n = 12) => {
    const deduped = list.sort(byD);
    const withV = deduped.filter(s => Number.isFinite(s.voltage_kv) && s.voltage_kv > 0 && !s.voltage_inferred);
    const pick = [];
    for (const s of withV) { if (pick.length >= Math.min(8, n)) break; pick.push(s); }
    for (const s of deduped) {
      if (pick.length >= n) break;
      if (!pick.some(p => p.id === s.id)) pick.push(s);
    }
    return pick.sort(byD);
  };
  const lineClasses = [
    ['220 kV and above', l => l.voltage_kv >= 220], ['132 kV', l => l.voltage_kv >= 100 && l.voltage_kv < 220],
    ['33 kV / 66 kV', l => l.voltage_kv >= 30 && l.voltage_kv < 100], ['11 kV', l => l.voltage_kv > 5 && l.voltage_kv < 30],
    ['Voltage not tagged / inferred', l => l.voltage_kv == null || l.voltage_inferred],
  ];
  const roadClasses = [['National / state highway', r => /motorway|trunk|primary/.test(r.class)], ['Secondary road', r => r.class === 'secondary'], ['Tertiary road', r => r.class === 'tertiary'], ['Paved district road', r => /unclassified|residential|^road$/.test(r.class)]];
  const fromSnap = Object.values(status).some(s => s.fromSnapshot);
  const allSnapPartsOk = ['power', 'water', 'roads'].every(p => !status[p] || status[p].ok);
  const ssOut = pickSubstations(inferred.substations, 12);
  const linesOut = inferred.lines.sort(byD).slice(0, 50);
  const sourceBits = [];
  if (Object.values(status).some(s => s.fromSnapshot && s.mirror !== 'overture')) sourceBits.push('Geofabrik AP/TG 0.25° tiles');
  if (overtureUsed) sourceBits.push('Overture places/habitation');
  if (!fromSnap) sourceBits.push('Overpass API');

  return json({
    source: sourceBits.length
      ? `OpenStreetMap / Overture via ${sourceBits.join(' + ')} (Overpass fallback)`
      : 'OpenStreetMap contributors via Overpass API',
    step: fromSnap || overtureUsed ? 'snapshot' : 'live',
    parts: status, fetched: new Date().toISOString(),
    substations: ssOut,
    water: dedupeById(water).sort(byD).slice(0,20),
    powerLines: linesOut,
    lines: lineClasses.map(([label, fn]) => ({ label, nearest: nearestWhere(linesOut, fn) })).filter(x => x.nearest),
    voltageInference: {
      inferredCount: ssOut.filter(s => s.voltage_inferred).length + linesOut.filter(l => l.voltage_inferred).length,
      discomCheckRequired: ssOut.some(s => s.discomCheck) || linesOut.some(l => l.discomCheck),
      note: 'Untagged voltages are labelled estimate from nearest tagged neighbour; confirm with DISCOM feasibility letter.',
    },
    gati_shakti: GATI_SHAKTI_PLACEHOLDER,
    places: places.sort(byD).slice(0, 10),
    buildings: buildings.sort(byD).slice(0, 40),
    habitation: overtureHabitation.slice(0, 200),
    habitationNearest: overtureHabNearest,
    residential: isFinite(residential.d) ? { ...residential, d: +residential.d.toFixed(2), basis: residential.basis || 'residential' } : null,
    roads: roadClasses.map(([label, fn]) => ({ label, nearest: nearestWhere(dedupeById(roads), fn) })).filter(x => x.nearest),
    livestockCount: livestock.length, livestockTruncated: livestock.length > 150,
    livestock: dedupeLivestock(livestock).sort(byD).slice(0, 150),
    industryCount: industries.length, industryTruncated: industries.length>60,
    industries: industries.sort(byD).slice(0, 60),
    partial: !(allSnapPartsOk && Object.values(status).every(s => s.ok)),
  }, { cache: !want && allSnapPartsOk && Object.values(status).every(s => s.ok) ? CACHE_7D : 0, swr: CACHE_7D });
}
