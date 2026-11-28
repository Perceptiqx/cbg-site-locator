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

export const fmtKm = d => (d == null || !isFinite(d) ? '–' : d < 1 ? `${Math.round(d * 1000)} m` : d < 10 ? `${d.toFixed(2)} km` : `${d.toFixed(1)} km`);
export const fmtLL = ([lon, lat]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;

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
