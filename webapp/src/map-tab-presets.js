/**
 * UI 9.4 — analysis-tab → map layer presets (+ Customise overrides until tab changes).
 * Visibility is driven by the single layer registry allow-list (hide, never fade).
 */
import { setFocusPrefs, getFocusPrefs } from './product-state.js';
import { setVisible } from './mapcore.js';
import { setNapierLandVisible, setNapierZoneVisible } from './napier-map-api.js';
import { applyNapierLandVisibility } from './napier-visibility.js';
import { app } from './app.js';
import { allowListFor, VISIBLE_KEYS, SITE_TAB_ALLOW, EXPLORE_ALLOW } from './map-layer-registry.js';

/** Preset chrome (legend / focus) mirrors analysis tab id where possible. */
export const TAB_PRESETS = {
  decision: {
    id: 'decision',
    label: 'Decision',
    note: 'Pin, rings, zone and chosen route',
    focus: { land: false, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: true, substations: true },
  },
  money: {
    id: 'money',
    label: 'Money / Route',
    note: 'Tap-off, trunk, numbered cascade stations',
    focus: { land: false, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: true, substations: true },
  },
  site: {
    id: 'site',
    label: 'Delivery',
    note: 'Route access for delivery & site',
    focus: { land: false, water: false, power: true, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: true, substations: true },
  },
  supply: {
    id: 'supply',
    label: 'Napier',
    note: 'Procurement zone and start-here villages; Napier land only via toggle',
    focus: { land: true, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: true, homes: false, route: false, substations: false },
  },
  insights: {
    id: 'insights',
    label: 'Insights',
    note: 'Mandal crop-mix shading (toggle)',
    focus: { land: true, water: false, power: false, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: false, substations: false, cropMix: true },
  },
  checks: {
    id: 'checks',
    label: 'Checks',
    note: 'Homes ring, flood, road, canal, substation',
    focus: { land: false, water: true, power: true, livestock: false, focusIndustry: false },
    overlays: { rings: true, napierLand: false, napierZone: false, homes: false, route: true, substations: true, flood: true, road: true, canal: true },
  },
};

export { SITE_TAB_ALLOW, EXPLORE_ALLOW, allowListFor };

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

/**
 * Apply permanent-layer visibility from the allow-list.
 * Synthetic overlays (ov-*) are handled by map-modes.
 */
export function applyPermanentAllowList(mode, tab) {
  const allow = allowListFor(mode, tab || activeTab);
  for (const id of VISIBLE_KEYS) {
    const listed = allow.has(id);
    if (customise && customiseSnapshot?.visible && listed) {
      try { setVisible(id, !!customiseSnapshot.visible[id]); } catch { /* stub */ }
      continue;
    }
    // Only toggle known permanent / overlay keys; skip unknown cfg gaps quietly.
    if (id.startsWith('_') || app.cfg?.[id] || app.visible?.[id] != null) {
      try { setVisible(id, listed); } catch { /* map stub */ }
    }
  }
  return allow;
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
    // Mode is read lazily by listeners; default site when analysing.
    const mode = (typeof document !== 'undefined' && document.body?.classList.contains('map-mode-explore'))
      ? 'explore' : 'site';
    applyPermanentAllowList(mode, activeTab);
    setFocusPrefs({ ...getFocusPrefs(), ...(preset.focus || {}) });
    const o = preset.overlays || {};
    // Presets never force Napier land on — only the per-site toggle can.
    applyNapierLandVisibility((desired) => setNapierLandVisible(desired), { tab: activeTab });
    void o.napierLand;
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
