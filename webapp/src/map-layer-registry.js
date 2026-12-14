/**
 * UI 9.4 — single layer registry with explicit allow-lists per mode and tab.
 * Anything not on the active allow-list is HIDDEN (not faded).
 */

/** Permanent GeoJSON / overlay ids known to the map. */
export const REGISTRY_IDS = Object.freeze([
  'sites', 'pipelines', 'ipsv', 'cgs', 'mother', 'cng', 'infra',
  'substations', 'plants', 'kvks', 'sources', 'observed_floods',
  '_rings', '_states', '_opp', '_napierLand', '_napierZone',
  // Synthetic overlays owned by map-modes
  'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-suitability', 'ov-competitors',
  'ov-focus-mask', 'ov-focus-ring', 'ov-focus-pts', 'ov-focus-assets', 'ov-focus-img',
  'ov-napier-land', 'ov-napier-zone', 'ov-napier-smooth', 'ov-napier-plots',
]);

/**
 * Explore mode: gas trunk/spurs + CBG plants + suitability. CNG/fuel gated by zoom separately.
 * Clusters only for plants.
 */
export const EXPLORE_ALLOW = Object.freeze([
  'pipelines', 'ipsv', 'plants', '_states', 'ov-suitability', 'sites',
]);

/** Explore fuel/CGD icons — visible only at zoom ≥ 10 (still on the registry). */
export const EXPLORE_FUEL_ALLOW = Object.freeze(['cng', 'cgs', 'mother', 'infra']);

/**
 * Site tab presets — allow-lists only. Non-listed registry ids stay hidden.
 * Route = money (Money/Route tab).
 */
export const SITE_TAB_ALLOW = Object.freeze({
  decision: [
    'sites', 'pipelines', 'ipsv', '_rings',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-focus-ring',
  ],
  money: [
    'sites', 'pipelines', 'ipsv', '_rings', '_napierZone',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-focus-ring',
  ],
  site: [
    'sites', 'pipelines', 'ipsv', '_rings',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-focus-ring',
  ],
  supply: [
    'sites', '_rings', '_napierZone', 'kvks',
    'ov-focus-ring', 'ov-competitors',
    // Napier land only via toggle — not in default allow
  ],
  insights: [
    'sites', '_rings', 'ov-focus-ring', 'ov-competitors',
  ],
  checks: [
    'sites', '_rings', 'observed_floods',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-focus-ring', 'ov-focus-pts', 'ov-focus-assets',
  ],
  ledger: null, // alias → decision
  todo: null,
  workings: null,
  compare: null,
});

export function allowListFor(mode, tab) {
  if (mode === 'explore') return new Set(EXPLORE_ALLOW);
  const key = tab || 'decision';
  const list = SITE_TAB_ALLOW[key] || SITE_TAB_ALLOW.decision;
  return new Set(list || SITE_TAB_ALLOW.decision);
}

/** Permanent LAYERS registry ids (excludes synthetic overlays). */
export const PERMANENT_LAYER_IDS = Object.freeze([
  'sites', 'pipelines', 'ipsv', 'cgs', 'mother', 'cng', 'infra',
  'substations', 'plants', 'kvks', 'sources', 'observed_floods',
]);

/** Overlay visibility keys controlled via app.visible / setVisible. */
export const VISIBLE_KEYS = Object.freeze([
  ...PERMANENT_LAYER_IDS, '_rings', '_states', '_opp', '_napierLand', '_napierZone',
]);

/**
 * MapLibre layer id prefixes / exact ids that belong to a registry entry.
 * Used by visual-check: queryRenderedFeatures filtered to non-allow-listed sources.
 */
export function mapLayerIdsForRegistry(id, layerIdsMap = {}) {
  if (id.startsWith('ov-')) {
    // Synthetic overlays may have -label / -fill companions
    const base = id;
    return [base, `${base}-label`, `${base}-fill`, `${base}-line`, `${base}-count`, `${base}-cluster`, `${base}-outline`, `${base}-casing`, `${base}-halo`];
  }
  if (id.startsWith('_')) {
    if (id === '_rings') return ['ov-rings', 'ov-rings-label'];
    if (id === '_states') return ['ov-states-fill', 'ov-states-line'];
    if (id === '_opp') return ['ov-opp'];
    if (id === '_napierLand') return ['ov-napier-land-fill', 'ov-napier-land-line', 'ov-napier-smooth-img'];
    if (id === '_napierZone') return ['ov-napier-zone-line'];
  }
  return layerIdsMap[id] || [`ov-${id}`, `ov-${id}-label`, `ov-${id}-cluster`, `ov-${id}-count`, `ov-${id}-casing`, `ov-${id}-outline`];
}

/** Registry ids that must stay hidden in Site/Route (visual-check assertion). */
export const SITE_ROUTE_FORBIDDEN = Object.freeze([
  'cng', 'cgs', 'mother', 'infra', 'substations', 'sources', 'kvks',
  'observed_floods', '_opp', '_napierLand', '_states', 'ov-suitability',
  'ov-napier-land', 'ov-napier-smooth', 'ov-napier-plots',
]);
