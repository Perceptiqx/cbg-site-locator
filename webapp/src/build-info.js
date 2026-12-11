/** Build identity injected at Vite build time (see vite.config.js). */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const GIT_SHA = typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev';
export const MODEL_LABEL = typeof __MODEL_LABEL__ !== 'undefined' ? __MODEL_LABEL__ : '8.8.2';

export function buildLabel() {
  return `${MODEL_LABEL} · v${APP_VERSION} · ${GIT_SHA}`;
}
