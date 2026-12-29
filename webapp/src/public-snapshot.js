import { app, toast } from './app.js';
import { store } from './lib/store.js';
import { prepareFeatures, applyFilters } from './mapcore.js';
import { buildIndex } from './analysis.js';
import { siteRefreshFailedForScore } from './lib/refresh-score-sources.js';
import { gobardhanLayerIds } from '../shared/gobardhan-features.js';

export function applyPublicSnapshot(s, { persist = false } = {}) {
  if (!s || typeof s !== 'object') return;
  const previous = store.get('publicSnapshot:v2');
  const incoming = Array.isArray(s.operatorUpdates) ? s.operatorUpdates : [];
  const oldUpdates = Array.isArray(previous?.operatorUpdates) ? previous.operatorUpdates : [];
  const updates = [...oldUpdates.filter(x => !incoming.some(y => y.id === x.id && y.sourceLayer === x.sourceLayer)), ...incoming];
  if (persist) {
    s = { ...s, operatorUpdates: updates };
    if (previous) s = { ...previous, ...s, layers: { ...(previous.layers || {}), ...(s.layers || {}) }, ga: s.ga || previous.ga, links: s.links || previous.links };
  }
  const publicPointLayers = new Set(['plants', 'ipsv', ...gobardhanLayerIds()]);
  for (const [id, fc] of Object.entries(s.layers || {})) {
    if (!publicPointLayers.has(id) || !Array.isArray(fc?.features) || !fc.features.length) continue;
    if (!fc.features.every(f => f?.geometry?.type === 'Point' && f.geometry.coordinates.length === 2 && f.geometry.coordinates.every(Number.isFinite) && f.properties?.id)) continue;
    app.raw[id] = structuredClone(fc);
    prepareFeatures(id);
    applyFilters(id);
  }
  for (const id of ['cng', 'mother', 'cgs']) {
    const rows = updates.filter(x => x.id === id), expected = id === 'cgs' ? 2 : id === 'mother' ? 2 : 1;
    if (rows.length !== expected) continue;
    const keep = (app.raw[id]?.features || []).filter(f => f.properties.operator !== 'Megha City Gas');
    const next = rows.flatMap(x => x.features);
    if (!next.length) continue;
    app.raw[id] = { type: 'FeatureCollection', features: [...keep, ...structuredClone(next)] };
    prepareFeatures(id);
    applyFilters(id);
  }
  if (s.ga && Object.keys(s.ga).length) app.ga = structuredClone(s.ga);
  if (s.links?.features) {
    app.links = structuredClone(s.links);
    app.map.getSource('ov-links')?.setData(app.links);
  }
  app.refreshStatus = s.sources || [];
  if (Array.isArray(s.manifestUpdates) && s.manifestUpdates.length) {
    const nextDatasets = { ...(app.manifest?.datasets || {}) };
    for (const m of s.manifestUpdates) {
      if (m?.dataset) nextDatasets[m.dataset] = { ...(nextDatasets[m.dataset] || {}), ...m };
    }
    app.manifest = { ...(app.manifest || {}), datasets: nextDatasets };
  }
  if (s.refreshed_at) app.manifest = { ...app.manifest, last_refresh: s.refreshed_at };
  if (persist && app.manifest) store.set('dataManifest:v1', app.manifest);
  buildIndex(app);
  document.dispatchEvent(new CustomEvent('data-changed'));
  if (persist && !store.set('publicSnapshot:v2', s)) toast('Data updated for this visit; browser storage is full.', 5000);
}

export function restorePublicSnapshot() {
  const s = store.get('publicSnapshot:v2');
  if (s) try { applyPublicSnapshot(s); } catch { store.del('publicSnapshot:v2'); }
}

/** Refresh stale public snapshots without blocking the map or loading Settings. */
export async function refreshOnStart() {
  const last = store.get('publicSnapshot:v2');
  if (last && Date.now() - Date.parse(last.refreshed_at) < 6 * 3600000) return;
  try {
    const r = await fetch('api/refresh?snapshot=1');
    if (!r.ok) {
      app.siteRefreshFailed = true;
      return;
    }
    let s;
    try {
      s = await r.json();
    } catch {
      app.siteRefreshFailed = true;
      return;
    }
    const updated = !!s.sources?.some(x => x.status === 'updated');
    app.siteRefreshFailed = siteRefreshFailedForScore(s.sources);
    applyPublicSnapshot(s, { persist: updated });
    // Nothing new: do not re-run every source check for the open site.
    if (updated) document.dispatchEvent(new CustomEvent('site-data-refresh'));
  } catch {
    app.siteRefreshFailed = true;
    /* Bundled/last good data stays usable. Settings exposes retry. */
  }
}
