// Goshalas, dairy farms and cattle sheds around a pin (OpenStreetMap via /api/osm?parts=livestock).
// A separate source check: the herd behind each mapped site is not in OSM, so supply is estimated in livestock-sites.js.
import { fetchWithPolicy } from '../live.js';
import { cacheCoordParams } from '../lib/cache-coords.js';

const cache = new Map();
const transient = e => e?.name === 'TimeoutError' || e instanceof TypeError || e?.status >= 500 || e?.status === 429;
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  const onAbort = () => { clearTimeout(t); reject(signal.reason); };
  if (signal?.aborted) { clearTimeout(t); reject(signal.reason); return; }
  signal?.addEventListener('abort', onAbort, { once: true });
});

export async function livestockAround(pt, { signal, force = false } = {}) {
  const key = `${pt}`;
  if (!force && cache.has(key) && Date.now() - cache.get(key).t < 300000) return cache.get(key).v;
  const q = new URLSearchParams({ ...cacheCoordParams(pt), parts: 'livestock', ...(force ? { refresh: Date.now() } : {}) });
  const url = `${import.meta.env.BASE_URL}api/osm?${q}`;
  // A livestock-only /api/osm call returns 502 when Overpass misses and this instance has no cache.
  // Keep retrying that miss until the source-check abort (100 s). Two retries only cover a few seconds,
  // and a later 200 is what clears the unrecovered-5xx tracker.
  // A 200 partial (ok: false) is a settled miss: the panel shows the source as unavailable.
  let attempt = 0;
  for (;;) {
    try {
      const d = await fetchWithPolicy(url, { signal, cache: force ? 'no-store' : 'default' }, { timeout: 75000, retries: 0 });
      if (d.parts?.livestock && d.parts.livestock.ok === false) throw new Error(d.parts.livestock.error || 'Livestock lookup unavailable');
      const out = {
        source: d.source, fetched: d.fetched, parts: d.parts, radiusKm: d.parts?.livestock?.radiusKm ?? 50,
        sites: (d.livestock || []).map(s => ({ ...s, c: s.at })), count: d.livestockCount ?? (d.livestock || []).length, truncated: !!d.livestockTruncated,
      };
      if (Object.values(d.parts || {}).every(p => p.ok && !p.limited)) cache.set(key, { t: Date.now(), v: out });
      return out;
    } catch (e) {
      if (signal?.aborted || !transient(e)) throw e;
      attempt++;
      await pause(Math.min(4000, 700 * attempt), signal);
    }
  }
}
export const clearLivestockCache = () => cache.clear();
