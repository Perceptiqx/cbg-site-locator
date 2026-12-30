// Non-blocking snapshot & gzip-tile loader with last-good cache and library fallback.
import { store } from '../lib/store.js';
import { SNAPSHOT_STALE_DAYS } from '../config/boot-constants.js';
import { tileId } from '../../shared/grid-tile.js';

const memSnapshots = new Map();
const memTiles = new Map();
let memManifest = null;

const baseDataUrl = () => {
  const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
  return `${base.endsWith('/') ? base : `${base}/`}data/`;
};

async function decodePayload(response) {
  if (typeof response.arrayBuffer === 'function') {
    const buf = await response.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const stream = new Response(bytes).body.pipeThrough(ds);
      const text = await new Response(stream).text();
      return JSON.parse(text);
    }
    if (bytes.length > 0) {
      const text = new TextDecoder().decode(bytes);
      return JSON.parse(text);
    }
  }
  return response.json();
}

export function clearSnapshotCache() {
  memSnapshots.clear();
  memTiles.clear();
  memManifest = null;
}

export async function loadManifest({ fetchImpl = fetch, force = false } = {}) {
  if (!force && memManifest) return memManifest;
  const cached = !force ? store.get('dataManifest:v1') : null;
  try {
    const r = await fetchImpl(`${baseDataUrl()}manifest.json`, { cache: force ? 'no-store' : 'default' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = await r.json();
    if (m && typeof m === 'object') {
      memManifest = m;
      store.set('dataManifest:v1', m);
      return m;
    }
  } catch { /* fall through to last-good or null */ }
  if (cached) { memManifest = cached; return cached; }
  return null;
}

export async function loadSnapshot(dataset, { fetchImpl = fetch, force = false } = {}) {
  if (!dataset) return null;
  if (!force && memSnapshots.has(dataset)) return memSnapshots.get(dataset);
  const storeKey = `snapshot:${dataset}`;
  const lastGood = !force ? store.get(storeKey) : null;
  try {
    const r = await fetchImpl(`${baseDataUrl()}snapshots/${encodeURIComponent(dataset)}.json`, { cache: force ? 'no-store' : 'default' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    if (data && typeof data === 'object') {
      const entry = { data, fetchedAt: data.fetchedAt || data.derivedAt || data.generatedAt || null, status: data.status || 'ok', fallback: false };
      memSnapshots.set(dataset, entry);
      if (JSON.stringify(data).length < 250000) store.set(storeKey, entry);
      return entry;
    }
  } catch { /* keep lastGood if available */ }
  if (lastGood) {
    const staleEntry = { ...lastGood, status: 'stale' };
    memSnapshots.set(dataset, staleEntry);
    return staleEntry;
  }
  return null;
}

export async function loadGridTile(dataset, lon, lat, { fetchImpl = fetch, force = false } = {}) {
  if (!dataset || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const tid = tileId(lon, lat);
  const key = `${dataset}:${tid}`;
  if (!force && memTiles.has(key)) return memTiles.get(key);
  try {
    const r = await fetchImpl(`${baseDataUrl()}grids/${encodeURIComponent(dataset)}/${encodeURIComponent(tid)}.json.gz`, { cache: force ? 'no-store' : 'default' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await decodePayload(r);
    if (data && typeof data === 'object') {
      const entry = { tileId: tid, data, fetchedAt: data.fetchedAt || null, status: 'ok', fallback: false };
      if (memTiles.size > 40) memTiles.delete(memTiles.keys().next().value);
      memTiles.set(key, entry);
      return entry;
    }
  } catch { /* missing tile returns null cleanly */ }
  return null;
}

export async function snapshotWithFallback(dataset, fallbackValue, opts = {}) {
  const hit = await loadSnapshot(dataset, opts);
  if (hit && hit.data != null) {
    return {
      data: hit.data,
      status: hit.status || 'ok',
      fallback: false,
      fetchedAt: hit.fetchedAt || null,
      sourceUrl: opts.sourceUrl || null,
    };
  }
  return {
    data: typeof fallbackValue === 'function' ? fallbackValue() : fallbackValue,
    status: 'estimated',
    fallback: true,
    fetchedAt: null,
    sourceUrl: null,
  };
}

export function snapshotAgeInfo(entry, now = Date.now()) {
  if (!entry || !entry.fetchedAt) return { ageDays: null, label: 'Missing · defaults', tone: 'bad', stale: true };
  const ms = Date.parse(entry.fetchedAt);
  if (!Number.isFinite(ms)) return { ageDays: null, label: 'Undated', tone: 'warn', stale: true };
  const ageMs = Math.max(0, now - ms);
  const ageDays = ageMs / 864e5;
  const limit = SNAPSHOT_STALE_DAYS[entry.cadence] ?? SNAPSHOT_STALE_DAYS.monthly;
  const stale = entry.status === 'stale' || ageDays > limit;
  const ageText = ageDays < 1 / 24 ? 'just now'
    : ageDays < 1 ? `${Math.round(ageDays * 24)}h ago`
    : `${Math.round(ageDays)}d ago`;
  const tone = stale ? 'bad' : entry.status === 'partial' ? 'warn' : 'ok';
  const statusLabel = entry.status || (stale ? 'stale' : 'ok');
  return { ageDays: +ageDays.toFixed(2), label: `${statusLabel} · ${ageText}`, tone, stale };
}
