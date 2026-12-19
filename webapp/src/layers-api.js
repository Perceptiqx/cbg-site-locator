let pending = null;
let loaded = null;

function load() {
  if (loaded) return Promise.resolve(loaded);
  if (!pending) pending = import('./layers-panel.js').then(m => { loaded = m; return m; });
  return pending;
}

export function initLayersPanel() {
  return load().then(m => m.initLayersPanel());
}

export function refreshLayersPanel() {
  if (!loaded) return;
  loaded.refreshLayersPanel();
}

export function toggleLayers(on) {
  return load().then(m => {
    m.initLayersPanel();
    m.toggleLayers(on);
  });
}

export function layersPanelLoaded() {
  return !!loaded;
}
