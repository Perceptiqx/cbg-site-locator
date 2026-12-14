// Small geodesy helpers. Coordinates are [lon, lat] like GeoJSON.
const R = 6371.0088;
const rad = d => (d * Math.PI) / 180;

export function km([lon1, lat1], [lon2, lat2]) {
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function bearing([lon1, lat1], [lon2, lat2]) {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = b => DIRS[Math.round(b / 45) % 8];

export function destination([lon, lat], distKm, brg) {
  const d = distKm / R, b = rad(brg), p1 = rad(lat), l1 = rad(lon);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [(l2 * 180) / Math.PI, (p2 * 180) / Math.PI];
}

export function circle(center, radiusKm, props = {}, steps = 96) {
  const ring = [];
  for (let i = 0; i <= steps; i++) ring.push(destination(center, radiusKm, (i * 360) / steps));
  return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [ring] } };
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inPolygonFeature(pt, f) {
  const g = f.geometry; if (!g) return false;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some(p => inRing(pt, p[0]) && !p.slice(1).some(h => inRing(pt, h)));
}

export const lineLength = coords => coords.slice(1).reduce((s, c, i) => s + km(coords[i], c), 0);

/** Local equirectangular ring area in m² (WGS84 lon/lat ring; may be open or closed). */
export function ringAreaM2(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const pts = ring[0][0] === ring.at(-1)?.[0] && ring[0][1] === ring.at(-1)?.[1] ? ring.slice(0, -1) : ring;
  if (pts.length < 3) return 0;
  const lat0 = pts.reduce((s, c) => s + c[1], 0) / pts.length;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110570;
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    area += pts[j][0] * kx * pts[i][1] * ky - pts[i][0] * kx * pts[j][1] * ky;
  }
  return Math.abs(area) / 2;
}

const M2_PER_ACRE = 4046.8564224;
const M2_PER_HA = 10000;

/** Area, perimeter and side lengths for a parcel ring (4 corners typical). */
export function ringMetrics(ring) {
  const areaM2 = ringAreaM2(ring);
  const pts = Array.isArray(ring) && ring[0]?.[0] === ring.at(-1)?.[0] && ring[0]?.[1] === ring.at(-1)?.[1]
    ? ring.slice(0, -1) : (ring || []);
  const sidesM = pts.length >= 2
    ? pts.map((p, i) => km(p, pts[(i + 1) % pts.length]) * 1000)
    : [];
  const perimeterM = sidesM.reduce((s, d) => s + d, 0);
  const sorted = [...sidesM].sort((a, b) => b - a);
  const lengthM = sorted[0] || 0;
  const widthM = sorted.length > 1 ? sorted[1] : 0;
  return {
    areaM2,
    acres: areaM2 / M2_PER_ACRE,
    hectares: areaM2 / M2_PER_HA,
    perimeterM,
    sidesM,
    lengthM,
    widthM,
    corners: pts.length,
  };
}

export const fmtKm = d => (d == null || !isFinite(d) ? '–' : d < 1 ? `${Math.round(d * 1000)} m` : d < 10 ? `${d.toFixed(2)} km` : `${d.toFixed(1)} km`);
export const fmtLL = ([lon, lat]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
export const fmtM = d => (d == null || !isFinite(d) ? '–' : d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(2)} km`);
export const fmtAcres = a => (a == null || !isFinite(a) ? '–' : a < 10 ? a.toFixed(2) : a < 100 ? a.toFixed(1) : Math.round(a).toLocaleString('en-IN'));

// Accepts "16.91, 80.40", "16.91 80.40", "80.40E 16.91N", Google-style DMS is not handled.
export function parseLatLon(s) {
  const m = String(s).trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[°]?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*[°]?\s*([EW])?$/i);
  if (!m) return null;
  let lat = +m[1], lon = +m[3];
  if (/s/i.test(m[2] || '')) lat = -lat;
  if (/w/i.test(m[4] || '')) lon = -lon;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lon, lat];
}
