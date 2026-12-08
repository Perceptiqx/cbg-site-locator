// Safe rollout toggle between screening-7.3l (default until calibration in B7) and Model 8.2 (supersedes 8.1 beta).
import { store } from '../lib/store.js';

export const SCORE_MODEL_73 = 'screening-7.3l';
/** Model 8.2 supersedes 8.1b; keep MODEL_81_VERSION as an alias so existing === checks still match. */
export const MODEL_82_VERSION = '8.2';
export const MODEL_81_VERSION = MODEL_82_VERSION;
export const DEFAULT_SCORING_MODEL = '7.3k';
export const SCORING_MODELS = {
  '7.3k': { id: '7.3k', label: '7.3l', version: SCORE_MODEL_73 },
  '8.2': { id: '8.2', label: '8.2', version: MODEL_82_VERSION },
  // Legacy store / URL value maps to 8.2
  '8.1': { id: '8.2', label: '8.2', version: MODEL_82_VERSION },
};

let overrideMode = null;

export function normaliseScoringModel(mode) {
  return mode === '8.1' || mode === '8.2' ? '8.2' : DEFAULT_SCORING_MODEL;
}

export function getScoringModel() {
  if (overrideMode) return overrideMode;
  return normaliseScoringModel(store.get('scoringModel', DEFAULT_SCORING_MODEL));
}

export function setScoringModel(mode) {
  const next = normaliseScoringModel(mode);
  overrideMode = next;
  store.set('scoringModel', next);
  if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('scoring-model-changed', { detail: { mode: next, version: activeModelVersion(next) } }));
  }
  return next;
}

export function activeModelVersion(mode = getScoringModel()) {
  return normaliseScoringModel(mode) === '8.2' ? MODEL_82_VERSION : SCORE_MODEL_73;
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
