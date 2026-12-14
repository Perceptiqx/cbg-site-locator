/** Build identity injected at Vite build time (see vite.config.js). */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const GIT_SHA = typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev';
export const MODEL_LABEL = typeof __MODEL_LABEL__ !== 'undefined' ? __MODEL_LABEL__ : '9.3.1';

/** Footer: model version + data dates (no CONCEPT / recorded-data replay labels). */
export function buildLabel(dataDates = null) {
  const dates = Array.isArray(dataDates) && dataDates.length
    ? dataDates.join(' · ')
    : 'policy + live sources';
  return `Model ${MODEL_LABEL} · ${dates} · v${APP_VERSION} · ${GIT_SHA}`;
}
