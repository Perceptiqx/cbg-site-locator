// Site focus on the map: everything inside the analysis radius around a site.
// Dims the map outside the radius, shades farmland and convertible open land (satellite land cover),
// and highlights gas network points, mills, substations and groundwater wells with distances.
import { app } from './app.js';
import { circle, km, destination } from './lib/geo.js';
import { setFocus, setFocusView, clearFocus } from './mapcore.js';
import { toAcres } from './live/landcover.js';

export const LAND_STYLE = {
  farm: { label: 'Farmland (Napier on lease or contract)', color: [124, 179, 66], hex: '#7cb342', classes: [40] },
  open: { label: 'Grass, scrub, fallow (convertible)', color: [255, 167, 38], hex: '#ffa726', classes: [20, 30, 60] },
};
export const GROUPS = {
  gas: { label: 'Gas network', hex: '#0b8043' },
  feed: { label: 'Mills and feedstock', hex: '#a142f4' },
  power: { label: 'Substations', hex: '#f9ab00' },
  water: { label: 'Groundwater wells', hex: '#1967d2' },
  plants: { label: 'Other CBG plants', hex: '#e8710a' },
};
const SRC_KIND = {
  sugar_mill: ['feed', '#a142f4', 'Sugar mill'], palm_mill: ['feed', '#e8710a', 'Oil palm mill'], distillery: ['feed', '#c5221f', 'Distillery'],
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
export function pointsWithin(center, r, { gw, osm } = {}) {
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
  for (const f of feats('sources')) {
    const k = SRC_KIND[f.properties.kind]; if (!k) continue;
    add(f.geometry.coordinates, k[0], k[1], f.properties.name, k[2], 2, { size: 8 });
  }
  for (const s of osm?.substations || []) if (s.kind === 'substation') add(s.c, 'power', '#f9ab00', s.name, 'Substation (OSM)', 3, { size: 6 });
  for (const s of gw?.stations || []) {
    if (!s.latest || s.qc) continue;
    const d = km(center, [s.lon, s.lat]); if (d > r) continue;
    const stale = (s.age_days ?? 0) > 60;
    const when = stale ? ` (${new Date(s.latest.t.slice(0, 10)).toLocaleDateString('en-IN', { month: 'short' })})` : '';
    out.push(pt([s.lon, s.lat], { group: 'water', color: stale ? '#9aa0a6' : depthColor(s.latest.depth), name: s.name, kind: `Groundwater well (${s.source})`, d: +d.toFixed(2), rank: stale ? 3 : 1, size: stale ? 6 : 9,
      depth: s.latest.depth, date: s.latest.t.slice(0, 10), stale, label: `${s.latest.depth.toFixed(1)} m${when} · ${short(s.name.replace(/_\d+$/, ''))}` }));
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
    const dy = (n - (y + 0.5) * res - lat0) * ky, dy2 = dy * dy;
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

/** Acres of each land group inside r km (from the precomputed radius stats). */
export function landAcres(land, r) {
  const b = land?.byRadius?.[r]; if (!b) return null;
  const sum = cls => cls.reduce((a, c) => a + toAcres(b[c] || 0), 0);
  return { farm: sum(LAND_STYLE.farm.classes), open: sum(LAND_STYLE.open.classes) };
}

let last = null;
/** Draws the focus for `center` at radius r. live: { land, gw, osm }. fit: zoom the map to the radius. */
export async function showFocus(center, r, live = {}, { fit = false } = {}) {
  const key = `${center}|${r}`;
  const ring = { type: 'FeatureCollection', features: [circle(center, r, { label: `${r} km` })] };
  const pts = { type: 'FeatureCollection', features: pointsWithin(center, r, live) };
  setFocus({ mask: maskFC(center, r), ring, pts });
  if (fit && last?.key !== key) {
    const sw = [destination(center, r, 270)[0], destination(center, r, 180)[1]], ne = [destination(center, r, 90)[0], destination(center, r, 0)[1]];
    app.map.fitBounds([sw, ne], { padding: { top: 70, bottom: 30, left: window.innerWidth > 720 ? 440 : 20, right: 30 }, duration: 700 });
  }
  if (live.land?.grid && (last?.key !== key || !last.img)) {
    const img = await landImage(center, r, live.land.grid);
    if (img) { setFocus({ img }); last = { key, img: true }; return pts.features; }
  }
  last = { key, img: last?.key === key ? last.img : false };
  return pts.features;
}

export { setFocusView, clearFocus };
export function resetFocus() { last = null; clearFocus(); }
