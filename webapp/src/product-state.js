import { store } from './lib/store.js';

/** Permanent GeoJSON layers toggled from the header masters and right drawer. */
export const MAP_GROUPS = [
  { id: 'gasgrid', label: 'Gas grid', layers: ['pipelines', 'ipsv'], color: '#0b8068', note: 'Trunk pipelines and GAIL IP/SV tap-offs' },
  { id: 'cgd', label: 'CGD', layers: ['cng', 'cgs', 'mother', 'infra'], color: '#4774d4', note: 'City gates, mother stations and CNG outlets' },
  { id: 'plants', label: 'Plants', layers: ['plants'], color: '#2c9272', note: 'GOBARdhan-registered CBG projects' },
  { id: 'kvk', label: 'KVKs', layers: ['kvks'], color: '#00695c', note: 'Krishi Vigyan Kendras from the GOBARdhan public map' },
  { id: 'industry', label: 'Industry', layers: ['sources'], color: '#8661ad', note: 'Mills, industries and utility references' },
  { id: 'sites', label: 'My sites', layers: ['sites'], color: '#d93025', note: 'Saved candidate pins in this browser' },
];

/**
 * Analysis-radius focus overlays (and farmland shade). Preferences live here so they are toggled
 * from the main filter rail, not inside the Analyse panel.
 */
export const FOCUS_MASTERS = [
  { id: 'land', label: 'Land', color: '#7cb342', note: 'Farmland and convertible land shade inside the analysis radius', kind: 'land' },
  { id: 'water', label: 'Water', color: '#1967d2', note: 'Groundwater monitoring wells around the pin', kind: 'group', groups: ['water'] },
  { id: 'power', label: 'Power', color: '#f9ab00', note: 'Substations and voltage-tagged lines around the pin', kind: 'group', groups: ['power'] },
  { id: 'livestock', label: 'Livestock', color: '#8d6e63', note: 'Goshalas and dairy farms around the pin', kind: 'group', groups: ['livestock'] },
  { id: 'focusIndustry', label: 'Pin industries', color: '#7b61a8', note: 'Industry leads inside the analysis radius (with the Industry layer)', kind: 'group', groups: ['industry', 'feed'] },
];

export const MAP_PRESETS = [
  {
    id: 'injection',
    label: 'Injection hunt',
    note: 'Pipelines, tap-offs, CGD and plants',
    layers: { gasgrid: true, cgd: true, plants: true, kvk: true, industry: false, sites: true },
    focus: { land: false, water: false, power: false, livestock: false, focusIndustry: false },
  },
  {
    id: 'feedstock',
    label: 'Feedstock hunt',
    note: 'Industry, plants, land and livestock',
    layers: { gasgrid: false, cgd: false, plants: true, kvk: true, industry: true, sites: true },
    focus: { land: true, water: true, power: false, livestock: true, focusIndustry: true },
  },
  {
    id: 'clean',
    label: 'Clean map',
    note: 'Saved sites only',
    layers: { gasgrid: false, cgd: false, plants: false, kvk: false, industry: false, sites: true },
    focus: { land: false, water: false, power: false, livestock: false, focusIndustry: false },
  },
];

const DEFAULT_FOCUS = { land: true, water: true, power: true, livestock: true, focusIndustry: true };
let memoryFocus = null;

export function initialVisibility(layers, saved = {}, migrated = false) {
  return Object.fromEntries(layers.map(l => [l.id, migrated ? (saved[l.id] ?? (l.id === 'sites')) : l.id === 'sites']));
}

export function groupState(group, visible) {
  const n = group.layers.filter(id => visible[id]).length;
  return n === 0 ? 'off' : n === group.layers.length ? 'on' : 'mixed';
}

export function groupCount(group, raw) {
  return group.layers.reduce((n, id) => n + (raw[id]?.features?.length || 0), 0);
}

export function getFocusPrefs() {
  const saved = store.get('focusPrefs', null) ?? memoryFocus;
  return { ...DEFAULT_FOCUS, ...(saved && typeof saved === 'object' ? saved : {}) };
}

export function setFocusPrefs(next) {
  const prefs = { ...DEFAULT_FOCUS, ...next };
  memoryFocus = prefs;
  store.set('focusPrefs', prefs);
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('focus-prefs-changed', { detail: prefs }));
  return prefs;
}

export function toggleFocusMaster(id, on) {
  const prefs = getFocusPrefs();
  prefs[id] = on;
  return setFocusPrefs(prefs);
}

export function focusMasterState(id, prefs = getFocusPrefs()) {
  return prefs[id] ? 'on' : 'off';
}

/** Translate focus prefs into sitemap focus view flags. */
export function focusViewFromPrefs(prefs = getFocusPrefs()) {
  const groups = new Set(['gas', 'plants', 'farms', 'grid']);
  for (const m of FOCUS_MASTERS) {
    if (m.kind !== 'group' || !prefs[m.id]) continue;
    for (const g of m.groups) groups.add(g);
  }
  return { land: !!prefs.land, groups: [...groups] };
}
