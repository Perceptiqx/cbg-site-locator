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

/** Any engine source that failed after retries (score or money). */
export function failedEngineSources(live = {}) {
  return ENGINE_SOURCES.filter((s) => live?.err?.[s.errKey]).map((s) => s.label);
}

/** @deprecated alias */
export function scoreSourceFailures(live = {}) {
  return failedEngineSources(live);
}

function failureHints(live = {}) {
  const hints = [];
  if (live?.err?.gwCategory) hints.push('water category uses the planning midpoint');
  if (live?.err?.napierGrid) hints.push('Napier sign-up share is unresolved');
  if (live?.err?.land) hints.push('land statistics may be stale or missing');
  if (live?.err?.osm) hints.push('setback and road-access checks may be incomplete');
  if (live?.err?.buildings) hints.push('habitation setback uses fallback cells');
  if (live?.err?.rain || live?.err?.soil) hints.push('Napier crop and zone assumptions use defaults');
  if (live?.err?.flood) hints.push('flood screen unresolved');
  if (live?.err?.livestock) hints.push('cow-dung supply share uses defaults');
  if (live?.err?.industries || live?.err?.utilities) hints.push('running-cost and residue inputs may omit mapped plants');
  if (live?.err?.routes) hints.push('haul and cascade km may use straight-line estimates');
  if (live?.err?.gwWellsSnap) hints.push('well panel uses category-only groundwater');
  if (live?.err?.place) hints.push('location labels may be incomplete');
  return hints;
}

export function sourceFailureNote(live = {}) {
  const failed = failedEngineSources(live);
  if (!failed.length) return null;
  const hints = failureHints(live);
  const tail = hints.length ? ` (${hints.join('; ')})` : '';
  return `${failed.join(', ')} unavailable${tail}.`;
}

/** @deprecated alias */
export function scoreSourceNote(live = {}) {
  return sourceFailureNote(live);
}

export function dataAsOfLabel(live = {}, modelVersion = '') {
  const dates = [];
  if (live?.gwWellsSnap?.asOf) dates.push(`wells ${live.gwWellsSnap.asOf.slice(0, 10)}`);
  if (live?.buildings?.fetchedAt) dates.push(`buildings ${String(live.buildings.fetchedAt).slice(0, 10)}`);
  const v = modelVersion ? `Model ${modelVersion}` : 'Model';
  return dates.length ? `${v} · Data as of ${dates.join(' · ')}` : v;
}