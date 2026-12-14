/**
 * UI 9.4 — analysis-tab → map layer presets (+ Customise overrides until tab changes).
 * Numbers stay in the model; this only toggles map chrome.
 */
import { MAP_GROUPS, setFocusPrefs, getFocusPrefs } from './product-state.js';
import { setVisible } from './mapcore.js';
import { setNapierLandVisible, setNapierZoneVisible } from './napier-map.js';
import { app } from './app.js';

/** Preset id mirrors analysis tab id where possible. */
export const TAB_PRESETS = {
  decision: {
    id: 'decision',
    label: 'Decision',
    note: 'Pin, rings and chosen route',
    layers: { gasgrid: true, cgd: false, plants: false, kvk: false, industry: false, sites: true },
    focus: { land: false, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: true, route: true, substations: false },
  },
  money: {
    id: 'money',
    label: 'Money / Route',
    note: 'Tap-off, trunk, numbered cascade stations',
    layers: { gasgrid: true, cgd: true, plants: false, kvk: false, industry: false, sites: true },
    focus: { land: false, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: true, substations: false },
  },
  site: {
    id: 'site',
    label: 'Delivery',
    note: 'Route access for delivery & site',
    layers: { gasgrid: true, cgd: true, plants: false, kvk: false, industry: false, sites: true },
    focus: { land: false, water: false, power: true, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: true, substations: true },
  },
  supply: {
    id: 'supply',
    label: 'Napier',
    note: 'Procurement zone and start-here villages; Napier land only via toggle',
    layers: { gasgrid: false, cgd: false, plants: false, kvk: true, industry: false, sites: true },
    focus: { land: true, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: true, homes: false, route: false, substations: false },
  },
  insights: {
    id: 'insights',
    label: 'Insights',
    note: 'Mandal crop-mix shading (toggle)',
    layers: { gasgrid: false, cgd: false, plants: false, kvk: false, industry: false, sites: true },
    focus: { land: true, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: false, substations: false, cropMix: true },
  },
  checks: {
    id: 'checks',
    label: 'Checks',
    note: 'Homes ring, flood, road, canal, substation',
    layers: { gasgrid: false, cgd: false, plants: false, kvk: false, industry: false, sites: true },
    focus: { land: false, water: true, power: true, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: true, route: false, substations: true, flood: true, road: true, canal: true },
  },
};

/** Map tab id → preset (ledger/todo/workings/compare fall back to decision). */
export function presetForTab(tab) {
  if (TAB_PRESETS[tab]) return TAB_PRESETS[tab];
  if (tab === 'ledger' || tab === 'todo' || tab === 'workings' || tab === 'compare') return TAB_PRESETS.decision;
  return TAB_PRESETS.decision;
}

let activeTab = 'decision';
let customise = false;
let customiseSnapshot = null;

export function getActiveMapTab() {
  return activeTab;
}

export function isCustomiseOpen() {
  return customise;
}

function applyGroupVisibility(layers) {
  for (const [gid, on] of Object.entries(layers || {})) {
    const group = MAP_GROUPS.find(g => g.id === gid);
    if (!group) continue;
    for (const id of group.layers) {
      if (!app.cfg?.[id]) continue;
      setVisible(id, !!on);
    }
  }
}

/**
 * Apply a tab's preset. Clears Customise overrides.
 * @returns {object} the preset applied
 */
export function applyTabPreset(tab) {
  const preset = presetForTab(tab);
  activeTab = preset.id;
  customise = false;
  customiseSnapshot = null;
  try {
    applyGroupVisibility(preset.layers);
    setFocusPrefs({ ...getFocusPrefs(), ...(preset.focus || {}) });
    const o = preset.overlays || {};
    if (o.rings != null) setVisible('_rings', !!o.rings);
    setNapierLandVisible(!!o.napierLand);
    if (o.napierZone != null) setNapierZoneVisible(!!o.napierZone);
  } catch { /* map / napier not ready (unit tests) */ }
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-tab-preset', { detail: { tab: activeTab, preset, customise: false } }));
  }
  return preset;
}

/** Enter Customise: keep current layers as overrides until the tab changes. */
export function openCustomise() {
  customise = true;
  customiseSnapshot = {
    visible: { ...app.visible },
    focus: { ...getFocusPrefs() },
  };
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-tab-preset', { detail: { tab: activeTab, customise: true } }));
  }
  return customiseSnapshot;
}

export function markCustomiseOverride() {
  if (!customise) openCustomise();
}
