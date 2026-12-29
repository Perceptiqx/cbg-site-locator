import { store } from './lib/store.js';
import { normaliseInputs } from './engine.js';
import { getDraft, putDraft } from './site-drafts.js';

export { getDraft };

export function siteScenario(pt, id) {
  const saved = id ? store.get('userSites', []).find(s => s.id === id) : null;
  return normaliseInputs(saved?.inputs || getDraft(pt)?.inputs || {});
}
export function savedLiveSnapshots(id, pt) {
  const saved = id ? store.get('userSites', []).find(s => s.id === id) : null;
  return saved?.liveSnapshots || getDraft(pt)?.liveSnapshots || null;
}
export function setDraft(pt, inputs, snapshot, liveSnapshots) {
  const prev = getDraft(pt);
  putDraft(pt, { inputs: normaliseInputs(inputs), snapshot, liveSnapshots: liveSnapshots || prev?.liveSnapshots || null });
}
export function persistScenario(id, inputs, snapshot, liveSnapshots) {
  const list = store.get('userSites', []), s = list.find(s => s.id === id); if (!s) return false;
  s.inputs = normaliseInputs(inputs); s.snapshot = snapshot;
  if (liveSnapshots && Object.keys(liveSnapshots).length) s.liveSnapshots = { ...(s.liveSnapshots || {}), ...liveSnapshots };
  s.updatedAt = new Date().toISOString(); return store.set('userSites', list);
}
