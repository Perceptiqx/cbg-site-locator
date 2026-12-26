/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import './product.css';
import './clean-workspace.css';
import './analysis-workspace.css';
import './ui/model88.css';
import './ui/model884-responsive.css';
import {sharedSitePoint} from './panel-navigation.js';
import { bindSheetDrag, raiseSheetForContent } from './ui/responsive-shell.js';
import {initProduct} from './product.js';
import {initialVisibility} from './product-state.js';
import maplibregl from 'maplibre-gl';
import { app, $, esc, toast } from './app.js';
import { LAYERS, STATES_FILE, LINKS_FILE, GA_FILE } from './config/layers.js';
import { createMap, prepareFeatures, applyFilters, setDataReady, setVisible, interactiveLayers, layerOfMapLayer, setTerrain, setBasemap, onOverlaysReady, waitForBasemapTiles, basemapTilesLoaded } from './mapcore.js';
import { buildIndex } from './analysis.js';
import { initPanel, showFeature, showPoint, closePanel, minimizePanel, restorePanel, pinDragSuppressesMapClick } from './panel.js';
import { initSearch } from './search.js';
import { initLayersPanel, refreshLayersPanel, toggleLayers } from './layers-api.js';
import { loadUserSites } from './saved-sites.js';
import { loadUserLayers } from './user-layers.js';
import { measure } from './measure-state.js';
import { closeModal } from './modal.js';
import { store } from './lib/store.js';
import { restorePublicSnapshot, refreshOnStart } from './public-snapshot.js';
import { bindContextMenu, setContextMeasure } from './context-menu.js';
import { fmtLL, km } from './lib/geo.js';
import { industrySnapshot } from './live/industries.js';
import { loadManifest, loadSnapshot } from './live/snapshots.js';
import { buildIndustryLayer, mergeFeatures, recordFeature } from './industry-layer.js';
import { siteAnalysisActive, hitFocus, hitSiteStation, inspectSiteStation, inspectNeighbor, inspectFromLayerFeature, closeInspect, initInspectCard } from './site-inspect.js';
// hitSiteStation also used for Delivery hover (station # + t/day)
import { confirmLeaveAnalysis, selectedAnalysisPoint } from './leave-analysis.js';
import { buildLabel, dataDatesFromLive } from './build-info.js';
import { initMapModes, syncMapPadding, getMapMode, getSitePin, MAP_MODE, countNonAllowlistedRendered, autoFrameSite, getLastRouteStations } from './map-modes.js';
import { napierHexFeatureCount, queryRenderedNapierHexCount } from './napier-map-api.js';
import { selectMapFeature, clearMapSelection, hoverMapFeature, selectFromPanelRow } from './map-selection.js';
import { parseAtlasState, bindAtlasHistory, pushAtlasState } from './map-url-state.js';
import './map-modes.css';

const DATA = import.meta.env.BASE_URL + 'data/';
const get = f => fetch(DATA + f).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); });

async function boot() {
  const buildEl = $('#app-build');
  const refreshBuildFooter = (dates) => {
    if (buildEl) buildEl.textContent = buildLabel(dates);
  };
  refreshBuildFooter();
  document.addEventListener('atlas-data-as-of', (e) => {
    refreshBuildFooter(e.detail?.dates || null);
  });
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
  const si = LAYERS.findIndex(l => l.id === 'sources');
  if (si > -1) layerData[si] = buildIndustryLayer(layerData[si]);
  Object.assign(app, { states: states.features, links, ga, manifest });

  const vis = initialVisibility(LAYERS,store.get('visible', {}),store.get('productLayoutVersion')===1);
  store.set('productLayoutVersion',1);
  LAYERS.forEach((c, i) => {
    app.cfg[c.id] = c; app.raw[c.id] = layerData[i]; app.order.push(c.id);
    app.visible[c.id] = vis[c.id];
    prepareFeatures(c.id); applyFilters(c.id);
  });
  app.visible._rings = vis._rings ?? true; app.visible._states = vis._states ?? true; app.visible._opp = false;
  // Napier land is session/per-site only — never restore from localStorage.
  app.visible._napierLand = false;
  if (vis._napierLand) {
    const bag = { ...vis };
    delete bag._napierLand;
    store.set('visible', bag);
  }

  restorePublicSnapshot();
  loadUserSites();
  loadUserLayers();
  let toolsMod = null;
  const toolsReady = async () => {
    if (!toolsMod) {
      toolsMod = await import('./tools.js');
      toolsMod.initTools();
    }
    return toolsMod;
  };
  const settingsReady = () => import('./settings.js');
  buildIndex(app);
  document.addEventListener('data-changed', () => buildIndex(app));
  // Industry records fetched for an analysed pin join the reference layer (deduplicated by id or name + 1.5 km).
  document.addEventListener('industry-records', e => {
    const extra = (e.detail?.records || []).map(r => recordFeature(r, e.detail.origin || 'live')).filter(Boolean);
    if (!extra.length || !app.raw.sources) return;
    app.raw.sources = { type: 'FeatureCollection', features: mergeFeatures(app.raw.sources.features, extra) };
    prepareFeatures('sources'); applyFilters('sources'); refreshLayersPanel();
  });
  industrySnapshot().then(d => document.dispatchEvent(new CustomEvent('industry-records', { detail: { records: d.records, origin: 'snapshot' } }))).catch(e => console.warn(e.message));
  initPanel(); initSearch(); initProduct(); initInspectCard();
  $('#btn-layers').onclick = () => {
    const ql = document.getElementById('quick-layers'); if (ql) ql.open = false;
    toggleLayers(true);
  };
  $('#btn-settings').onclick = () => settingsReady().then(m => m.showSettings());
  $('#modal-close').onclick = closeModal;
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  const bindTool = (id, fn) => { const el = $(id); if (el) el.onclick = () => toolsReady().then(fn); };
  bindTool('#btn-measure', m => m.toggleMeasure(undefined, undefined, measure.on ? measure.mode : 'land'));
  bindTool('#btn-compare', m => m.showCompare());
  bindTool('#btn-help', m => m.showHelp());
  bindTool('#btn-import', () => $('#file').click());
  bindTool('#btn-reset', m => m.resetPortalView());
  bindTool('#btn-export', m => m.showExport());
  $('#file').onchange = e => toolsReady().then(m => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    return m.importFiles(files);
  });
  bindContextMenu(map);
  setContextMeasure((on, pt, mode) => toolsReady().then(m => m.toggleMeasure(on, pt, mode)));
  bindSheetDrag(document.getElementById('panel'));
  onOverlaysReady(() => { initMapModes(); syncMapPadding(); });
  $('#btn-menu').onclick = () => toggleLayers();
  // Search button is wired in initSearch (coordinates first, then places).
  const ready = () => $('#loading').classList.add('done');
  onOverlaysReady(ready);
  setDataReady();
  const atlas = parseAtlasState(location.href);
  const sharedPoint = atlas.pin || sharedSitePoint(location.href);
  if (sharedPoint) {
    map.jumpTo({ center: sharedPoint, zoom: atlas.zoom || 12 });
    showPoint(sharedPoint);
    if (atlas.selection) selectFromPanelRow(atlas.selection.lid, atlas.selection.id);
  }
  bindAtlasHistory(state => {
    if (state.pin) showPoint(state.pin);
    else closePanel();
    if (state.selection) selectFromPanelRow(state.selection.lid, state.selection.id);
    else clearMapSelection();
  });
  if (map.getSource('ov-states')) ready();
  setTimeout(ready, 8000); // never leave the splash up if the base map is slow

  // ---- hover ----
  const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'hover-pop', maxWidth: '280px' });
  map.on('mousemove', e => {
    $('#coords').textContent = `${fmtLL([e.lngLat.lng, e.lngLat.lat])} · z${map.getZoom().toFixed(1)}`;
    if (measure.on) return;
    // Board 9 Delivery: numbered cascade station hover shows name + t/day.
    if (siteAnalysisActive()) {
      const station = hitSiteStation(e.point);
      if (station) {
        map.getCanvas().style.cursor = 'pointer';
        const p = station.properties || {};
        const tDay = Number.isFinite(+p.tDay) ? `${(+p.tDay).toFixed(2)} t/day`
          : (Number.isFinite(+p.kgDay) ? `${(+p.kgDay / 1000).toFixed(2)} t/day` : null);
        const bits = [
          p.kind || ( /^\d+$/.test(String(p.label || '')) ? `Station ${p.label}` : null),
          tDay,
          Number.isFinite(+p.d) ? `${(+p.d).toFixed(1)} km` : null,
        ].filter(Boolean);
        pop.setLngLat(station.geometry?.type === 'Point' ? station.geometry.coordinates : e.lngLat)
          .setHTML(`<b>${esc(p.fullName || p.name || p.label || 'Station')}</b><small>${esc(bits.join(' · '))}</small>`)
          .addTo(map);
        return;
      }
    }
    const focus = hitFocus(e.point);
    if (focus) {
      map.getCanvas().style.cursor = 'pointer';
      const p = focus.properties;
      const bits = [p.kind || p.group, Number.isFinite(+p.d) ? `${(+p.d).toFixed(1)} km` : null, p.depth != null ? `${(+p.depth).toFixed(1)} m` : null, p.tpd != null ? `${p.tpd} TPD` : null].filter(Boolean);
      pop.setLngLat(focus.geometry?.type === 'Point' ? focus.geometry.coordinates : e.lngLat)
        .setHTML(`<b>${esc(p.name || 'Nearby feature')}</b><small>${esc(bits.join(' · '))}${siteAnalysisActive() ? ' · click for details' : ''}</small>`)
        .addTo(map);
      return;
    }
    const f = hit(e.point);
    map.getCanvas().style.cursor = f ? 'pointer' : '';
    if (!f) { pop.remove(); hoverMapFeature(null, null); return; }
    const lid = layerOfMapLayer(f.layer.id), c = app.cfg[lid], p = f.properties;
    const tip = siteAnalysisActive() && !p.cluster
      ? `<b>${esc(p.name)}</b><small>${esc(p.category || c.kind || c.label)}${p.tpd ? ` · ${p.tpd} TPD` : ''}${Number.isFinite(+p.d) ? ` · ${(+p.d).toFixed(1)} km` : ''} · click for details (keeps your site)</small>`
      : (p.cluster ? `<b>${p.point_count} ${esc(c.label)}</b><small>Click to zoom in</small>` : `<b>${esc(p.name)}</b><small>${esc(p.category || c.kind || c.label)}${p.tpd ? ` · ${p.tpd} TPD` : ''}${p.operator && lid !== 'ipsv' ? ` · ${esc(p.operator)}` : ''}</small>`);
    pop.setLngLat(f.geometry.type === 'Point' ? f.geometry.coordinates : e.lngLat)
      .setHTML(tip)
      .addTo(map);
    if (!p.cluster) hoverMapFeature(lid, { type: 'Feature', properties: p, geometry: f.geometry });
  });
  map.on('mouseout', () => { pop.remove(); hoverMapFeature(null, null); });

  // ---- click ----
  map.on('click', async e => {
    pop.remove();
    if (pinDragSuppressesMapClick()) return;
    // Snapshot before the land-explorer import. A snapshot refresh can remount
    // analysis while that await is in flight; the click must still leave or inspect.
    const clickPoint = { x: e.point.x, y: e.point.y };
    const clickLngLat = [e.lngLat.lng, e.lngLat.lat];
    const analysisWasActive = siteAnalysisActive();
    // Land screening cells cover the catchment as soon as land data arrives.
    // While analysis is open, a map click asks to leave. Consuming that click
    // for a land cell hides the leave confirm.
    if (!measure.on && !analysisWasActive) {
      const { handleLandClick } = await import('./land-explorer.js');
      if (handleLandClick(e)) return;
    }
    if (measure.on) return toolsReady().then(m => m.measureClick(clickLngLat));
    if (analysisWasActive || siteAnalysisActive()) {
      const station = hitSiteStation(clickPoint);
      if (station) {
        const p = { ...station.properties };
        const sitePt = selectedAnalysisPoint();
        if (sitePt && station.geometry?.type === 'Point' && !Number.isFinite(+p.d)) {
          p.d = +km(sitePt, station.geometry.coordinates).toFixed(2);
        }
        // MapLibre query features expose geometry via getter — object spread drops it.
        return inspectSiteStation({
          type: 'Feature',
          geometry: station.geometry,
          properties: p,
        });
      }
      const focus = hitFocus(clickPoint);
      if (focus) {
        const p = { ...focus.properties };
        const sitePt = selectedAnalysisPoint();
        if (sitePt && focus.geometry?.type === 'Point' && !Number.isFinite(+p.d)) p.d = +km(sitePt, focus.geometry.coordinates).toFixed(2);
        return inspectNeighbor(p, focus.geometry);
      }
      const f = hit(clickPoint);
      if (f) {
        const lid = layerOfMapLayer(f.layer.id);
        if (f.properties.cluster) {
          map.getSource(f.source).getClusterExpansionZoom(f.properties.cluster_id).then(z => map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 }));
          return;
        }
        const orig = app.raw[lid]?.features.find(x => x.properties.id === f.properties.id) || f;
        const props = { ...orig.properties };
        const sitePt = selectedAnalysisPoint();
        if (sitePt && orig.geometry?.type === 'Point') props.d = +km(sitePt, orig.geometry.coordinates).toFixed(2);
        selectMapFeature(lid, { ...orig, properties: props }, { fly: false, scrollPanel: true });
        return inspectFromLayerFeature(lid, { ...orig, properties: props });
      }
      // Empty map click clears feature selection; leaving analysis still confirms.
      clearMapSelection();
      confirmLeaveAnalysis({ nextPt: clickLngLat });
      return;
    }
    closeInspect();
    const f = hit(clickPoint);
    if (f) {
      const lid = layerOfMapLayer(f.layer.id);
      if (f.properties.cluster) {
        map.getSource(f.source).getClusterExpansionZoom(f.properties.cluster_id).then(z => map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 }));
        return;
      }
      const orig = app.raw[lid].features.find(x => x.properties.id === f.properties.id) || f;
      selectMapFeature(lid, orig, { fly: false, scrollPanel: true });
      pushAtlasState({
        pin: getMapMode() === MAP_MODE.site ? (app.selected?.point || null) : null,
        selection: { lid, id: String(orig.properties.id) },
        zoom: map.getZoom(),
      }, { replace: true });
      return showFeature(lid, orig);
    }
    clearMapSelection();
    showPoint(clickLngLat);
  });

  // ---- keyboard ----
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.isContentEditable || e.target.closest('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if (k === '/') { e.preventDefault(); $('#q').focus(); }
    else if (k === 'l') toggleLayers();
    else if (k === 'm') toolsReady().then(m => m.toggleMeasure(undefined, undefined, 'land'));
    else if (k === 'c') toolsReady().then(m => m.showCompare());
    else if (k === '3') { setTerrain(!app.terrain); refreshLayersPanel(); }
    else if (k === 'escape') {
      if (measure.on) toolsReady().then(m => m.toggleMeasure(false));
      else if (cardOpen()) closeInspect();
      else if ($('#modal').classList.contains('open')) closeModal();
      else if (app.selected && !document.getElementById('panel')?.classList.contains('open')) clearMapSelection();
      else { clearMapSelection(); closePanel(); }
    }
    else if (k === 'enter' && measure.on) toolsReady().then(m => m.toggleMeasure(false));
  });

  function cardOpen() { return $('#inspect-card')?.classList.contains('open'); }

  // Keep the 3 MB public refresh off first paint and off the open-site analysis.
  // Start it after basemap tiles. If a site is checking or still provisional,
  // wait until that verdict settles so refresh does not restart the live lookups.
  const refreshWhenReady = async () => {
    await waitForBasemapTiles(8000, map).catch(() => {});
    const openBy = Date.now() + 8000;
    while (Date.now() < openBy) {
      const label = document.querySelector('#panel.open .m88-peek-verdict, #panel.open [data-feature="decision-verdict"] h1');
      const text = label?.textContent || '';
      if (label && /Checking|Provisional/i.test(text)) {
        const scoredBy = Date.now() + 45000;
        while (Date.now() < scoredBy) {
          const now = document.querySelector('#panel.open .m88-peek-verdict, #panel.open [data-feature="decision-verdict"] h1');
          if (!now || !/Checking|Provisional/i.test(now.textContent || '')) break;
          await new Promise(resolve => setTimeout(resolve, 200));
        }
        break;
      }
      if (label && text && !/Checking|Provisional/i.test(text)) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    refreshOnStart();
  };
  refreshWhenReady();
  // Non-blocking snapshot warm-up; missing snapshots cleanly fall back to library defaults.
  Promise.all([loadManifest(), loadSnapshot('policy'), loadSnapshot('ga_station_absorption'), loadSnapshot('livestock')]).then(([m]) => {
    if (m && typeof m === 'object') app.manifest = { ...(app.manifest || {}), ...m };
  }).catch(() => {});
  window.__atlas = app; // handy in the browser console while developing
  window.__cbgAtlas = {
    countNonAllowlistedRendered,
    autoFrameSite,
    getMapMode,
    getSitePin,
    MAP_MODE,
    getLastRouteStations,
    setBasemap,
    waitForBasemapTiles,
    basemapTilesLoaded,
    napierHexFeatureCount,
    queryRenderedNapierHexCount,
    inspectSiteStation,
    minimizePanel,
    restorePanel,
    raiseSheetForContent,
    /** Count numbered cascade station features on ov-site-stations (excludes tap-off / SS). */
    countRouteStationsRendered: () => {
      const map = app.map;
      if (!map?.queryRenderedFeatures || !map.getLayer?.('ov-site-stations')) return -1;
      try {
        return map.queryRenderedFeatures({ layers: ['ov-site-stations'] })
          .filter(f => /^\d+$/.test(String(f.properties?.label || ''))).length;
      } catch {
        return -1;
      }
    },
  };
}

function hit(point) {
  const layers = interactiveLayers().filter(l => app.map.getLayer(l));
  if (!layers.length) return null;
  const fs = app.map.queryRenderedFeatures([[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]], { layers });
  return fs[0] || null;
}

boot().catch(e => { console.error(e); toast('Something went wrong: ' + e.message, 6000); });
