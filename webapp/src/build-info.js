/** Build identity injected at Vite build time (see vite.config.js). */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const GIT_SHA = typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev';
export const MODEL_LABEL = typeof __MODEL_LABEL__ !== 'undefined' ? __MODEL_LABEL__ : '9.3.1';

/** Footer: model version + data dates (no CONCEPT / recorded-data replay labels). */
export function buildLabel(dataDates = null) {
  const parts = [`Model ${MODEL_LABEL}`];
  if (Array.isArray(dataDates) && dataDates.length) {
    parts.push(`Data as of ${dataDates.join(' · ')}`);
  }
  parts.push(`v${APP_VERSION}`, GIT_SHA);
  return parts.join(' · ');
}

/** Extract footer date strings from live analysis payload. */
export function dataDatesFromLive(live = {}) {
  const dates = [];
  if (live?.gwWellsSnap?.asOf) dates.push(`wells ${String(live.gwWellsSnap.asOf).slice(0, 10)}`);
  if (live?.buildings?.fetchedAt) dates.push(`buildings ${String(live.buildings.fetchedAt).slice(0, 10)}`);
  if (live?.gw?.snapshotAsOf) dates.push(`gw ${String(live.gw.snapshotAsOf).slice(0, 10)}`);
  return dates;
}
