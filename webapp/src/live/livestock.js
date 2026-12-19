// Goshalas, dairy farms and cattle sheds around a pin (OpenStreetMap via /api/osm?parts=livestock).
// A separate source check: the herd behind each mapped site is not in OSM, so supply is estimated in livestock-sites.js.
import { fetchWithPolicy } from '../live.js';
import { cacheCoordParams } from '../lib/cache-coords.js';

const cache = new Map();
export async function livestockAround(pt, { signal, force = false } = {}) {
  const key = `${pt}`;
  if (!force && cache.has(key) && Date.now() - cache.get(key).t < 300000) return cache.get(key).v;
  const q = new URLSearchParams({ ...cacheCoordParams(pt), parts: 'livestock', ...(force ? { refresh: Date.now() } : {}) });
  const d = await fetchWithPolicy(`${import.meta.env.BASE_URL}api/osm?${q}`, { signal, cache: force ? 'no-store' : 'default' }, { timeout: 75000, retries: 2 });
  if (d.parts?.livestock && d.parts.livestock.ok === false) throw new Error(d.parts.livestock.error || 'Livestock lookup unavailable');
  const out = {
    source: d.source, fetched: d.fetched, parts: d.parts, radiusKm: d.parts?.livestock?.radiusKm ?? 50,
    sites: (d.livestock || []).map(s => ({ ...s, c: s.at })), count: d.livestockCount ?? (d.livestock || []).length, truncated: !!d.livestockTruncated,
  };
  if (Object.values(d.parts || {}).every(p => p.ok && !p.limited)) cache.set(key, { t: Date.now(), v: out });
  return out;
}
export const clearLivestockCache = () => cache.clear();
