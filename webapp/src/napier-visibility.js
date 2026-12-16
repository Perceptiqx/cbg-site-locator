/**
 * Single Napier-land visibility decision for Site mode.
 * Desired = f(mode, tab, per-site toggle). Toggle is session-only for the
 * current pin — never persisted across sites or reloads.
 */
import { app } from './app.js';

/** @type {string|null} */
let siteKey = null;
/** Per-site user toggle (Supply / Layers). Resets when the pin changes. */
let siteToggle = false;

function keyForPoint(pt) {
  if (!pt || !Number.isFinite(+pt[0]) || !Number.isFinite(+pt[1])) return null;
  return `${(+pt[0]).toFixed(5)},${(+pt[1]).toFixed(5)}`;
}

/** Reset toggle when analysing a different pin (or leaving Site). */
export function bindNapierSite(pt) {
  const next = keyForPoint(pt);
  if (next !== siteKey) {
    siteKey = next;
    siteToggle = false;
    if (app.visible) app.visible._napierLand = false;
  }
  return siteKey;
}

export function clearNapierSite() {
  siteKey = null;
  siteToggle = false;
  if (app.visible) app.visible._napierLand = false;
}

export function getNapierSiteToggle() {
  return !!siteToggle;
}

/** User flipped Napier land for the current site only. */
export function setNapierSiteToggle(on) {
  siteToggle = !!on;
  if (app.visible) app.visible._napierLand = siteToggle;
  return siteToggle;
}

/**
 * @param {{ mode?: string, tab?: string, siteToggle?: boolean }} args
 * @returns {boolean} whether Napier hex/grid layers should be visible
 */
export function napierLandDesired(args = {}) {
  // Prefer explicit site mode — never treat a dual-class race as explore.
  const mode = args.mode ?? (typeof document !== 'undefined'
    ? (document.body?.classList.contains('map-mode-site')
      ? 'site'
      : (document.body?.classList.contains('map-mode-explore') ? 'explore' : 'site'))
    : 'site');
  const toggle = args.siteToggle != null ? !!args.siteToggle : siteToggle;
  // Explore: never show hex. Site: only the per-site toggle (any analysis tab).
  if (mode !== 'site') return false;
  void args.tab; // reserved — presets keep napierLand false; toggle is the only on-ramp
  return toggle;
}

/**
 * Apply desired visibility. Async napierGrid callbacks must call this — never
 * `if (app.visible._napierLand) setNapierLandVisible(true)`.
 */
export function applyNapierLandVisibility(applyFn, opts = {}) {
  const desired = napierLandDesired(opts);
  if (app.visible) app.visible._napierLand = desired;
  if (typeof applyFn === 'function') applyFn(desired);
  return desired;
}
