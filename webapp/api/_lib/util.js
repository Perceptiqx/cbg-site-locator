// Shared helpers for the /api functions (Vercel Web-standard handlers, also served by the Vite dev plugin).
import {upstream,requestSignal} from './upstream.js';
export const UA = 'cbg-siting-atlas/1.0 (Harivi Agro CBG siting research)';

export const CACHE_7D = 604800;
export const CACHE_1D = 86400;

/** CDN / memory cache key: coordinates rounded to 0.01°. Computation still uses the original point. */
export function roundCoord(n) {
  return Math.round(Number(n) * 100) / 100;
}
export function coordCacheKey(pt) {
  const [lon, lat] = Array.isArray(pt) ? pt : [pt.lon, pt.lat];
  return `${roundCoord(lon).toFixed(2)},${roundCoord(lat).toFixed(2)}`;
}

export function isPartialResponse(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.partial === true || data.stale === true || data.error) return true;
  if (Array.isArray(data.errors) && data.errors.length) return true;
  if (data.ok === false) return true;
  if (Array.isArray(data.providerFailures) && data.providerFailures.length) return true;
  if (data.parts && Object.values(data.parts).some(p => p && p.ok === false)) return true;
  if (Array.isArray(data.sources) && data.sources.some(s => s && ['unavailable', 'partial', 'stale', 'limited'].includes(s.status))) return true;
  return false;
}

/** Nothing usable came back: an error, or every source/part failed. Never cache these. */
export function isFailedResponse(data) {
  if (!data || typeof data !== 'object') return true;
  if (data.error || data.ok === false) return true;
  const parts = Object.values(data.parts || {});
  if (parts.length && parts.every(p => p && p.ok === false)) return true;
  const sources = Array.isArray(data.sources) ? data.sources : [];
  return sources.length > 0 && sources.every(s => s?.status === 'unavailable');
}

export const CACHE_PARTIAL = 600;

/**
 * `partialCache` is opt-in per route: a usable but partial answer is held at the CDN only
 * (browsers revalidate), so one slow source does not make every visitor re-run the function.
 * The body still says `partial: true`. A forced retry carries `refresh=…` and is never stored.
 */
export function json(data, { status = 200, cache = 0, swr, partialCache = 0 } = {}) {
  const partial = isPartialResponse(data);
  if (status === 200 && partial && partialCache > 0 && !isFailedResponse(data)) {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': `public, max-age=0, must-revalidate, s-maxage=${partialCache}`,
      },
    });
  }
  const cacheable = status === 200 && cache > 0 && !partial;
  const ttl = cacheable ? cache : 0;
  const revalidate = swr == null ? ttl : swr;
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': ttl
        ? `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=${revalidate}`
        : 'no-store',
    },
  });
}

export const fail = (message, status = 400) => json({ error: message, partial: true }, { status });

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
