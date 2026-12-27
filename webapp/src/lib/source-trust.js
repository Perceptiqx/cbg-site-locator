/**
 * T1 — score/money inputs must come from snapshot or settle unavailable; no silent live fallback.
 */

export const ENGINE_SOURCES = [
  { key: 'place', label: 'Location', liveKey: 'place', errKey: 'place' },
  { key: 'land', label: 'Land cover', liveKey: 'land', errKey: 'land' },
  { key: 'osm', label: 'Local map', liveKey: 'osm', errKey: 'osm' },
  { key: 'buildings', label: 'Open Buildings', liveKey: 'buildings', errKey: 'buildings' },
  { key: 'napierGrid', label: 'Napier tiles', liveKey: 'napierGrid', errKey: 'napierGrid' },
  { key: 'gwCategory', label: 'Groundwater category', liveKey: 'gwCategory', errKey: 'gwCategory' },
  { key: 'gwWellsSnap', label: 'Groundwater wells snapshot', liveKey: 'gwWellsSnap', errKey: 'gwWellsSnap' },
  { key: 'rain', label: 'Climate', liveKey: 'rain', errKey: 'rain' },
  { key: 'soil', label: 'Soil', liveKey: 'soil', errKey: 'soil' },
  { key: 'flood', label: 'Flood screen', liveKey: 'flood', errKey: 'flood' },
  { key: 'livestock', label: 'Cow dung sites', liveKey: 'livestock', errKey: 'livestock' },
  { key: 'utilities', label: 'Utility GIS', liveKey: 'utilities', errKey: 'utilities' },
  { key: 'industries', label: 'Industries', liveKey: 'industries', errKey: 'industries' },
  { key: 'routes', label: 'Road routes', liveKey: 'routes', errKey: 'routes' },
];

function settled(live, errKey, liveKey) {
  return !!(live?.[liveKey] || live?.err?.[errKey]);
}

/** Sources that must be snapshot-backed or marked unavailable before a final verdict. */
export function engineSourceGaps(live = {}) {
  const gaps = [];
  for (const s of ENGINE_SOURCES) {
    if (!settled(live, s.errKey, s.liveKey)) gaps.push(s.label);
  }
  return gaps;
}

/** When a source failed but score proceeded via prior — name it for provisional copy. */
export function provisionalSourceFailures(live = {}) {
  const out = [];
  for (const s of ENGINE_SOURCES) {
    if (live?.err?.[s.errKey]) out.push(s.label);
  }
  return out;
}

const SCORE_SOURCE_KEYS = [
  { errKey: 'place', label: 'Location' },
  { errKey: 'land', label: 'Land cover' },
  { errKey: 'osm', label: 'Local map' },
  { errKey: 'buildings', label: 'Open Buildings' },
  { errKey: 'napierGrid', label: 'Napier tiles' },
  { errKey: 'gwCategory', label: 'Groundwater category' },
  { errKey: 'gwWellsSnap', label: 'Groundwater wells snapshot' },
];

/** Score-path sources that failed after retries (final score still shown with a note). */
export function scoreSourceFailures(live = {}) {
  const out = [];
  for (const s of SCORE_SOURCE_KEYS) {
    if (live?.err?.[s.errKey]) out.push(s.label);
  }
  return out;
}

export function scoreSourceNote(live = {}) {
  const failed = scoreSourceFailures(live);
  if (!failed.length) return null;
  const mids = [];
  if (live?.err?.gwCategory) mids.push('water category uses the planning midpoint');
  if (live?.err?.napierGrid) mids.push('Napier sign-up share is unresolved');
  const mid = mids.length ? ` (${mids.join('; ')})` : '';
  return `${failed.join(', ')} unavailable${mid}.`;
}

export function dataAsOfLabel(live = {}, modelVersion = '') {
  const dates = [];
  if (live?.gwWellsSnap?.asOf) dates.push(`wells ${live.gwWellsSnap.asOf.slice(0, 10)}`);
  if (live?.buildings?.fetchedAt) dates.push(`buildings ${String(live.buildings.fetchedAt).slice(0, 10)}`);
  const v = modelVersion ? `Model ${modelVersion}` : 'Model';
  return dates.length ? `${v} · Data as of ${dates.join(' · ')}` : v;
}