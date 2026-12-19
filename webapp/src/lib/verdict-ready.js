const SETTLED = new Set(['ready', 'partial', 'unavailable', 'skipped']);

export const SCORE_TASKS = ['place', 'land', 'osm', 'napierGrid', 'gwCategory'];
export const MONEY_TASKS = ['place', 'land', 'osm', 'rain', 'soil', 'flood', 'livestock', 'utilities', 'industries', 'routes', 'napierGrid', 'gwCategory'];

function taskState(progress, id) {
  return (progress?.tasks || []).find(t => t.id === id)?.state;
}

export function settled(progress, id) {
  return SETTLED.has(taskState(progress, id));
}

/** Provisional site score may show once the inputs that feed the five score parts are in. Groundwater wells are not required. */
export function scoreInputsReady({ progress, live } = {}) {
  const cat = !!(live?.gw?.category?.category || live?.gwCategory?.category || live?.err?.gwCategory);
  const napier = !!(live?.napierGrid || live?.err?.napierGrid);
  const land = !!(live?.land || live?.err?.land);
  const osm = !!(live?.osm || live?.err?.osm);
  const place = !!(live?.place || live?.err?.place);
  if (progress?.tasks?.length) {
    return cat && napier && land && osm && place;
  }
  return cat && napier && land && osm && place;
}

/** Bankable verdict, loan tester and bank pack wait until money inputs are final. Live well trend is not a money input. */
export function moneyInputsFinal({ progress, live } = {}) {
  if (!scoreInputsReady({ progress, live })) return false;
  const keys = ['rain', 'soil', 'flood', 'livestock', 'utilities', 'industries', 'routes'];
  return keys.every(k => live?.[k] || live?.err?.[k]);
}

export function stillLoadingLabels(progress, live) {
  const labels = [];
  const names = {
    place: 'Location', land: 'Land cover', osm: 'Local map', napierGrid: 'Napier tiles',
    rain: 'Climate', soil: 'Soil', flood: 'Flood screen', livestock: 'Cow dung sites',
    utilities: 'Utility GIS', industries: 'Industries', routes: 'Road routes', gw: 'Groundwater wells',
  };
  for (const [id, label] of Object.entries(names)) {
    if (id === 'napierGrid') {
      if (!(live?.napierGrid || live?.err?.napierGrid)) labels.push(label);
      continue;
    }
    if (id === 'gw') continue; // wells update the Water detail panel only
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
