import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import maplibregl from 'maplibre-gl';
import { app, $, esc, toast } from './app.js';
import { LAYERS, STATES_FILE, LINKS_FILE, GA_FILE } from './config/layers.js';
import { createMap, prepareFeatures, applyFilters, setDataReady, setVisible, interactiveLayers, layerOfMapLayer, setTerrain, onOverlaysReady } from './mapcore.js';
import { buildIndex } from './analysis.js';
import { initPanel, showFeature, showPoint, closePanel } from './panel.js';
import { initSearch } from './search.js';
import { initLayersPanel, refreshLayersPanel, toggleLayers, computeOpportunity } from './layers-panel.js';
import { initTools, loadUserSites, loadUserLayers, measure, measureClick, toggleMeasure, showCompare, closeModal } from './tools.js';
import { store } from './lib/store.js';
import { initSettings, restorePublicSnapshot, refreshOnStart } from './settings.js';
import { fmtLL } from './lib/geo.js';

const DATA = import.meta.env.BASE_URL + 'data/';
const get = f => fetch(DATA + f).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); });

// Quick-toggle chips under the search box (layer id or analysis overlay)
const CHIPS = [
  ['ipsv', 'Tap-off IP/SVs'], ['plants', 'CBG plants'], ['cng', 'CNG stations'],
  ['cgs', 'City gate stations'], ['_opp', 'Opportunity'],
];

async function boot() {
  const map = createMap('map');
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'bottom-right');
  map.addControl(new maplibregl.FullscreenControl(), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 120 }), 'bottom-left');

  let loaded;
  try {
    loaded = await Promise.all([get(STATES_FILE), get(LINKS_FILE), get(GA_FILE), get('manifest.json').catch(() => ({})), ...LAYERS.map(l => get(l.file).catch(e=>{console.warn(e.message);return {type:'FeatureCollection',features:[]};}))]);
  } catch (e) {
    $('#loading').innerHTML = `<b>Couldn't load the data.</b><br>${esc(e.message)}`; return;
  }
  const [states, links, ga, manifest, ...layerData] = loaded;
  Object.assign(app, { states: states.features, links, ga, manifest });

  const vis = store.get('visible', {});
  LAYERS.forEach((c, i) => {
    app.cfg[c.id] = c; app.raw[c.id] = layerData[i]; app.order.push(c.id);
    app.visible[c.id] = vis[c.id] ?? c.visible;
    prepareFeatures(c.id); applyFilters(c.id);
  });
  app.visible._rings = vis._rings ?? true; app.visible._states = vis._states ?? true; app.visible._opp = false;

  restorePublicSnapshot();
  loadUserSites();
  loadUserLayers();
  buildIndex(app);
  document.addEventListener('data-changed', () => buildIndex(app));
  initPanel(); initSearch(); initLayersPanel(); initTools(); initSettings(); initChips();
  $('#btn-menu').onclick = () => toggleLayers();
  $('#btn-search').onclick = () => $('#q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  const ready = () => $('#loading').classList.add('done');
  onOverlaysReady(ready);
  setDataReady();
  if (map.getSource('ov-states')) ready();
  setTimeout(ready, 8000); // never leave the splash up if the base map is slow

  // ---- hover ----
  const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'hover-pop', maxWidth: '280px' });
  map.on('mousemove', e => {
    $('#coords').textContent = `${fmtLL([e.lngLat.lng, e.lngLat.lat])} · z${map.getZoom().toFixed(1)}`;
    if (measure.on) return;
    const f = hit(e.point);
    map.getCanvas().style.cursor = f ? 'pointer' : '';
    if (!f) return pop.remove();
    const lid = layerOfMapLayer(f.layer.id), c = app.cfg[lid], p = f.properties;
    pop.setLngLat(f.geometry.type === 'Point' ? f.geometry.coordinates : e.lngLat)
      .setHTML(p.cluster ? `<b>${p.point_count} ${esc(c.label)}</b><small>Click to zoom in</small>` : `<b>${esc(p.name)}</b><small>${esc(c.kind || c.label)}${p.tpd ? ` · ${p.tpd} TPD` : ''}${p.operator && lid !== 'ipsv' ? ` · ${esc(p.operator)}` : ''}</small>`)
      .addTo(map);
  });
  map.on('mouseout', () => pop.remove());

  // ---- click ----
  map.on('click', e => {
    pop.remove();
    if (measure.on) return measureClick([e.lngLat.lng, e.lngLat.lat]);
    const f = hit(e.point);
    if (f) {
      const lid = layerOfMapLayer(f.layer.id);
      if (f.properties.cluster) {
        map.getSource(f.source).getClusterExpansionZoom(f.properties.cluster_id).then(z => map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 }));
        return;
      }
      const orig = app.raw[lid].features.find(x => x.properties.id === f.properties.id) || f;
      return showFeature(lid, orig);
    }
    showPoint([e.lngLat.lng, e.lngLat.lat]);
  });

  // ---- keyboard ----
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.isContentEditable || e.target.closest('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if (k === '/') { e.preventDefault(); $('#q').focus(); }
    else if (k === 'l') toggleLayers();
    else if (k === 'm') toggleMeasure();
    else if (k === 'c') showCompare();
    else if (k === '3') { setTerrain(!app.terrain); refreshLayersPanel(); }
    else if (k === 'escape') { if (measure.on) toggleMeasure(false); else if ($('#modal').classList.contains('open')) closeModal(); else closePanel(); }
    else if (k === 'enter' && measure.on) toggleMeasure(false);
  });

  setTimeout(refreshOnStart,500);
  window.__atlas = app; // handy in the browser console while developing
}

function hit(point) {
  const layers = interactiveLayers().filter(l => app.map.getLayer(l));
  if (!layers.length) return null;
  const fs = app.map.queryRenderedFeatures([[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]], { layers });
  return fs[0] || null;
}

function initChips() {
  const el = $('#chips');
  const render = () => {
    el.innerHTML = CHIPS.map(([id, label]) => `<button class="qchip ${app.visible[id] ? 'on' : ''}" data-id="${id}">${esc(label)}</button>`).join('')
      + `<button class="qchip" data-id="_compare">Compare sites</button>`;
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const id = b.dataset.id;
    if (id === '_compare') return showCompare();
    setVisible(id, !app.visible[id]);
    if (id === '_opp' && app.visible._opp) computeOpportunity();
    render(); refreshLayersPanel();
  });
  document.addEventListener('change', e => { if (e.target.closest('#layers')) render(); });
  document.addEventListener('data-changed', render);
  render();
}

boot().catch(e => { console.error(e); toast('Something went wrong: ' + e.message, 6000); });
