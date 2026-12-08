// Default Model 8.5 (pin-driven site score). Supersedes 8.4 / 8.3 / 8.2 / 8.1. Legacy screening-7.3l stays selectable.
import { store } from '../lib/store.js';

export const SCORE_MODEL_73 = 'screening-7.3l';
/** Model 8.5 supersedes 8.4–8.1b; keep MODEL_81/82/83/84 aliases so existing === checks still match. */
export const MODEL_85_VERSION = '8.5';
export const MODEL_84_VERSION = MODEL_85_VERSION;
export const MODEL_83_VERSION = MODEL_85_VERSION;
export const MODEL_82_VERSION = MODEL_85_VERSION;
export const MODEL_81_VERSION = MODEL_85_VERSION;
export const DEFAULT_SCORING_MODEL = '8.5';
export const SCORING_MODELS = {
  // Canonical legacy id matches the label; '7.3k' remains an input/store alias only.
  '7.3l': { id: '7.3l', label: '7.3l', version: SCORE_MODEL_73 },
  '7.3k': { id: '7.3l', label: '7.3l', version: SCORE_MODEL_73 },
  '8.5': { id: '8.5', label: '8.5', version: MODEL_85_VERSION },
  // Legacy store / URL values map to 8.5
  '8.4': { id: '8.5', label: '8.5', version: MODEL_85_VERSION },
  '8.3': { id: '8.5', label: '8.5', version: MODEL_85_VERSION },
  '8.2': { id: '8.5', label: '8.5', version: MODEL_85_VERSION },
  '8.1': { id: '8.5', label: '8.5', version: MODEL_85_VERSION },
};

const LEGACY_BANNER_KEY = 'legacyModelBannerDismissed';

let overrideMode = null;

/** Map store/URL/radio values to a canonical model id. Stored 7.3k/7.3l is never migrated to 8.5. */
export function normaliseScoringModel(mode) {
  if (mode === '8.1' || mode === '8.2' || mode === '8.3' || mode === '8.4' || mode === '8.5') return '8.5';
  if (mode === '7.3k' || mode === '7.3l') return '7.3l';
  return DEFAULT_SCORING_MODEL;
}

export function getScoringModel() {
  if (overrideMode) return overrideMode;
  return normaliseScoringModel(store.get('scoringModel', DEFAULT_SCORING_MODEL));
}

export function setScoringModel(mode) {
  const next = normaliseScoringModel(mode);
  overrideMode = next;
  store.set('scoringModel', next);
  if (next === '8.5') store.set(LEGACY_BANNER_KEY, true);
  if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('scoring-model-changed', { detail: { mode: next, version: activeModelVersion(next) } }));
  }
  return next;
}

export function activeModelVersion(mode = getScoringModel()) {
  return normaliseScoringModel(mode) === '8.5' ? MODEL_85_VERSION : SCORE_MODEL_73;
}

export function isLegacyScoringModel(mode = getScoringModel()) {
  return normaliseScoringModel(mode) === '7.3l';
}

/** One-time banner when the browser is still on legacy 7.3l. */
export function shouldShowLegacyModelBanner() {
  return isLegacyScoringModel() && !store.get(LEGACY_BANNER_KEY, false);
}

export function dismissLegacyModelBanner() {
  store.set(LEGACY_BANNER_KEY, true);
}

export function resetScoringModelOverride() {
  overrideMode = null;
}

// Model 8.x route portfolio: relative weights for trunk injection, CGD DC unit and cascade to a station.
// No assignment probability is published, so the library default is equal weights; the user may edit them.
export const ROUTE_MODES = ['trunk', 'cgd', 'cascade'];

/** Normalised shares (sum 1). Missing, negative or non-finite weights count as 0; all-zero falls back to equal. */
export function normaliseRouteWeights(weights) {
  const raw = Object.fromEntries(ROUTE_MODES.map(m => [m, Number.isFinite(+weights?.[m]) && +weights[m] > 0 ? +weights[m] : 0]));
  const total = ROUTE_MODES.reduce((s, m) => s + raw[m], 0);
  return Object.fromEntries(ROUTE_MODES.map(m => [m, total > 0 ? raw[m] / total : 1 / ROUTE_MODES.length]));
}

/** The user's stored relative weights, or null to use the library default. */
export function getRouteWeights() {
  const w = store.get('routeWeights', null);
  return w && typeof w === 'object' ? Object.fromEntries(ROUTE_MODES.map(m => [m, Number.isFinite(+w[m]) && +w[m] >= 0 ? +w[m] : 0])) : null;
}

export function setRouteWeights(weights) {
  const next = weights == null ? null : Object.fromEntries(ROUTE_MODES.map(m => [m, Number.isFinite(+weights[m]) && +weights[m] >= 0 ? +weights[m] : 0]));
  if (next && ROUTE_MODES.every(m => next[m] === 0)) return setRouteWeights(null);
  if (next) store.set('routeWeights', next); else store.del('routeWeights');
  if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('scoring-model-changed', { detail: { routeWeights: next } }));
  }
  return next;
}
