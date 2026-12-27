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

// Every source that can move the score. Leaving one out makes the score change after it is shown.
export const SCORE_TASKS = ['place', 'land', 'osm', 'napierGrid', 'gwCategory', 'gwWellsSnap', 'industries', 'utilities', 'rain', 'soil', 'flood'];
export const MONEY_TASKS = ['place', 'land', 'osm', 'rain', 'soil', 'flood', 'livestock', 'utilities', 'industries', 'routes', 'napierGrid', 'gwCategory', 'gwWellsSnap'];

function scoreTaskSettled(live, id) {
  if (!live) return false;
  if (id === 'gwCategory') return !!pinGwCategory(live)?.category || !!live.err?.gwCategory;
  if (id === 'gwWellsSnap') return !!(live.gwWellsSnap?.fromSnapshot || live.err?.gwWellsSnap);
  if (id === 'napierGrid') return !!(live.napierGrid || live.err?.napierGrid);
  if (id === 'industries') return live.industries?.origin === 'live' || !!live.err?.industries;
  return !!(live[id] || live.err?.[id]);
}

function taskState(progress, id) {
  return (progress?.tasks || []).find(t => t.id === id)?.state;
}

export function settled(progress, id) {
  return SETTLED.has(taskState(progress, id));
}

/** Without the grass grid and the local map a number would be a guess, so none is shown. */
export function hasCoreInputs(live) {
  return !!(live?.napierGrid && live?.osm);
}

/**
 * The longest a user waits for a first score. After this the page scores with what has arrived,
 * names what is still loading, and updates once when it lands. A slow public server never holds the page.
 */
export const SCORE_DEADLINE_MS = 7000;

/** Site score once every score-path source has data or a final unavailable (not while still loading). */
export function scoreInputsReady({ progress, live, deadlinePassed = false } = {}) {
  if (deadlinePassed && hasCoreInputs(live) && live.place) return true;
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
  const keys = ['rain', 'soil', 'flood', 'livestock', 'utilities', 'industries', 'routes', 'gwWellsSnap'];
  return keys.every(k => {
    if (k === 'gwWellsSnap') return live?.gwWellsSnap?.fromSnapshot || live?.err?.gwWellsSnap;
    return live?.[k] || live?.err?.[k];
  });
}

export function stillLoadingLabels(progress, live) {
  const labels = [];
  const scoreNames = {
    place: 'Location', land: 'Land cover', osm: 'Local map',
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
