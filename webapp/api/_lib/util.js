// Shared helpers for the /api functions (Vercel Web-standard handlers, also served by the Vite dev plugin).
import {upstream,requestSignal} from './upstream.js';
export const UA = 'cbg-siting-atlas/1.0 (Harivi Agro CBG siting research)';

export function json(data, { status = 200, cache = 0 } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cache ? `public, max-age=60, s-maxage=${cache}, stale-while-revalidate=${cache}` : 'no-store',
    },
  });
}

export const fail = (message, status = 400) => json({ error: message }, { status });

export async function fetchT(url, opts = {}, ms = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const signal = AbortSignal.any([ctl.signal,opts.signal,requestSignal()].filter(Boolean));
    return await upstream(()=>fetch(url, { ...opts, signal, headers: { 'user-agent': UA, ...(opts.headers || {}) } }),signal);
  } finally { clearTimeout(t); }
}

export async function fetchJSON(url, opts, ms) {
  const r = await fetchT(url, opts, ms);
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
  try { return JSON.parse(text); } catch { throw new Error(`Non-JSON reply from ${new URL(url).host}`); }
}

// Validated [lon, lat] inside a loose India box, or null.
export function pointFrom(url) {
  const q = new URL(url).searchParams;
  const lat = +q.get('lat'), lon = +q.get('lon');
  if (!isFinite(lat) || !isFinite(lon) || lat < 5 || lat > 38 || lon < 66 || lon > 99) return null;
  return [lon, lat];
}

const R = 6371.0088, rad = d => (d * Math.PI) / 180;
export function km([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Distance from p to segment a-b, in km (equirectangular, fine at these scales).
export function kmToSegment(p, a, b) {
  const kx = 111.32 * Math.cos(rad(p[1])), ky = 110.57;
  const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return { d: Math.hypot(x, y), at: [p[0] + x / kx, p[1] + y / ky] };
}

export function circleRing([lon, lat], rKm, steps = 72) {
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const b = (i / steps) * 2 * Math.PI;
    ring.push([+(lon + (rKm / (111.32 * Math.cos(rad(lat)))) * Math.sin(b)).toFixed(5), +(lat + (rKm / 110.57) * Math.cos(b)).toFixed(5)]);
  }
  return ring;
}
