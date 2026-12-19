import { app, toast } from './app.js';
import { store } from './lib/store.js';
import { prepareFeatures, applyFilters, addDataLayer, removeDataLayer } from './mapcore.js';
import { changed } from './saved-sites.js';

export function registerUserLayer({ id, label, color, geojson }, persist = true) {
  geojson.features.forEach((f, i) => { f.properties = f.properties || {}; f.properties.id ??= `${id}-${i}`; });
  const p0 = geojson.features[0]?.properties || {};
  const keys = Object.keys(p0).filter(k => !k.startsWith('_'));
  const nameKey = keys.find(k => /^(name|title|label|plant_name|station|site)$/i.test(k)) || keys.find(k => /name/i.test(k)) || keys[0];
  geojson.features.forEach(f => { f.properties.name ??= f.properties[nameKey] ?? f.properties.id; });
  const g = geojson.features[0]?.geometry?.type || 'Point';
  app.cfg[id] = {
    id, label, group: 'My data', color, visible: true, user: true, kind: `Imported · ${label}`,
    geom: /Polygon/.test(g) ? 'fill' : /Line/.test(g) ? 'line' : 'point',
    render: /Polygon/.test(g) ? 'fill' : /Line/.test(g) ? 'line' : 'circle',
    labelField: 'name', labelMinzoom: 11, search: ['name', ...keys.slice(0, 6)],
    facets: keys.filter(k => { const u = new Set(geojson.features.map(f => f.properties[k])); return u.size > 1 && u.size <= 12; }).slice(0, 3).map(k => ({ field: k, label: k })),
  };
  app.raw[id] = geojson; app.visible[id] = true;
  if (!app.order.includes(id)) app.order.push(id);
  prepareFeatures(id); applyFilters(id);
  if (app.map.isStyleLoaded()) addDataLayer(id);
  if (persist) {
    const list = store.get('userLayers', []).filter(l => l.id !== id);
    list.push({ id, label, color, geojson });
    if (!store.set('userLayers', list)) toast('Layer added for this visit. It is too big to keep in the browser.', 4000);
  }
  changed();
}

export function loadUserLayers() {
  for (const l of store.get('userLayers', [])) try { registerUserLayer(l, false); } catch (e) { console.warn(e); }
}

export function removeUserLayer(id) {
  removeDataLayer(id); delete app.cfg[id]; delete app.raw[id]; delete app.view[id];
  app.order = app.order.filter(x => x !== id);
  store.set('userLayers', store.get('userLayers', []).filter(l => l.id !== id)); changed();
}
