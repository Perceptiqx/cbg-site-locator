/**
 * UI 9.4 — single layer registry with explicit allow-lists per mode and tab.
 * Anything not on the active allow-list is HIDDEN (not faded).
 *
 * Grepped addSource / addLayer call sites (webapp/src):
 *   mapcore.js      — ov-states, ov-opp, ov-rings, ov-focus-*, ov-sel*, ov-links,
 *                     ov-measure-*, ov-dem / ov-hillshade, ov-{layerId} data layers
 *   map-modes.js    — ov-homes, ov-site-route, ov-site-stations, ov-competitors, ov-suitability
 *   napier-map.js   — ov-napier-smooth-img, ov-napier-land, ov-napier-zone, ov-napier-plots
 *   land-explorer.js — li-cells / li-fill / li-outline
 */

/** Permanent GeoJSON / overlay ids known to the map. */
export const REGISTRY_IDS = Object.freeze([
  'sites', 'pipelines', 'ipsv', 'cgs', 'mother', 'cng', 'infra',
  'substations', 'plants', 'kvks', 'sources', 'observed_floods',
  '_rings', '_states', '_opp', '_napierLand', '_napierZone',
  // Synthetic overlays owned by map-modes / mapcore / napier / land-explorer
  'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-suitability', 'ov-competitors',
  'ov-focus-mask', 'ov-focus-ring', 'ov-focus-pts', 'ov-focus-assets', 'ov-focus-img',
  'ov-napier-land', 'ov-napier-zone', 'ov-napier-smooth', 'ov-napier-plots',
  'ov-sel', 'ov-sel-lines', 'ov-links', 'ov-measure', 'ov-hillshade', 'li-cells',
]);

/**
 * Exact MapLibre layer ids belonging to each registry key.
 * Used by applyRegistryVisibility and the Site/Route allow-list test.
 */
export const MAP_LAYER_CATALOG = Object.freeze({
  sites: ['ov-sites', 'ov-sites-label', 'ov-sites-cluster', 'ov-sites-count', 'ov-sites-casing', 'ov-sites-outline'],
  pipelines: ['ov-pipelines', 'ov-pipelines-label', 'ov-pipelines-casing', 'ov-pipelines-outline'],
  ipsv: ['ov-ipsv', 'ov-ipsv-label', 'ov-ipsv-cluster', 'ov-ipsv-count', 'ov-ipsv-casing', 'ov-ipsv-outline'],
  cgs: ['ov-cgs', 'ov-cgs-label', 'ov-cgs-cluster', 'ov-cgs-count', 'ov-cgs-casing', 'ov-cgs-outline'],
  mother: ['ov-mother', 'ov-mother-label', 'ov-mother-cluster', 'ov-mother-count', 'ov-mother-casing', 'ov-mother-outline'],
  cng: ['ov-cng', 'ov-cng-label', 'ov-cng-cluster', 'ov-cng-count', 'ov-cng-casing', 'ov-cng-outline'],
  infra: ['ov-infra', 'ov-infra-label', 'ov-infra-cluster', 'ov-infra-count', 'ov-infra-casing', 'ov-infra-outline'],
  substations: ['ov-substations', 'ov-substations-label', 'ov-substations-cluster', 'ov-substations-count'],
  plants: ['ov-plants', 'ov-plants-label', 'ov-plants-cluster', 'ov-plants-count', 'ov-plants-casing', 'ov-plants-outline'],
  kvks: ['ov-kvks', 'ov-kvks-label', 'ov-kvks-cluster', 'ov-kvks-count'],
  sources: ['ov-sources', 'ov-sources-label', 'ov-sources-cluster', 'ov-sources-count'],
  observed_floods: ['ov-observed_floods', 'ov-observed_floods-label', 'ov-observed_floods-fill', 'ov-observed_floods-outline'],
  _rings: ['ov-rings', 'ov-rings-label'],
  _states: ['ov-states-fill', 'ov-states-line'],
  _opp: ['ov-opp'],
  _napierLand: ['ov-napier-land-fill', 'ov-napier-land-line', 'ov-napier-smooth-img'],
  _napierZone: ['ov-napier-zone-line'],
  'ov-homes': ['ov-homes', 'ov-homes-label'],
  'ov-site-route': ['ov-site-route'],
  'ov-site-stations': ['ov-site-stations', 'ov-site-stations-label'],
  'ov-suitability': ['ov-suitability'],
  'ov-competitors': ['ov-competitors'], // label layer forced off — hover only
  'ov-competitors-label': ['ov-competitors-label'],
  'ov-focus-mask': ['ov-focus-mask'],
  'ov-focus-ring': ['ov-focus-ring', 'ov-focus-ring-label'],
  'ov-focus-pts': ['ov-focus-halo', 'ov-focus-label'],
  'ov-focus-assets': ['ov-focus-assets-fill', 'ov-focus-assets-line'],
  'ov-focus-img': ['ov-focus-img'],
  'ov-napier-land': ['ov-napier-land-fill', 'ov-napier-land-line'],
  'ov-napier-zone': ['ov-napier-zone-line'],
  'ov-napier-smooth': ['ov-napier-smooth-img'],
  'ov-napier-plots': ['ov-napier-plots'],
  'ov-sel': ['ov-sel-fill', 'ov-sel-line', 'ov-sel-halo'],
  'ov-sel-lines': ['ov-sel-lines', 'ov-sel-lines-label'],
  'ov-links': ['ov-links'],
  'ov-measure': ['ov-measure-fill', 'ov-measure-outline', 'ov-measure-line', 'ov-measure-pt', 'ov-measure-label'],
  'ov-hillshade': ['ov-hillshade'],
  'li-cells': ['li-fill', 'li-outline'],
});

/** Sources created via addSource (for PR inventory). */
export const MAP_SOURCE_CATALOG = Object.freeze([
  'ov-states', 'ov-opp', 'ov-rings', 'ov-focus-mask', 'ov-focus-ring', 'ov-focus-pts',
  'ov-focus-assets', 'ov-focus-img', 'ov-sel', 'ov-sel-lines', 'ov-links', 'ov-measure',
  'ov-dem', 'ov-dem-hs', 'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
  'ov-suitability', 'ov-napier-land', 'ov-napier-zone', 'ov-napier-smooth-img', 'ov-napier-plots',
  'li-cells',
  // plus ov-{permanentLayerId} from LAYERS config
]);

/**
 * Explore mode: gas trunk/spurs + CBG plants + suitability. CNG/fuel gated by zoom separately.
 * Clusters only for plants.
 */
export const EXPLORE_ALLOW = Object.freeze([
  'pipelines', 'ipsv', 'plants', '_states', 'ov-suitability', 'sites',
  'ov-hillshade', 'ov-measure', 'ov-sel', 'ov-sel-lines', 'ov-links',
]);

/** Explore fuel/CGD icons — visible only at zoom ≥ 11 (still on the registry). */
export const EXPLORE_FUEL_ALLOW = Object.freeze(['cng', 'cgs', 'mother', 'infra']);

/**
 * Site tab presets — allow-lists only. Non-listed registry ids stay hidden.
 * Route / Delivery = `site` tab (cascade list). Money keeps the same map quiet set.
 * Statewide ipsv (green T) is NOT allowed — chosen tap-off + cascade come from
 * ov-site-route / ov-site-stations only. Trunk schematic stays via pipelines.
 */
export const SITE_TAB_ALLOW = Object.freeze({
  // Board 9 Decision: pin, rings, zone, route (+ competitors / homes).
  // No ov-focus-ring — red catchment ring fights the dark-grey 10/25 km rings.
  decision: [
    'sites', 'pipelines', '_rings', '_napierZone',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-hillshade', 'ov-measure', 'ov-sel',
  ],
  money: [
    'sites', 'pipelines', '_rings', '_napierZone',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-hillshade', 'ov-measure', 'ov-sel',
  ],
  // Board 9 Delivery: same + numbered cascade stations.
  site: [
    'sites', 'pipelines', '_rings', '_napierZone',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-hillshade', 'ov-measure', 'ov-sel',
  ],
  supply: [
    'sites', '_rings', '_napierZone', 'kvks',
    'ov-focus-ring', 'ov-competitors', 'ov-hillshade', 'ov-measure', 'ov-sel',
  ],
  insights: [
    'sites', '_rings', 'ov-focus-ring', 'ov-competitors', 'ov-hillshade', 'ov-measure', 'ov-sel',
  ],
  checks: [
    'sites', '_rings', 'observed_floods',
    'ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors',
    'ov-focus-ring', 'ov-focus-pts', 'ov-focus-assets',
    'ov-hillshade', 'ov-measure', 'ov-sel',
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
 * MapLibre layer ids for a registry entry.
 */
export function mapLayerIdsForRegistry(id, layerIdsMap = {}) {
  if (MAP_LAYER_CATALOG[id]) return MAP_LAYER_CATALOG[id];
  if (id.startsWith('ov-')) {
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
  'ipsv', 'plants', 'cng', 'cgs', 'mother', 'infra', 'substations', 'sources', 'kvks',
  'observed_floods', '_opp', '_napierLand', '_states', 'ov-suitability',
  'ov-napier-land', 'ov-napier-smooth', 'ov-napier-plots',
  'ov-focus-pts', 'ov-focus-assets', 'ov-focus-img', 'ov-focus-ring', 'ov-links', 'li-cells',
  'ov-competitors-label',
]);
