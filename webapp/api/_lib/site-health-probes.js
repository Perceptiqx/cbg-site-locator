/**
 * Live probe handlers for /api/config?health=1&live=1.
 * Invokes sibling route handlers in-process (same pattern as before).
 * Keep this module dynamically imported from site-health.js so plain config
 * evaluate path stays light; do not default-export the config handler.
 */
import { PROBE_TIMEOUT_MS } from './site-health-constants.js';

const count = value => Array.isArray(value) ? value.length : 0;

export function valueSummary(id, body) {
  if (!body || body.error) return body?.error || null;
  if (id === 'groundwater') return { stations: body.stationCount ?? count(body.stations), category: body.category?.category ?? null, errors: count(body.errors) };
  if (id === 'landcover') return { year: body.year ?? null, radii: count(body.radii), providerFailures: count(body.providerFailures), stale: !!body.stale };
  if (id === 'roads') return { roadClasses: count(body.roads), partOk: body.parts?.roads?.ok ?? null, stale: !!body.parts?.roads?.stale };
  if (id === 'routes') return {
    roadKm: body.routes?.[0]?.roadKm ?? null,
    access: body.routes?.[0]?.access ?? null,
    routingEngine: body.routingEngine || body.routes?.[0]?.routingEngine || null,
    source: body.source || null,
    step: body.step || body.routes?.[0]?.step || null,
  };
  if (id === 'soil') return { ph: body.phh2o ?? null, stale: !!body.stale };
  if (id === 'flood') return { ok: body.ok ?? false, occurrencePct: body.occurrencePct ?? null, hand: body.hand ?? null, partial: !!body.partial, stale: !!body.stale };
  if (id === 'apiic') return {
    substations: count(body.substations), lines: count(body.lines),
    sourceSteps: [...new Set((body.sources || []).map(source => source.status))],
  };
  return null;
}

export function probeStep(id, status, body) {
  if (!(status >= 200 && status < 300) || body?.error) return 'error';
  if (id === 'groundwater') return (body.stationCount ?? count(body.stations)) > 0 ? 'live' : 'estimate';
  if (id === 'landcover') return Object.keys(body.byRadius || {}).length ? (body.stale ? 'estimate' : 'live') : 'estimate';
  if (id === 'roads') return count(body.roads) && body.parts?.roads?.ok !== false ? 'live' : 'estimate';
  if (id === 'routes') return Number.isFinite(body.routes?.[0]?.roadKm) ? 'live' : 'estimate';
  if (id === 'soil') return Number.isFinite(body.phh2o) && body.phh2o > 0 && !body.stale ? 'live' : 'estimate';
  if (id === 'flood') return body.ok && !body.stale ? 'live' : 'estimate';
  if (id === 'apiic') return (body.sources || []).some(source => ['updated', 'cached', 'limited'].includes(source.status)) ? 'live' : 'estimate';
  return 'estimate';
}

export async function localProbe(spec, { timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const routes = {
    groundwater: () => import('../groundwater.js').then(module => module.GET),
    landcover: () => import('../landcover.js').then(module => module.GET),
    roads: () => import('../osm.js').then(module => module.GET),
    routes: () => import('../routes.js').then(module => module.POST),
    soil: () => import('../soil.js').then(module => module.GET),
    flood: () => import('../landcover.js').then(module => module.GET),
    apiic: () => import('../industries.js').then(module => module.GET),
  };
  const started = Date.now(), ctl = new AbortController();
  const init = { method: spec.method, signal: ctl.signal, headers: {} };
  if (spec.body) {
    init.body = JSON.stringify(spec.body);
    init.headers['content-type'] = 'application/json';
  }
  const request = new Request(`http://localhost${spec.path}`, init);
  let timer;
  try {
    const response = await Promise.race([
      routes[spec.id]().then(handler => handler(request)),
      new Promise((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error(`probe timed out after ${timeoutMs} ms`)); }, timeoutMs); }),
    ]);
    let body = null;
    try { body = await response.json(); } catch { body = { error: 'Non-JSON response' }; }
    return {
      httpStatus: response.status,
      latencyMs: Date.now() - started,
      value: valueSummary(spec.id, body),
      step: probeStep(spec.id, response.status, body),
      ...(body?.error ? { error: body.error } : {}),
    };
  } catch (error) {
    return {
      httpStatus: error.name === 'AbortError' || /timed out/i.test(error.message) ? 504 : 0,
      latencyMs: Date.now() - started,
      value: null,
      step: 'error',
      error: error.message,
    };
  } finally {
    clearTimeout(timer);
  }
}
