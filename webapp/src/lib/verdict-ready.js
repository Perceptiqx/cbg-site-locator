const SETTLED = new Set(['ready', 'partial', 'unavailable', 'skipped']);

/** Static pack, live boot, or saved-site snapshot (string or object). */
export function pinGwCategory(live) {
  const boot = live?.gwCategory;
  if (boot?.category) return boot;
  const c = live?.gw?.category;
  if (typeof c === 'string' && c.trim()) return { category: c.trim() };
  if (c?.category) return c;
  return null;
}

export const SCORE_TASKS = ['place', 'land', 'osm', 'buildings', 'napierGrid', 'gwCategory', 'gwWellsSnap'];
export const MONEY_TASKS = ['place', 'land', 'osm', 'buildings', 'rain', 'soil', 'flood', 'livestock', 'utilities', 'industries', 'routes', 'napierGrid', 'gwCategory', 'gwWellsSnap'];

function scoreTaskSettled(live, id) {
  if (!live) return false;
  if (id === 'gwCategory') return !!pinGwCategory(live)?.category || !!live.err?.gwCategory;
  if (id === 'buildings') return !!(live.buildings?.settled || live.buildings?.ready || live.err?.buildings);
  if (id === 'gwWellsSnap') return !!(live.gwWellsSnap?.fromSnapshot || live.err?.gwWellsSnap);
  if (id === 'napierGrid') return !!(live.napierGrid || live.err?.napierGrid);
  return !!(live[id] || live.err?.[id]);
}

function taskState(progress, id) {
  return (progress?.tasks || []).find(t => t.id === id)?.state;
}

export function settled(progress, id) {
  return SETTLED.has(taskState(progress, id));
}

/** Site score once every score-path source has data or a final unavailable (not while still loading). */
export function scoreInputsReady({ progress, live } = {}) {
  if (!SCORE_TASKS.every((id) => scoreTaskSettled(live, id))) return false;
  if (!progress?.tasks?.length) return true;
  const tracked = new Set((progress.tasks || []).map((t) => t.id));
  return SCORE_TASKS.every((id) => {
    if (!tracked.has(id)) return true;
    const st = taskState(progress, id);
    if (SETTLED.has(st)) return true;
    if (live?.err?.[id] && st !== 'loading' && st !== 'queued') return true;
    return false;
  });
}

/** Bankable verdict, loan tester and bank pack wait until money inputs are final. Live well trend is not a money input. */
export function moneyInputsFinal({ progress, live } = {}) {
  if (!scoreInputsReady({ progress, live })) return false;
  const keys = ['rain', 'soil', 'flood', 'livestock', 'utilities', 'industries', 'routes', 'buildings', 'gwWellsSnap'];
  return keys.every(k => {
    if (k === 'buildings') return live?.buildings?.settled || live?.buildings?.ready || live?.err?.buildings;
    if (k === 'gwWellsSnap') return live?.gwWellsSnap?.fromSnapshot || live?.err?.gwWellsSnap;
    return live?.[k] || live?.err?.[k];
  });
}

export function stillLoadingLabels(progress, live) {
  const labels = [];
  const scoreNames = {
    place: 'Location', land: 'Land cover', osm: 'Local map', buildings: 'Open Buildings',
    napierGrid: 'Napier tiles', gwWellsSnap: 'Groundwater wells snapshot',
  };
  if (!pinGwCategory(live)?.category && !live?.err?.gwCategory) {
    labels.push('Groundwater category');
  }
  for (const [id, label] of Object.entries(scoreNames)) {
    if (id === 'napierGrid') {
      if (!(live?.napierGrid || live?.err?.napierGrid)) labels.push(label);
      continue;
    }
    if (id === 'buildings') {
      if (!(live?.buildings?.settled || live?.buildings?.ready || live?.err?.buildings)) labels.push(label);
      continue;
    }
    if (id === 'gwWellsSnap') {
      if (!(live?.gwWellsSnap?.fromSnapshot || live?.err?.gwWellsSnap)) labels.push(label);
      continue;
    }
    if (!(live?.[id] || live?.err?.[id])) labels.push(label);
  }
  for (const t of progress?.tasks || []) {
    if (['queued', 'loading'].includes(t.state) && t.id !== 'gw' && !labels.includes(t.label)) labels.push(t.label);
  }
  return labels;
}

export function provisionalLabel(n, list) {
  const names = (list || []).join(', ');
  return names
    ? `Provisional — ${n} sources still loading: ${names}`
    : `Provisional — ${n} sources still loading`;
}
