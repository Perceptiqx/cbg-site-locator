// Map engine: sources, layers, filters, selection, base maps, terrain.
import maplibregl from 'maplibre-gl';
import { app, toast } from './app.js';
import { BASEMAPS, LIGHT_BASEMAP_FALLBACKS, DEFAULT_BASEMAP_ID, DEM, FONT, FONT_BOLD } from './config/basemaps.js';
import { HOME_BOUNDS, CLUSTER_RADIUS_KM } from './config/layers.js';
import { registerIcon, installIconHandler } from './lib/icons.js';
import { circle, km } from './lib/geo.js';
import { store } from './lib/store.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const Z_ORDER = ['pipelines', 'cng', 'infra', 'cgs', 'mother', 'plants', 'ipsv', 'sites']; // bottom → top
export const layerIds = {}; // cfg id -> map layer ids
const overlay = { rings: EMPTY, userRings: [], opp: EMPTY, sel: EMPTY, selLines: EMPTY, measure: EMPTY,
  focus: { mask: EMPTY, ring: EMPTY, pts: EMPTY, assets: EMPTY, img: null, land: true, groups: null } };
const listeners = new Set();
export const onOverlaysReady = fn => listeners.add(fn);

/** Module-scoped so setBasemap can clear confirmation while a new style loads. */
let basemapConfirmed = false;
let rescueIdx = 0;
let fellBack = false;

function pickBasemap(id) {
  return BASEMAPS.find(b => b.id === id)
    || BASEMAPS.find(b => b.id === DEFAULT_BASEMAP_ID)
    || BASEMAPS.find(b => b.id === 'light')
    || BASEMAPS[0];
}

/** True when the active style has at least one rendered base tile / vector layer (not blank offline). */
export function basemapTilesLoaded(map = app.map) {
  if (!map?.isStyleLoaded?.()) return false;
  if (app.basemap === 'blank') return false;
  try {
    const style = map.getStyle?.();
    const sources = style?.sources || {};
    const hasTileSource = Object.values(sources).some(s => s && (s.type === 'vector' || s.type === 'raster'));
    if (!hasTileSource) return false;
    // Prefer loaded() when MapLibre exposes it; otherwise style-loaded + tile source is enough.
    if (typeof map.areTilesLoaded === 'function') return map.areTilesLoaded();
    return true;
  } catch {
    return false;
  }
}

/**
 * Wait until basemap tiles are present, or reject after `ms` (default 5 s).
 * Used by smoke / preview e2e — never treats blank offline as success.
 */
export function waitForBasemapTiles(ms = 5000, map = app.map) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (basemapTilesLoaded(map)) return resolve(true);
      if (Date.now() - start >= ms) {
        return reject(new Error(`Basemap tiles not loaded within ${ms} ms (basemap=${app.basemap})`));
      }
      setTimeout(tick, 100);
    };
    tick();
  });
}

// ---------- map ----------
export function createMap(container) {
  // Restore OpenFreeMap liberty default from working `dev` (20d6382). Never start on OpenTopo / blank /
  // light-raster (that was only a false rescue from overlay "Cannot style …" races).
  const stored = store.get('basemap');
  const preferDefault = !stored || stored === 'terrain' || stored === 'blank' || stored === 'light-raster';
  const bm = pickBasemap(preferDefault ? DEFAULT_BASEMAP_ID : stored);
  app.basemap = bm.id;
  if (preferDefault) store.set('basemap', DEFAULT_BASEMAP_ID);
  const map = new maplibregl.Map({
    container, style: bm.style, bounds: HOME_BOUNDS, fitBoundsOptions: { padding: 30 }, hash: 'v', maxPitch: 75,
    attributionControl: { compact: true }, fadeDuration: 150, dragRotate: true,
  });
  app.map = map;
  installIconHandler(map);
  basemapConfirmed = false;
  rescueIdx = 0;
  fellBack = false;
  // Style document loaded ⇒ stop rescue. Overlay add races must not abandon streets/light.
  map.on('style.load', () => {
    basemapConfirmed = true;
    addOverlays();
  });
  map.on('error', e => {
    const msg = String(e?.error?.message || e?.error || '');
    // Overlay / layer races must never trip basemap rescue (prior `/style/` and
    // generic "Failed to fetch" matches abandoned OpenFreeMap for light-raster).
    if (/non-existing layer|does not exist|Layer .+ does not exist|source .+ does not exist|\bov-|\bli-/i.test(msg)) {
      return;
    }
    // Once the style document has loaded (or tiles are on screen), keep it.
    if (basemapConfirmed || basemapTilesLoaded(map)) {
      basemapConfirmed = true;
      return;
    }
    // Only the *style document* failing while still loading — not arbitrary tile 404s.
    const styleDocFail = /openfreemap\.org\/styles|basemaps\.cartocdn\.com|\/styles\/(?:liberty|positron|dark)/i.test(msg)
      && /Failed to fetch|AJAXError|CORS|NetworkError|404|Unable to (?:parse|download)|load/i.test(msg);
    const styleFail = styleDocFail
      || /Failed to (?:load|fetch) style|Unable to parse.*style|AJAXError.*style/i.test(msg);
    if (!fellBack && !map.isStyleLoaded() && styleFail && app.basemap !== 'blank') {
      const next = LIGHT_BASEMAP_FALLBACKS.find(
        (id, i) => i >= rescueIdx && id !== app.basemap && id !== 'light-raster',
      );
      rescueIdx += 1;
      if (next) {
        console.warn('Base map failed:', msg, '→', next);
        try {
          setBasemap(next, false, { rescue: true });
          toast("Couldn't load that base map. Switched to a light backup.", 3500);
          return;
        } catch { /* try next light fallback */ }
      }
      // Never auto-rescue to light-raster / blank — stay on last streets|light attempt.
      fellBack = true;
      console.warn('Base map failed (staying on light style):', msg);
      toast("Couldn't load that base map. Still on a light map style.", 4000);
    }
  });
  // Soft assert: tiles should appear within 5 s; log only (smoke e2e hard-asserts).
  setTimeout(() => {
    if (basemapTilesLoaded(map)) basemapConfirmed = true;
    else console.warn('Basemap tiles not confirmed within 5 s', app.basemap);
  }, 5000);
  return map;
}

// ---------- data ----------
export function prepareFeatures(id) {
  const c = app.cfg[id];
  for (const f of app.raw[id].features) {
    if (c.render === 'icon') {
      const spec = c.icon(f.properties);
      f.properties._icon = registerIcon(spec);
      f.properties._anchor = spec.shape === 'pin' ? 'bottom' : 'center';
    }
    f.properties._layer = id;
  }
}

export function applyFilters(id) {
  const c = app.cfg[id], fac = app.facets[id] || {}, min = app.range[id] || 0;
  const feats = app.raw[id].features.filter(f => {
    const p = f.properties;
    for (const [field, set] of Object.entries(fac)) if (set && !set.has(String(p[field] ?? '—'))) return false;
    if (c.range && min > 0 && !((p[c.range.field] || 0) >= min)) return false;
    return true;
  });
  app.view[id] = { type: 'FeatureCollection', features: feats };
  app.map.getSource('ov-' + id)?.setData(app.view[id]);
}

// ---------- overlays ----------
let dataReady = false;
export function setDataReady() {
  dataReady = true;
  // style.load may already have fired while isStyleLoaded() is briefly false; retry until overlays exist.
  const attempt = () => { if (app.map.getSource('ov-states')) return; if (app.map.isStyleLoaded()) addOverlays(); else setTimeout(attempt, 100); };
  attempt();
}

function firstLabelLayer() {
  return app.map.getStyle().layers.find(l => l.type === 'symbol' && !l.id.startsWith('ov-'))?.id;
}

function addOverlays() {
  const map = app.map;
  if (!dataReady || map.getSource('ov-states')) return;
  const below = firstLabelLayer();
  const src = (id, data) => map.addSource(id, { type: 'geojson', data });

  // state outlines, dim neighbours
  src('ov-states', { type: 'FeatureCollection', features: app.states });
  map.addLayer({ id: 'ov-states-fill', type: 'fill', source: 'ov-states', filter: ['!=', ['get', 'focus'], 1], layout: { visibility: app.visible._states === false ? 'none' : 'visible' }, paint: { 'fill-color': '#202124', 'fill-opacity': 0.05 } }, below);
  map.addLayer({
    id: 'ov-states-line', type: 'line', source: 'ov-states', layout: { visibility: app.visible._states === false ? 'none' : 'visible' },
    paint: { 'line-color': '#5f6368', 'line-width': ['case', ['==', ['get', 'focus'], 1], 1.6, 0.7], 'line-dasharray': [3, 2], 'line-opacity': 0.8 },
  });

  // opportunity surface
  src('ov-opp', overlay.opp);
  map.addLayer({
    id: 'ov-opp', type: 'fill', source: 'ov-opp', layout: { visibility: app.visible._opp ? 'visible' : 'none' },
    paint: {
      'fill-color': ['interpolate', ['linear'], ['get', 'score'], 20, '#fef7e0', 35, '#fdd663', 50, '#a8dab5', 65, '#34a853', 80, '#0d652d'],
      'fill-opacity': 0.5, 'fill-antialias': false,
    },
  }, below);

  // distance rings the user adds
  src('ov-rings', ringsFC());
  // Board 9: 10/25 km rings — dark-grey 1.5 px dashed with small labels.
  map.addLayer({
    id: 'ov-rings', type: 'line', source: 'ov-rings',
    layout: { visibility: app.visible._rings === false ? 'none' : 'visible' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#5f6368'],
      'line-width': 1.5,
      'line-dasharray': [4, 3],
      'line-opacity': 0.9,
    },
  });
  map.addLayer({
    id: 'ov-rings-label', type: 'symbol', source: 'ov-rings', layout: {
      visibility: app.visible._rings === false ? 'none' : 'visible',
      'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': 10, 'symbol-spacing': 360,
    }, paint: { 'text-color': '#5f6368', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
  });

  // site focus: dim outside the analysis radius, land shading inside it
  src('ov-focus-mask', overlay.focus.mask);
  map.addLayer({ id: 'ov-focus-mask', type: 'fill', source: 'ov-focus-mask', paint: { 'fill-color': '#202124', 'fill-opacity': 0 } }, below);
  addFocusImage(below);
  src('ov-focus-ring', overlay.focus.ring);
  map.addLayer({ id: 'ov-focus-ring', type: 'line', source: 'ov-focus-ring', paint: { 'line-color': '#d93025', 'line-width': 2, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'ov-focus-ring-label', type: 'symbol', source: 'ov-focus-ring', layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 12, 'symbol-spacing': 300 }, paint: { 'text-color': '#d93025', 'text-halo-color': '#fff', 'text-halo-width': 2 } });

  // selection: 75 km area, cluster↔plant links, analysis lines
  src('ov-sel', overlay.sel);
  map.addLayer({ id: 'ov-sel-fill', type: 'fill', source: 'ov-sel', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.06 } });
  map.addLayer({ id: 'ov-sel-line', type: 'line', source: 'ov-sel', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#1a73e8', 'line-width': 1.6, 'line-dasharray': [2, 2] } });
  src('ov-links', app.links || EMPTY);
  map.addLayer({
    id: 'ov-links', type: 'line', source: 'ov-links', filter: ['==', ['get', 'cluster'], '__none__'],
    paint: { 'line-color': '#0b8043', 'line-width': ['interpolate', ['linear'], ['coalesce', ['get', 'tpd'], 5], 1, 1, 25, 3.5], 'line-opacity': 0.7 },
  });
  src('ov-sel-lines', overlay.selLines);
  map.addLayer({ id: 'ov-sel-lines', type: 'line', source: 'ov-sel-lines', paint: { 'line-color': ['coalesce', ['get', 'color'], '#1a73e8'], 'line-width': 2.2, 'line-dasharray': [1.5, 1.5] } });
  map.addLayer({
    id: 'ov-sel-lines-label', type: 'symbol', source: 'ov-sel-lines', layout: {
      'symbol-placement': 'line-center', 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11.5, 'text-allow-overlap': true,
    }, paint: { 'text-color': ['coalesce', ['get', 'color'], '#1a73e8'], 'text-halo-color': '#fff', 'text-halo-width': 2 },
  });
  map.addLayer({ id: 'ov-sel-halo', type: 'circle', source: 'ov-sel', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 18, 'circle-color': '#1a73e8', 'circle-opacity': 0.18, 'circle-stroke-color': '#1a73e8', 'circle-stroke-width': 2 } });

  // data layers
  const ids = [...Z_ORDER.filter(id => app.cfg[id]), ...app.order.filter(id => !Z_ORDER.includes(id))];
  // user layers sit under candidate sites
  const sitesIdx = ids.indexOf('sites');
  if (sitesIdx > -1) { ids.splice(sitesIdx, 1); ids.push('sites'); }
  for (const id of ids) addDataLayer(id);

  // site focus points (gas network, mills, substations, wells) above the data layers
  src('ov-focus-assets',overlay.focus.assets);
  map.addLayer({id:'ov-focus-assets-fill',type:'fill',source:'ov-focus-assets',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':['get','color'],'fill-opacity':0.15}});
  map.addLayer({id:'ov-focus-assets-line',type:'line',source:'ov-focus-assets',paint:{'line-color':['get','color'],'line-width':2}});
  src('ov-focus-pts', overlay.focus.pts);
  map.addLayer({ id: 'ov-focus-halo', type: 'circle', source: 'ov-focus-pts', paint: { 'circle-radius': ['coalesce', ['get', 'size'], 7], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2, 'circle-opacity': 0.95 } });
  map.addLayer({
    id: 'ov-focus-label', type: 'symbol', source: 'ov-focus-pts', layout: {
      'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-offset': [0.9, 0], 'text-allow-overlap': false, 'text-anchor': 'left',
      'text-optional': true, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 9], 'text-max-width': 14,
    }, paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 2 },
  });
  applyFocusFilters();

  // measure on top
  src('ov-measure', overlay.measure);
  map.addLayer({ id: 'ov-measure-fill', type: 'fill', source: 'ov-measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#117d68', 'fill-opacity': 0.18 } });
  map.addLayer({ id: 'ov-measure-outline', type: 'line', source: 'ov-measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#117d68', 'line-width': 2.5 } });
  map.addLayer({ id: 'ov-measure-line', type: 'line', source: 'ov-measure', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#202124', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'ov-measure-pt', type: 'circle', source: 'ov-measure', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#202124', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'ov-measure-label', type: 'symbol', source: 'ov-measure', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11.5, 'text-offset': [0, -1.3], 'text-allow-overlap': true }, paint: { 'text-color': '#202124', 'text-halo-color': '#fff', 'text-halo-width': 2 } });

  if (app.terrain) setTerrain(true, true);
  restoreSelection();
  listeners.forEach(fn => fn());
}

export function addDataLayer(id) {
  const map = app.map, c = app.cfg[id], s = 'ov-' + id;
  if (map.getSource(s)) return;
  const vis = app.visible[id] ? 'visible' : 'none';
  const ids = [];
  const add = (l, before) => { map.addLayer({ ...l, layout: { ...(l.layout || {}), visibility: vis } }, before); ids.push(l.id); };
  map.addSource(s, c.cluster
    // Wider radius + cluster through z11 so ~100 km Explore shows count bubbles, not lone B glyphs.
    ? { type: 'geojson', data: app.view[id], cluster: true, clusterRadius: id === 'plants' ? 64 : 42, clusterMaxZoom: id === 'plants' ? 11 : 10 }
    : { type: 'geojson', data: app.view[id] });
  const labelText = c.labelField ? ['step', ['zoom'], '', c.labelMinzoom ?? 10, ['coalesce', ['get', c.labelField], '']] : '';
  const textPaint = { 'text-color': '#202124', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 };

  if (c.render === 'line') {
    add({ id: s + '-casing', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 12, 8], 'line-opacity': 0.9 } });
    add({ id: s, type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 12, 4.5] } });
    add({ id: s + '-label', type: 'symbol', source: s, minzoom: 7, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'symbol-spacing': 500 }, paint: { 'text-color': '#7a4f00', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
  } else if (c.render === 'fill') {
    add({ id: s, type: 'fill', source: s, paint: { 'fill-color': c.color, 'fill-opacity': 0.25 } });
    add({ id: s + '-outline', type: 'line', source: s, paint: { 'line-color': c.color, 'line-width': 1.5 } });
  } else if (c.render === 'circle') {
    if (c.cluster) {
      add({
        id: s + '-cluster', type: 'circle', source: s, filter: ['has', 'point_count'],
        paint: { 'circle-color': c.color, 'circle-opacity': 0.88, 'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 40, 22], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 },
      });
      add({ id: s + '-count', type: 'symbol', source: s, filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': FONT_BOLD, 'text-size': 12, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    }
    const col = c.circle?.color || c.color, hollow = c.circle?.hollow || false;
    add({
      id: s, type: 'circle', source: s, filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.2, 10, 5.5, 15, 8.5],
        'circle-color': ['case', hollow, '#ffffff', col],
        'circle-stroke-color': ['case', hollow, col, '#ffffff'],
        'circle-stroke-width': ['case', hollow, 2.6, 1.6],
      },
    });
    if (c.labelField) add({ id: s + '-label', type: 'symbol', source: s, filter: ['!', ['has', 'point_count']], layout: { 'text-field': labelText, 'text-font': FONT, 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8, 'text-allow-overlap': false }, paint: textPaint });
  } else {
    const site = id === 'sites';
    if (c.cluster) {
      add({ id: s + '-cluster', type: 'circle', source: s, filter: ['has', 'point_count'], paint: { 'circle-color': c.color, 'circle-opacity': 0.88, 'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 40, 22], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
      add({ id: s + '-count', type: 'symbol', source: s, filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': FONT_BOLD, 'text-size': 12, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
    }
    add({
      id: s, type: 'symbol', source: s,
      ...(c.cluster ? { filter: ['!', ['has', 'point_count']] } : {}),
      // Explore board 8: unclustered plant B glyphs only from z11; clusters cover regional scale.
      ...(id === 'plants' ? { minzoom: 11 } : {}),
      layout: {
        'icon-image': ['get', '_icon'], 'icon-anchor': ['coalesce', ['get', '_anchor'], 'center'],
        'icon-allow-overlap': true, 'icon-ignore-placement': site, 'symbol-sort-key': site ? 0 : 1,
        'text-field': labelText, 'text-font': site ? FONT_BOLD : FONT, 'text-size': site ? 12 : 11,
        'text-anchor': 'top', 'text-offset': [0, site ? 0.25 : 0.9], 'text-optional': true, 'text-max-width': 8,
        'text-allow-overlap': false,
        'text-allow-overlap': site,
      }, paint: { ...textPaint, 'text-halo-width': site ? 2.2 : 1.6, 'text-color': site ? '#a50e0e' : '#202124' },
    }, map.getLayer('ov-measure-line') ? 'ov-measure-line' : undefined);
  }
  layerIds[id] = ids;
}

export function removeDataLayer(id) {
  const map = app.map;
  for (const l of layerIds[id] || []) if (map.getLayer(l)) map.removeLayer(l);
  if (map.getSource('ov-' + id)) map.removeSource('ov-' + id);
  delete layerIds[id];
}

export function setVisible(id, on) {
  app.visible[id] = on;
  const map = app.map;
  const ids = id === '_opp' ? ['ov-opp']
    : id === '_rings' ? ['ov-rings', 'ov-rings-label']
    : id === '_states' ? ['ov-states-fill', 'ov-states-line']
    : id === '_napierLand' ? ['ov-napier-land-fill', 'ov-napier-land-line', 'ov-napier-smooth-img']
    : id === '_napierZone' ? ['ov-napier-zone-line']
    : layerIds[id] || [];
  if (map?.getLayer) {
    for (const l of ids) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none');
  }
  // Napier land is session/per-site only — never persist across reloads.
  const bag = { ...(app.visible || {}) };
  delete bag._napierLand;
  store.set('visible', bag);
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('map-visibility'));
}

export function interactiveLayers() {
  return Object.entries(layerIds).flatMap(([id, ls]) => app.visible[id] ? ls.filter(l => !/-label$|-casing$|-count$|-outline$/.test(l)) : []);
}
export const layerOfMapLayer = lid => Object.keys(layerIds).find(id => layerIds[id].includes(lid));

// ---------- rings & opportunity ----------
function ringsFC() {
  return { type: 'FeatureCollection', features: overlay.userRings };
}
export function addRing(center, r, color = '#d93025', label) {
  overlay.userRings.push(circle(center, r, { label: label || `${r} km`, color }));
  app.map.getSource('ov-rings')?.setData(ringsFC());
  if (app.visible._rings === false) setVisible('_rings', true);
}
export function clearRings() { overlay.userRings = []; app.map.getSource('ov-rings')?.setData(ringsFC()); }

export function setOpportunity(fc) { overlay.opp = fc; app.map.getSource('ov-opp')?.setData(fc); }

// ---------- selection ----------
export function setSelection({ area = null, point = null, lines = [], linksFilter = null } = {}) {
  overlay.sel = { type: 'FeatureCollection', features: [area, point && { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: point } }].filter(Boolean) };
  overlay.selLines = { type: 'FeatureCollection', features: lines };
  overlay.linksFilter = linksFilter;
  restoreSelection();
}
function restoreSelection() {
  const map = app.map; if (!map.getSource('ov-sel')) return;
  map.getSource('ov-sel').setData(overlay.sel);
  map.getSource('ov-sel-lines').setData(overlay.selLines);
  map.setFilter('ov-links', overlay.linksFilter || ['==', ['get', 'cluster'], '__none__']);
}
export const clearSelection = () => setSelection();

export const lineTo = (a, b, color, label) => ({
  type: 'Feature', properties: { color, label: label ?? `${km(a, b).toFixed(1)} km` },
  geometry: { type: 'LineString', coordinates: [a, b] },
});
export const areaAround = (c, r = CLUSTER_RADIUS_KM) => circle(c, r);

export function setMeasure(fc) { overlay.measure = fc; app.map.getSource('ov-measure')?.setData(fc); }

// ---------- base maps & terrain ----------
export function setBasemap(id, remember = true, { rescue = false } = {}) {
  const bm = BASEMAPS.find(b => b.id === id); if (!bm) return;
  // Manual picker resets the rescue chain; rescue steps must not.
  if (!rescue) {
    rescueIdx = 0;
    fellBack = false;
  }
  // Wait for the next style.load before treating the map as confirmed again.
  basemapConfirmed = false;
  app.basemap = id; if (remember) store.set('basemap', id);
  app.map.setStyle(bm.style); // overlays are re-added on 'style.load'
  document.dispatchEvent(new CustomEvent('basemap', { detail: id }));
}

export function setTerrain(on, silent) {
  const map = app.map; app.terrain = on;
  if (on) {
    if (!map.getSource('ov-dem')) map.addSource('ov-dem', DEM);
    if (!map.getSource('ov-dem-hs')) map.addSource('ov-dem-hs', DEM);
    if (!map.getLayer('ov-hillshade')) map.addLayer({ id: 'ov-hillshade', type: 'hillshade', source: 'ov-dem-hs', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#3c4043' } }, firstLabelLayer());
    map.setTerrain({ source: 'ov-dem', exaggeration: 1.6 });
    if (!silent && map.getPitch() < 30) map.easeTo({ pitch: 55, duration: 900 });
  } else {
    map.setTerrain(null);
    if (map.getLayer('ov-hillshade')) map.removeLayer('ov-hillshade');
    if (!silent) map.easeTo({ pitch: 0, duration: 600 });
  }
}

export function flyToFeature(f, zoom = 12) {
  const g = f.geometry;
  if (g.type === 'Point') app.map.flyTo({ center: g.coordinates, zoom: Math.max(app.map.getZoom(), zoom), speed: 1.6 });
  else {
    const cs = g.type === 'LineString' ? g.coordinates : g.coordinates.flat(2);
    const b = cs.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(cs[0], cs[0]));
    app.map.fitBounds(b, { padding: 80 });
  }
}

// ---------- site focus (analysis radius) ----------
function addFocusImage(before) {
  const map = app.map, f = overlay.focus;
  if (!f.img || map.getSource('ov-focus-img')) return;
  map.addSource('ov-focus-img', { type: 'image', url: f.img.url, coordinates: f.img.coordinates });
  map.addLayer({ id: 'ov-focus-img', type: 'raster', source: 'ov-focus-img', layout: { visibility: f.land ? 'visible' : 'none' }, paint: { 'raster-opacity': 0.25, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, before || firstLabelLayer());
}
function applyFocusFilters() {
  const map = app.map, g = overlay.focus.groups;
  const filter = g ? ['in', ['get', 'group'], ['literal', g]] : null;
  for (const id of ['ov-focus-halo', 'ov-focus-label','ov-focus-assets-fill','ov-focus-assets-line']) if (map.getLayer(id)) map.setFilter(id, filter);
  if (map.getLayer('ov-focus-img')) map.setLayoutProperty('ov-focus-img', 'visibility', overlay.focus.land ? 'visible' : 'none');
}
/** mask/ring/pts: GeoJSON FeatureCollections; img: { url, coordinates } or null (keeps the current image). */
export function setFocus({ mask, ring, pts, img, assets } = {}) {
  const map = app.map, f = overlay.focus;
  if (mask) { f.mask = mask; map.getSource('ov-focus-mask')?.setData(mask); }
  if (ring) { f.ring = ring; map.getSource('ov-focus-ring')?.setData(ring); }
  if(assets){f.assets=assets;map.getSource('ov-focus-assets')?.setData(assets);}
  if (pts) { f.pts = pts; map.getSource('ov-focus-pts')?.setData(pts); }
  if (img) {
    const old = f.img; f.img = img;
    const s = map.getSource('ov-focus-img');
    if (s) s.updateImage({ url: img.url, coordinates: img.coordinates });
    else if (map.getSource('ov-focus-ring')) addFocusImage(map.getLayer('ov-focus-ring') ? 'ov-focus-ring' : undefined);
    if (old && old.url !== img.url) setTimeout(() => URL.revokeObjectURL(old.url), 2000);
  }
}
/** land: show the land shading; groups: array of point groups to show (null = all). */
export function setFocusView({ land, groups } = {}) {
  if (land != null) overlay.focus.land = land;
  if (groups !== undefined) overlay.focus.groups = groups;
  applyFocusFilters();
}
export function clearFocus() {
  const map = app.map, f = overlay.focus;
  f.mask = f.ring = f.pts = f.assets = EMPTY;
  for (const id of ['ov-focus-mask', 'ov-focus-ring', 'ov-focus-pts','ov-focus-assets']) map.getSource(id)?.setData(EMPTY);
  if (map.getLayer('ov-focus-img')) map.removeLayer('ov-focus-img');
  if (map.getSource('ov-focus-img')) map.removeSource('ov-focus-img');
  if (f.img) URL.revokeObjectURL(f.img.url);
  f.img = null;
}
