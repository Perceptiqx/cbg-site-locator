// Site focus on the map: everything inside the analysis radius around a site.
// Dims the map outside the radius, shades farmland and convertible open land (satellite land cover),
// and highlights gas network points, mills, substations and groundwater wells with distances.
import {LIVESTOCK_LABEL} from '../shared/livestock-classify.js';
import { app } from './app.js';
import { circle, km, destination } from './lib/geo.js';
import { setFocus, setFocusView, clearFocus, setPinRings } from './mapcore.js';
import { toAcres } from './live/landcover.js';
import { landAreaAt } from './land-accounts.js';
import {mergeIndustryLeads,selectIndustries} from '../shared/industry-model.js';

export const LAND_STYLE = {
  farm: { label: 'Farmland (Napier on lease or contract)', color: [124, 179, 66], hex: '#7cb342', classes: [40] },
  open: { label: 'Grass, scrub, fallow (convertible)', color: [255, 167, 38], hex: '#ffa726', classes: [20, 30, 60] },
};
export const GROUPS = {
  gas: { label: 'Gas network', hex: '#0b8043' },
  feed: { label: 'Mills and feedstock', hex: '#a142f4' },
  industry: {label:'Industry intelligence',hex:'#7b61a8'},
  grid: {label:'Government gas segments',hex:'#168d7b'},
  farms: { label: 'Farm parcels', hex: '#7cb342' },
  power: { label: 'Substations / lines', hex: '#f9ab00' },
  water: { label: 'Groundwater wells', hex: '#1967d2' },
  plants: { label: 'Other CBG plants', hex: '#e8710a' },
  livestock: { label: 'Goshalas and dairy farms', hex: '#8d6e63' },
};
const SRC_KIND = {
  sugar: ['feed', '#a142f4', 'Sugar mill'], palm: ['feed', '#e8710a', 'Oil palm mill'], distillery: ['feed', '#c5221f', 'Distillery'],
  dairy: ['feed', '#1e8e3e', 'Dairy'], substation: ['power', '#f9ab00', 'Substation'], irrigation: ['water', '#12b5cb', 'Irrigation'],
};
export const depthColor = d => (d <= 5 ? '#1967d2' : d <= 10 ? '#4285f4' : d <= 20 ? '#f9ab00' : '#d93025');

const pt = (c, props) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c } });
const short = s => (s.length > 28 ? s.slice(0, 27) + '…' : s);
const dist = d => (d < 10 ? d.toFixed(1) : Math.round(d)) + ' km';

function maskFC(center, r) {
  const hole = circle(center, r).geometry.coordinates[0]; // clockwise: a hole inside the counter-clockwise outer ring
  const [lon, lat] = center, B = 6;
  const outer = [[lon - B, lat - B], [lon + B, lat - B], [lon + B, lat + B], [lon - B, lat + B], [lon - B, lat - B]];
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [outer, hole] } }] };
}

/** All points of interest inside r km, each with group, color, label and distance. */
export function pointsWithin(center, r, { gw, osm, industries, utilities, farms=[], livestock } = {}) {
  const out = [];
  const add = (c, group, color, name, kind, rank, extra = {}) => {
    const d = km(center, c); if (d > r) return;
    out.push(pt(c, { group, color, name, kind, d: +d.toFixed(2), rank, label: `${short(name)} · ${dist(d)}`, ...extra }));
  };
  const feats = id => app.raw[id]?.features || [];
  for (const f of feats('ipsv')) add(f.geometry.coordinates, 'gas', f.properties.tapoff ? '#0b8043' : '#81c995', `${f.properties.tapoff ? 'GAIL tap-off' : 'GAIL valve'} ${f.properties.name || f.properties.code || ''}`, f.properties.tapoff ? 'GAIL tap-off' : 'GAIL IP/SV', f.properties.tapoff ? 1 : 3, { size: f.properties.tapoff ? 9 : 6 });
  for (const f of feats('cgs')) add(f.geometry.coordinates, 'gas', '#7627bb', `CGS ${f.properties.name || ''}`, 'City gate station', 1, { size: 8 });
  for (const f of feats('mother')) add(f.geometry.coordinates, 'gas', '#174ea6', `Mother station ${f.properties.name || ''}`, 'Mother station', 2);
  for (const f of feats('cng')) add(f.geometry.coordinates, 'gas', '#1a73e8', f.properties.name || 'CNG station', 'CNG station', 4, { size: 5 });
  for (const f of feats('plants')) add(f.geometry.coordinates, 'plants', '#e8710a', `${f.properties.name || 'CBG plant'} (${f.properties.tpd ?? '?'} TPD)`, 'Registered CBG plant', 3);
  for (const f of feats('kvks')) add(f.geometry.coordinates, 'plants', '#00695c', f.properties.name || 'KVK', 'Krishi Vigyan Kendra', 4, { size: 7, mapped_plants: f.properties.mapped_plants, host: f.properties.host, district: f.properties.district, state: f.properties.state, primary_plant: f.properties.primary_plant });
  for (const f of feats('sources')) {
    // Industry records are drawn from the selected pin's industry list below; only researched references here.
    const k = f.properties.origin === 'reference' && SRC_KIND[f.properties.kind]; if (!k) continue;
    add(f.geometry.coordinates, k[0], k[1], f.properties.name, k[2], 2, { size: 8 });
  }
  for (const s of osm?.substations || []) if (s.kind === 'substation') add(s.c, 'power', '#f9ab00', s.name, 'Substation ('+(s.source||'OSM')+')', 3, { size: 6 });
  for(const s of osm?.lines||[])if(s.c)add(s.c,'power','#f9ab00',`${s.voltage_kv??'?'} kV line`,'Power line, capacity unconfirmed',2);
  for(const s of selectIndustries(mergeIndustryLeads(industries?.records||[],osm?.industries||[]),center,r))if(s.point)add(s.point,'industry',s.statusKind==='inactive'?'#9aa0a6':s.profile.role==='buyer'?'#00897b':'#7b61a8',s.name,s.profile.label+' · '+s.statusKind,4,{size:5});
  for(const g of (utilities?.gas||[]).slice().sort((a,b)=>a.d-b.d).slice(0,25))add(g.at,'grid','#168d7b',g.name,'Government gas segment; acceptance unverified',5,{size:4});
  for(const s of livestock?.sites||[])if(s.c)add(s.c,'livestock',s.kind==='goshala'?'#6d4c41':'#8d6e63',s.name||LIVESTOCK_LABEL[s.kind],LIVESTOCK_LABEL[s.kind]+' · dung source, herd and supply unconfirmed',4,{size:5});
  for(const p of farms)add([+p.lon,+p.lat],'farms','#558b2f',p.name||'Farm parcel','User farm parcel',1);
  for (const s of gw?.stations || []) {
    if (!s.latest || s.qc) continue;
    const d = km(center, [s.lon, s.lat]); if (d > r) continue;
    const stale = (s.age_days ?? 0) > 60;
    const tStr = s.latest.t ? String(s.latest.t).slice(0, 10) : '';
    const when = stale && tStr ? ` (${new Date(tStr).toLocaleDateString('en-IN', { month: 'short' })})` : '';
    out.push(pt([s.lon, s.lat], { group: 'water', color: stale ? '#9aa0a6' : depthColor(s.latest.depth), name: s.name, kind: `Groundwater well (${s.source})`, d: +d.toFixed(2), rank: stale ? 3 : 1, size: stale ? 6 : 9,
      depth: s.latest.depth, date: tStr, stale, label: `${s.latest.depth.toFixed(1)} m${when} · ${short(s.name.replace(/_\d+$/, ''))}` }));
  }
  return out.sort((a, b) => a.properties.d - b.properties.d);
}

let shadeJob = 0;
/** Paints farmland / convertible land inside r km from the land-cover grid into an image overlay. */
async function landImage(center, r, grid) {
  const job = ++shadeJob;
  const { w, n, res, W, H, data } = grid;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
  const lut = new Uint8ClampedArray(256 * 4);
  for (const st of Object.values(LAND_STYLE)) for (const c of st.classes) lut.set([...st.color, 200], c * 4);
  const [lon0, lat0] = center, kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.57, r2 = r * r;
  for (let y = 0; y < H; y++) {
    if(y%32===0){await new Promise(resolve=>setTimeout(resolve,0));if(job!==shadeJob)return null;}
    const dy = (n - (y + 0.5) * (grid.resY||res) - lat0) * ky, dy2 = dy * dy;
    if (dy2 > r2) continue;
    for (let x = 0; x < W; x++) {
      const dx = (w + (x + 0.5) * res - lon0) * kx;
      if (dx * dx + dy2 > r2) continue;
      const v = data[y * W + x], o = v * 4;
      if (!lut[o + 3]) continue;
      const i = (y * W + x) * 4;
      px[i] = lut[o]; px[i + 1] = lut[o + 1]; px[i + 2] = lut[o + 2]; px[i + 3] = lut[o + 3];
    }
  }
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
  if (job !== shadeJob || !blob) return null;
  const e = w + W * res, s = n - H * res;
  return { url: URL.createObjectURL(blob), coordinates: [[w, n], [e, n], [e, s], [w, s]] };
}

/** Acres of each land group inside r km (exact ring, or area-interpolated when the radius was not fetched). */
export function landAcres(land, r) {
  const got = landAreaAt(land?.byRadius, r); if (!got?.area) return null;
  const b = got.area;
  const sum = cls => cls.reduce((a, c) => a + toAcres(b[c] || 0), 0);
  return { farm: sum(LAND_STYLE.farm.classes), open: sum(LAND_STYLE.open.classes), source: got.source };
}

let last = null, focusEpoch=0;
export async function showFocus(center,r,live={}, {fit=false}={}) {
  const key=`${center}|${r}`;
  if(last?.key!==key){focusEpoch++;shadeJob++;last={key,img:false,pending:false};}
  const epoch=focusEpoch;
  // Quiet map: thin 10 + 25 km rings are primary; analysis radius stays a light dashed cue.
  const pinRings = [10, 25];
  setPinRings(center, pinRings);
  const ring={type:'FeatureCollection',features:[
    ...pinRings.map(kmR => circle(center, kmR, { label: `${kmR} km` })),
    ...(r && !pinRings.includes(r) ? [circle(center, r, { label: `${r} km` })] : []),
  ]};
  const pts={type:'FeatureCollection',features:pointsWithin(center,r,live)};
  const assets=[];
  for(const l of live.osm?.lines||[])if(l.geometry?.length>1)assets.push({type:'Feature',properties:{color:'#f9ab00',group:'power',name:`${l.voltage_kv??'?'} kV line`},geometry:{type:'LineString',coordinates:l.geometry}});
  for(const w of live.osm?.water||[])if(w.geometry?.length>1)assets.push({type:'Feature',properties:{color:'#12b5cb',group:'water',name:w.name},geometry:{type:'LineString',coordinates:w.geometry}});
  for(const p of live.farms||[])if(p.geometry?.type==='Polygon')assets.push({type:'Feature',properties:{color:'#558b2f',group:'farms',name:p.name},geometry:p.geometry});
  if(live.plantParcel?.type==='Polygon')assets.push({type:'Feature',properties:{color:'#d93025',group:'farms',name:'Plant boundary'},geometry:live.plantParcel});
  for(const g of (live.utilities?.gas||[]).slice().sort((a,b)=>a.d-b.d).slice(0,25))if(g.geometry?.length>1)assets.push({type:'Feature',properties:{color:'#168d7b',group:'grid',name:g.name+' (APIIC; acceptance unverified)'},geometry:{type:'LineString',coordinates:g.geometry}});
  setFocus({mask:maskFC(center,Math.max(r||25,25)),ring,pts,assets:{type:'FeatureCollection',features:assets}});
  if(fit){const fitR=Math.max(r||25,25);const sw=[destination(center,fitR,270)[0],destination(center,fitR,180)[1]],ne=[destination(center,fitR,90)[0],destination(center,fitR,0)[1]];
    app.map.stop();app.map.fitBounds([sw,ne],{padding:{top:70,bottom:30,left:window.innerWidth>760?Math.min((document.getElementById('panel')?.getBoundingClientRect().width||520)+32,window.innerWidth*.7):20,right:30},duration:450});}
  if(live.land?.grid&&!last.img&&!last.pending){last.pending=true;const img=await landImage(center,r,live.land.grid);
    if(epoch!==focusEpoch||last?.key!==key){if(img)URL.revokeObjectURL(img.url);return null;}
    last.pending=false;if(img){setFocus({img});last.img=true;}}
  return pts.features;
}
export { setFocusView, clearFocus };
export function resetFocus(){focusEpoch++;shadeJob++;last=null;setPinRings(null);clearFocus();}
