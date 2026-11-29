// Server-side data.gov.in client. The key is read from DATA_GOV_API_KEY and never returned, logged or
// placed in an error message. HTTP 200 alone is not success: the envelope, records and fields are validated.
import { DATAGOV_API, DATAGOV_REGISTRY, registryEntry } from '../../shared/datagov-registry.js';

export const STATUS = ['ok', 'unconfigured', 'unauthorised', 'unavailable', 'rate-limited', 'empty', 'schema-mismatch', 'partial', 'outdated'];
const cache = new Map(), lastGood = new Map(), TTL = 6 * 3600000;
const key = () => (process.env.DATA_GOV_API_KEY || '').trim();
const scrub = (msg, k = key()) => String(msg || '').split(k || '\u0000').join('***').replace(/api-key=[^&\s]+/gi, 'api-key=***').slice(0, 300);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class DataGovError extends Error { constructor(status, message, http = null) { super(message); this.status = status; this.http = http; } }

function classify(http, body) {
  const msg = String(body?.message || body?.error || '').toLowerCase();
  if (http === 401 || http === 403 || /api[- ]?key|unauthori|forbidden|invalid key/.test(msg)) return 'unauthorised';
  if (http === 429 || /rate limit|too many/.test(msg)) return 'rate-limited';
  if (http >= 500 || http === 0) return 'unavailable';
  if (http >= 400) return 'unavailable';
  return null;
}

/** One page. Retries twice on 429/5xx/timeouts with exponential backoff; never on auth failures. */
export async function fetchPage(resource, { filters = {}, limit = 100, offset = 0, timeoutMs = 9000, fetchImpl = fetch, retries = 2 } = {}) {
  const k = key();
  if (!k) throw new DataGovError('unconfigured', 'DATA_GOV_API_KEY is not configured on the server.');
  if (!/^[0-9a-f-]{36}$/.test(resource)) throw new DataGovError('schema-mismatch', 'Invalid resource ID');
  const q = new URLSearchParams({ 'api-key': k, format: 'json', limit: String(Math.min(1000, Math.max(1, limit))), offset: String(Math.max(0, offset)) });
  for (const [f, v] of Object.entries(filters)) if (v != null && v !== '') q.set(`filters[${f}]`, String(v));
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(DATAGOV_API + resource + '?' + q, { signal: ctl.signal, headers: { accept: 'application/json' } });
      const text = await r.text();
      let body = null; try { body = JSON.parse(text); } catch { /* handled below */ }
      const status = classify(r.status, body);
      if (status) { last = new DataGovError(status, `data.gov.in HTTP ${r.status}${body?.message ? ': ' + scrub(body.message, k) : ''}`, r.status); if (status === 'unauthorised') throw last; }
      else if (!body) throw new DataGovError('schema-mismatch', 'data.gov.in returned a non-JSON body', r.status);
      else if (body.status && String(body.status).toLowerCase() !== 'ok' && !Array.isArray(body.records)) { last = new DataGovError(classify(0, body) === 'unauthorised' ? 'unauthorised' : 'unavailable', 'data.gov.in error: ' + scrub(body.message || body.status, k), r.status); if (last.status === 'unauthorised') throw last; }
      else if (!Array.isArray(body.records)) throw new DataGovError('schema-mismatch', 'Response has no records array', r.status);
      else return body;
    } catch (e) {
      if (e instanceof DataGovError && ['unauthorised', 'schema-mismatch', 'unconfigured'].includes(e.status)) throw e;
      last = e instanceof DataGovError ? e : new DataGovError('unavailable', e.name === 'AbortError' ? `data.gov.in timed out after ${timeoutMs / 1000} s` : 'data.gov.in unreachable: ' + scrub(e.message, k));
    } finally { clearTimeout(t); }
    if (attempt < retries) await sleep(600 * 2 ** attempt + Math.random() * 300);
  }
  throw last;
}

const fieldIds = body => (body.field || body.fields || []).map(f => f.id || f.name).filter(Boolean);
const updatedOf = body => body.updated_date || body.updated || null;
const toIso = v => { if (v == null || v === '') return null; const n = Number(v); const d = Number.isFinite(n) && n > 1e9 ? new Date(n < 1e12 ? n * 1000 : n) : new Date(v); return Number.isFinite(d.getTime()) ? d.toISOString() : null; };
function missingFields(entry, records, body) {
  const have = new Set([...fieldIds(body), ...Object.keys(records[0] || {})].map(s => s.toLowerCase()));
  return entry.expectedFields.filter(f => !have.has(f.toLowerCase()));
}

/** Paginated, deduplicated fetch with validation, cache and last-good fallback. */
export async function fetchDataset(id, { filters = {}, pageSize = 500, maxPages = 6, fetchImpl, now = Date.now(), refresh = false } = {}) {
  const entry = registryEntry(id);
  if (!entry) throw new DataGovError('schema-mismatch', 'Unknown dataset');
  const ck = JSON.stringify([id, filters, pageSize, maxPages]), hit = cache.get(ck);
  if (!refresh && hit && now - hit.t < TTL) return { ...hit.value, cached: true };
  const retrievedAt = new Date(now).toISOString(), seen = new Set(), records = [];
  let total = null, pages = 0, offset = 0, first = null, partialError = null;
  try {
    for (; pages < maxPages; pages++) {
      let body;
      try { body = await fetchPage(entry.resource, { filters, limit: pageSize, offset, fetchImpl }); }
      catch (e) { if (!pages) throw e; partialError = e; break; }
      first ??= body;
      total = Number.isFinite(Number(body.total)) ? Number(body.total) : total;
      let added = 0;
      for (const r of body.records) {
        const k = entry.dedupeKey.length ? JSON.stringify(entry.dedupeKey.map(f => r[f])) : JSON.stringify(r);
        if (seen.has(k)) continue; seen.add(k); records.push(r); added++;
      }
      offset += body.records.length;
      if (!body.records.length || (total != null ? offset >= total : body.records.length < pageSize)) { pages++; break; }
      if (!added) { partialError = new DataGovError('partial', 'Pagination returned only duplicate rows; stopped to avoid a loop'); pages++; break; }
    }
  } catch (e) {
    const good = lastGood.get(ck);
    if (good) return { ...good, status: 'outdated', stale: true, error: { status: e.status || 'unavailable', message: scrub(e.message) } };
    throw e;
  }
  const missing = first ? missingFields(entry, records, first) : entry.expectedFields;
  const updated = toIso(first && updatedOf(first)), ageDays = updated ? (now - Date.parse(updated)) / 864e5 : null;
  const truncated = total != null && offset < total;
  const status = !records.length ? 'empty' : missing.length ? 'schema-mismatch' : partialError || truncated ? 'partial' : ageDays != null && ageDays > entry.maxAgeDays ? 'outdated' : 'ok';
  const value = {
    id, resource: entry.resource, title: first?.title || entry.title, status, records, total, pages, truncated,
    fields: first ? fieldIds(first) : [], missingFields: missing, publishedAt: toIso(first?.created_date || first?.created), updatedAt: updated, ageDays,
    retrievedAt, resolution: entry.resolution, units: entry.units, sourceUrl: entry.page, error: partialError ? { status: partialError.status, message: scrub(partialError.message) } : null,
  };
  if (status === 'ok' || status === 'partial' || status === 'outdated') { cache.set(ck, { t: now, value }); lastGood.set(ck, value); if (cache.size > 40) cache.delete(cache.keys().next().value); }
  return value;
}

/** Integration check: configuration, authentication, schema, dataset date and pagination. No records returned. */
export async function checkDataGov({ fetchImpl, now = Date.now(), ids = DATAGOV_REGISTRY.map(d => d.id) } = {}) {
  const configured = !!key(), checkedAt = new Date(now).toISOString();
  if (!configured) return { configured, checkedAt, auth: 'unconfigured', datasets: ids.map(id => ({ id, title: registryEntry(id)?.title, status: 'unconfigured' })), message: 'Set DATA_GOV_API_KEY in the Vercel project environment (server-side). No public sample key is used.' };
  const datasets = [];
  let auth = 'unknown';
  for (const id of ids) {
    const entry = registryEntry(id);
    try {
      const a = await fetchPage(entry.resource, { limit: 2, offset: 0, fetchImpl, retries: 1 });
      auth = 'ok';
      let pagination = 'not tested';
      if (Number(a.total) > 2) {
        const b = await fetchPage(entry.resource, { limit: 2, offset: 2, fetchImpl, retries: 1 });
        const same = JSON.stringify(a.records) === JSON.stringify(b.records);
        pagination = !b.records.length ? 'second page empty' : same ? 'offset ignored (pages identical)' : 'ok';
      }
      const missing = missingFields(entry, a.records, a), updated = toIso(updatedOf(a)), ageDays = updated ? (now - Date.parse(updated)) / 864e5 : null;
      const status = !a.records.length ? 'empty' : missing.length ? 'schema-mismatch' : pagination.startsWith('offset ignored') ? 'partial' : ageDays != null && ageDays > entry.maxAgeDays ? 'outdated' : 'ok';
      datasets.push({ id, title: a.title || entry.title, status, total: Number(a.total) || 0, fields: fieldIds(a), missingFields: missing, updatedAt: updated, ageDays: ageDays == null ? null : Math.round(ageDays), pagination, resolution: entry.resolution });
    } catch (e) {
      if (e.status === 'unauthorised') auth = 'unauthorised';
      datasets.push({ id, title: entry.title, status: e.status || 'unavailable', error: scrub(e.message) });
      if (e.status === 'unauthorised') { for (const rest of ids.slice(ids.indexOf(id) + 1)) datasets.push({ id: rest, title: registryEntry(rest).title, status: 'unauthorised', error: 'Skipped after authentication failed' }); break; }
    }
  }
  if (auth === 'unknown') auth = datasets.every(d => d.status === 'unavailable' || d.status === 'rate-limited') ? 'unreachable' : 'unknown';
  return { configured, checkedAt, auth, datasets, message: auth === 'ok' ? 'Key accepted. Check each dataset status before using it.' : auth === 'unauthorised' ? 'data.gov.in rejected the configured key (HTTP 401/403). Generate a new personal key and update DATA_GOV_API_KEY.' : 'data.gov.in did not answer; authentication could not be tested.' };
}
export const _test = { scrub, classify, reset: () => { cache.clear(); lastGood.clear(); } };
