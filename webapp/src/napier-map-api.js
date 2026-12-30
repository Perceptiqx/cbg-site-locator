/** Lazy Napier map overlay so the boot graph does not pay for H3 fill code. */
let loaded = null;
let pending = null;

function load() {
  if (loaded) return Promise.resolve(loaded);
  if (!pending) pending = import('./napier-map.js').then(m => { loaded = m; return m; });
  return pending;
}

function apply(fn) {
  try { fn(); } catch { /* map stub / style loading */ }
}

export function napierMapReady() {
  return load();
}

export function setNapierLandVisible(on) {
  if (loaded) return apply(() => loaded.setNapierLandVisible(on));
  if (on) return load().then(m => apply(() => m.setNapierLandVisible(on))).catch(() => {});
}

export function setNapierZoneVisible(on) {
  if (loaded) return apply(() => loaded.setNapierZoneVisible(on));
  if (on) return load().then(m => apply(() => m.setNapierZoneVisible(on))).catch(() => {});
}

export function setNapierShowExcluded(on) {
  if (loaded) return apply(() => loaded.setNapierShowExcluded(on));
  return load().then(m => apply(() => m.setNapierShowExcluded(on))).catch(() => {});
}

export function napierHexFeatureCount() {
  return loaded ? loaded.napierHexFeatureCount() : 0;
}

export function queryRenderedNapierHexCount(map) {
  return loaded ? loaded.queryRenderedNapierHexCount(map) : 0;
}
