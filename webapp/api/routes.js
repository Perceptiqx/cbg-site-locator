/**
 * Model 8.6 §5 — Road routing without Google.
 * Prefer OpenRouteService (ORS_API_KEY) → public OSRM → straight-line × 1.35 estimate.
 * Batch matrix; 30-day cache; every row records source + step.
 */
import { json, fail, fetchT, km, coordCacheKey, CACHE_1D } from './_lib/util.js';

const cache = new Map(), pending = new Map();
const CACHE_MS = 30 * 864e5; // 30 days
const STRAIGHT_FACTOR = 1.35;

function valid(p) {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] >= 66 && p[0] <= 99 && p[1] >= 5 && p[1] <= 38;
}

function estimateRoutes(origin, destinations) {
  return destinations.map(d => {
    const straight = km(origin, d.at);
    return {
      id: d.id,
      at: d.at,
      roadKm: +(straight * STRAIGHT_FACTOR).toFixed(3),
      hours: null,
      lastMileKm: null,
      access: `Straight-line × ${STRAIGHT_FACTOR} estimate (no road router)`,
      source: 'estimate',
      step: 'estimate',
      routingEngine: 'straight×1.35',
    };
  });
}

async function orsMatrix(origin, destinations, apiKey) {
  // ORS expects [lon,lat]; locations[0] = origin.
  const locations = [origin, ...destinations.map(d => d.at)];
  const body = {
    locations,
    sources: [0],
    destinations: destinations.map((_, i) => i + 1),
    metrics: ['distance', 'duration'],
    units: 'km',
  };
  // HeiGIT unified host (api.openrouteservice.org returns 410 HTML since late 2026).
  const response = await fetchT('https://api.heigit.org/openrouteservice/v2/matrix/driving-car', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: apiKey,
      accept: 'application/json',
    },
    body: JSON.stringify(body),
  }, 12000);
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.distances?.[0])) {
    throw new Error(data.error?.message || data.message || `ORS HTTP ${response.status}`);
  }
  return destinations.map((d, i) => {
    const distKm = data.distances[0][i];
    const durS = data.durations?.[0]?.[i];
    const matched = Number.isFinite(distKm);
    return {
      id: d.id,
      at: d.at,
      roadKm: matched ? +distKm.toFixed(3) : null,
      hours: matched && Number.isFinite(durS) ? durS / 3600 : null,
      lastMileKm: null,
      access: matched ? 'ORS driving matrix' : 'ORS could not match destination',
      source: 'OpenRouteService',
      step: matched ? 'live' : 'estimate',
      routingEngine: 'ORS',
    };
  });
}

async function osrmMatrix(origin, destinations) {
  const points = [origin, ...destinations.map(d => d.at)];
  const coords = points.map(p => p.map(v => v.toFixed(5)).join(',')).join(';');
  const q = new URLSearchParams({
    sources: '0',
    destinations: destinations.map((_, i) => i + 1).join(';'),
    annotations: 'distance,duration',
  });
  const response = await fetchT(`https://router.project-osrm.org/table/v1/driving/${coords}?${q}`, {}, 10000);
  const data = await response.json();
  if (!response.ok || data.code !== 'Ok' || !Array.isArray(data.distances?.[0])) {
    throw new Error(data.message || 'OSRM table failed');
  }
  return destinations.map((d, i) => {
    const start = data.sources?.[0]?.distance, end = data.destinations?.[i]?.distance;
    const matched = Number.isFinite(start) && Number.isFinite(end) && start <= 1500 && end <= 1500;
    const distM = data.distances[0][i];
    return {
      id: d.id,
      at: d.at,
      roadKm: matched && Number.isFinite(distM) ? +((distM + start + end) / 1000).toFixed(3) : null,
      hours: matched && Number.isFinite(data.durations?.[0]?.[i]) ? data.durations[0][i] / 3600 : null,
      lastMileKm: matched ? +((start + end) / 1000).toFixed(3) : null,
      access: matched
        ? 'OSRM / OpenStreetMap driving routes (representative zone access; not truck access survey)'
        : 'Representative point too far from a mapped road; use distance allowance',
      source: 'OSRM',
      step: matched ? 'live' : 'estimate',
      routingEngine: 'OSRM',
    };
  });
}

async function resolveRoutes(origin, destinations) {
  const orsKey = process.env.ORS_API_KEY || '';
  const errors = [];
  if (orsKey) {
    try {
      const routes = await orsMatrix(origin, destinations, orsKey);
      if (routes.some(r => Number.isFinite(r.roadKm))) {
        return {
          routes,
          source: 'OpenRouteService driving-car matrix',
          source_url: 'https://api.heigit.org/openrouteservice/',
          step: 'live',
          routingEngine: 'ORS',
          checked_at: new Date().toISOString(),
        };
      }
      errors.push('ORS returned no matched distances');
    } catch (e) {
      errors.push(`ORS: ${e.message}`);
    }
  } else {
    errors.push('ORS_API_KEY not set');
  }

  try {
    const routes = await osrmMatrix(origin, destinations);
    if (routes.some(r => Number.isFinite(r.roadKm))) {
      return {
        routes,
        source: 'OSRM / OpenStreetMap driving routes',
        source_url: 'https://project-osrm.org/docs/v26.5.0/http',
        step: 'live',
        routingEngine: 'OSRM',
        checked_at: new Date().toISOString(),
        fallbackNote: errors.length ? errors.join('; ') : undefined,
      };
    }
    errors.push('OSRM returned no matched distances');
  } catch (e) {
    errors.push(`OSRM: ${e.message}`);
  }

  // Straight × 1.35 estimate — widens uncertainty, never lowers a score silently.
  return {
    routes: estimateRoutes(origin, destinations),
    source: `Straight-line × ${STRAIGHT_FACTOR} estimate`,
    source_url: '',
    step: 'estimate',
    routingEngine: 'straight×1.35',
    checked_at: new Date().toISOString(),
    fallbackNote: errors.join('; '),
  };
}

export async function POST(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return fail('Same-origin route lookup required', 403);
  let body;
  try { body = await request.json(); } catch { return fail('JSON required'); }
  if (!valid(body?.origin) || !Array.isArray(body.destinations) || !body.destinations.length
    || body.destinations.length > 24
    || !body.destinations.every(d => typeof d.id === 'string' && d.id.length < 60 && valid(d.at) && km(body.origin, d.at) <= 150)) {
    return fail('Valid origin and up to 24 nearby destinations required');
  }
  const key = JSON.stringify({ origin: coordCacheKey(body.origin), destinations: (body.destinations || []).map(d => [d.id, coordCacheKey(d.at)]) });
  const old = cache.get(key);
  if (old && Date.now() - old.t < CACHE_MS) {
    return json({ ...old.value, cached: true, cacheAgeHours: +((Date.now() - old.t) / 36e5).toFixed(2), partial: old.value.step === 'estimate' }, { cache: old.value.step === 'estimate' ? 0 : CACHE_1D, swr: CACHE_1D });
  }
  if (!pending.has(key)) {
    pending.set(key, resolveRoutes(body.origin, body.destinations)
      .then(value => {
        cache.set(key, { value, t: Date.now() });
        if (cache.size > 80) cache.delete(cache.keys().next().value);
        return value;
      })
      .finally(() => pending.delete(key)));
  }
  try {
    const value = await pending.get(key);
    const partial = value.step === 'estimate' || !!(value.fallbackNote);
    return json({ ...value, partial }, { cache: partial ? 0 : CACHE_1D, swr: CACHE_1D });
  } catch (e) {
    return fail('Road routing unavailable: ' + e.message, 502);
  }
}

export const _test = {
  reset() { cache.clear(); pending.clear(); },
  estimateRoutes,
  STRAIGHT_FACTOR,
  CACHE_MS,
};
