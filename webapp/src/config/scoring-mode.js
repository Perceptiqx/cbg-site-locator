// Model 9.3.1 — sculpted repayment fixed at close. Prefs force-migrate to 9.3.1.
// Saved assessment snapshots keep their own modelVersion label for "Older model — reassess".
import { store } from '../lib/store.js';

export const MODEL_85_VERSION = '9.3.1';
export const DEFAULT_SCORING_MODEL = '9.3.1';
export const SCORING_MODELS = {
  '9.3.1': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '9.3': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '9.1.1': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '9.1': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '9.0': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.9': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.8.2': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.8.1': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.8': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.7.1': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.7': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
  '8.5': { id: '9.3.1', label: '9.3.1', version: MODEL_85_VERSION },
};

let overrideMode = null;

/** Map any store/URL/radio value to 9.3.1 (force-migrate legacy prefs). */
export function normaliseScoringModel(mode) {
  void mode;
  return '9.3.1';
}

export function getScoringModel() {
  if (overrideMode) return overrideMode;
  const raw = store.get('scoringModel', DEFAULT_SCORING_MODEL);
  const next = normaliseScoringModel(raw);
  // Persist migration so legacy store keys do not linger.
  if (raw !== next) store.set('scoringModel', next);
  return next;
}

export function setScoringModel(mode) {
  const next = normaliseScoringModel(mode);
  overrideMode = next;
  store.set('scoringModel', next);
  if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('scoring-model-changed', { detail: { mode: next, version: MODEL_85_VERSION } }));
  }
  return next;
}

export function activeModelVersion(mode = getScoringModel()) {
  void mode;
  return MODEL_85_VERSION;
}

export function resetScoringModelOverride() {
  overrideMode = null;
}

// Route portfolio: relative weights for trunk / CGD / cascade what-if offtake credit.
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
