/**
 * Live probe helpers for /api/config?health=1&live=1.
 *
 * Probes call sibling /api/* routes over HTTP (never import those handlers)
 * so NFT/esbuild cannot pull osm/landcover/groundwater/tiles into the config
 * function bundle — that was causing plain /api/config to hit the 60 s timeout.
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

/** Absolute origin for sibling API probes (Vercel preview/prod or local). */
export function probeOrigin() {
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.SITE_HEALTH_ORIGIN) return process.env.SITE_HEALTH_ORIGIN.replace(/\/$/, '');
  return 'http://127.0.0.1:4173';
}

function probeHeaders(extra = {}) {
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
  return {
    ...extra,
    ...(bypass ? {
      'x-vercel-protection-bypass': bypass,
      'x-vercel-set-bypass-cookie': 'true',
    } : {}),
  };
}

/**
 * HTTP probe against a sibling route. Used in production so config never
 * imports handler modules. Tests may still inject a custom `probe`.
 */
export async function localProbe(spec, { timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const started = Date.now();
  const ctl = new AbortController();
  const init = {
    method: spec.method,
    signal: ctl.signal,
    headers: probeHeaders(spec.body ? { 'content-type': 'application/json' } : {}),
  };
  if (spec.body) init.body = JSON.stringify(spec.body);

  const url = new URL(spec.path, `${probeOrigin()}/`);
  url.searchParams.set('_cb', String(Date.now()));
  // Query-param bypass works when header-only redirects loop on some preview hosts.
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    url.searchParams.set('x-vercel-protection-bypass', process.env.VERCEL_AUTOMATION_BYPASS_SECRET);
  }

  let timer;
  try {
    const response = await Promise.race([
      fetch(url, init),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          ctl.abort();
          reject(new Error(`probe timed out after ${timeoutMs} ms`));
        }, timeoutMs);
      }),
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
