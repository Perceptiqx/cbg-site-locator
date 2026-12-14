/**
 * UI 9.4 — Explore vs Site map modes.
 * Explore (no pin): gas + plants by status, district suitability, clusters, search-this-area, plant list.
 * Site (pin set): Napier hex OFF (0 features), rings, zone, route, substation, 300 m homes; others @ 40%; no clusters.
 */
import { app, esc } from './app.js';
import { setVisible, layerIds, addRing, clearRings, lineTo } from './mapcore.js';
import { setNapierLandVisible, setNapierZoneVisible, napierHexFeatureCount, parkNapierHex, restoreNapierHex } from './napier-map.js';
import { circle, km } from './lib/geo.js';
import { PLANT_STATUS_COLORS } from './config/layers.js';
import { applyTabPreset, getActiveMapTab } from './map-tab-presets.js';
import { FONT, FONT_BOLD } from './config/basemaps.js';

export const MAP_MODE = { explore: 'explore', site: 'site' };

const SITE_DIM = 0.4;
const HOMES_M = 0.3; // 300 m
const EMPTY = { type: 'FeatureCollection', features: [] };

let mode = MAP_MODE.explore;
let sitePt = null;
let exploreRail = null;
let searchBtn = null;
let legendEl = null;
let suitabilityLoaded = false;
let savedPaint = null;

export function getMapMode() {
  return mode;
}

export function getSitePin() {
  return sitePt;
}

function ensureChrome() {
  if (typeof document === 'undefined') return;
  if (!exploreRail) {
    exploreRail = document.getElementById('explore-rail');
    if (!exploreRail) {
      exploreRail = document.createElement('aside');
      exploreRail.id = 'explore-rail';
      exploreRail.setAttribute('aria-label', 'Plants in view');
      exploreRail.hidden = true;
      document.body.appendChild(exploreRail);
    }
  }
  if (!searchBtn) {
    searchBtn = document.getElementById('btn-search-area');
    if (!searchBtn) {
      searchBtn = document.createElement('button');
      searchBtn.id = 'btn-search-area';
      searchBtn.type = 'button';
      searchBtn.className = 'map-chip-btn';
      searchBtn.textContent = 'Search this area';
      searchBtn.hidden = true;
      document.body.appendChild(searchBtn);
      searchBtn.addEventListener('click', () => refreshExploreList());
    }
  }
  if (!legendEl) {
    legendEl = document.getElementById('map-mode-legend');
    if (!legendEl) {
      legendEl = document.createElement('div');
      legendEl.id = 'map-mode-legend';
      legendEl.className = 'map-mode-legend';
      document.body.appendChild(legendEl);
    }
  }
}

function ensureSiteOverlays() {
  const map = app.map;
  if (!map?.getSource || map.getSource('ov-homes')) return;
  map.addSource('ov-homes', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'ov-homes', type: 'line', source: 'ov-homes',
    paint: { 'line-color': '#c5221f', 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.85 },
  });
  map.addLayer({
    id: 'ov-homes-label', type: 'symbol', source: 'ov-homes',
    layout: {
      'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': FONT,
      'text-size': 11, 'symbol-spacing': 280,
    },
    paint: { 'text-color': '#c5221f', 'text-halo-color': '#fff', 'text-halo-width': 1.4 },
  });
  map.addSource('ov-site-route', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'ov-site-route', type: 'line', source: 'ov-site-route',
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#0b8043'],
      'line-width': ['case', ['==', ['get', 'faint'], 1], 1.2, 2.6],
      'line-dasharray': ['case', ['==', ['get', 'faint'], 1], ['literal', [2, 2]], ['literal', [1, 0]]],
      'line-opacity': ['case', ['==', ['get', 'faint'], 1], 0.35, 0.95],
    },
  });
  map.addSource('ov-site-stations', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'ov-site-stations', type: 'circle', source: 'ov-site-stations',
    paint: {
      'circle-radius': ['case', ['==', ['get', 'selected'], 1], 14, 8],
      'circle-color': ['coalesce', ['get', 'color'], '#1a73e8'],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
    },
  });
  map.addLayer({
    id: 'ov-site-stations-label', type: 'symbol', source: 'ov-site-stations',
    layout: {
      'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 12,
      'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true,
      'text-allow-overlap': false,
    },
    paint: { 'text-color': '#202124', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
  map.addSource('ov-suitability', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'ov-suitability', type: 'fill', source: 'ov-suitability',
    layout: { visibility: 'none' },
    paint: {
      'fill-color': [
        'interpolate', ['linear'], ['get', 'score'],
        20, '#fef7e0', 40, '#fdd663', 60, '#a8dab5', 80, '#34a853',
      ],
      'fill-opacity': 0.28,
    },
  }, map.getLayer('ov-states-fill') ? 'ov-states-fill' : undefined);
}

function setClusterVisible(on) {
  const map = app.map;
  if (!map?.getLayer) return;
  for (const id of Object.keys(layerIds || {})) {
    const cluster = `${'ov-' + id}-cluster`;
    const count = `${'ov-' + id}-count`;
    if (map.getLayer(cluster)) map.setLayoutProperty(cluster, 'visibility', on && app.visible[id] ? 'visible' : 'none');
    if (map.getLayer(count)) map.setLayoutProperty(count, 'visibility', on && app.visible[id] ? 'visible' : 'none');
  }
}

function dimSiteLayers(on) {
  const map = app.map;
  if (!map?.getLayer) return;
  if (on) {
    savedPaint = savedPaint || {};
    for (const [id, lids] of Object.entries(layerIds || {})) {
      for (const lid of lids) {
        if (!map.getLayer(lid)) continue;
        const layer = map.getLayer(lid);
        const key = layer.type === 'symbol' ? null
          : layer.type === 'line' ? 'line-opacity'
            : layer.type === 'circle' ? 'circle-opacity'
              : layer.type === 'fill' ? 'fill-opacity' : null;
        if (!key) continue;
        if (savedPaint[lid] == null) {
          try { savedPaint[lid] = { key, value: map.getPaintProperty(lid, key) }; } catch { savedPaint[lid] = { key, value: 1 }; }
        }
        // Keep pin/sites + route helpers full strength.
        const keep = id === 'sites' || id === 'ipsv' || id === 'pipelines';
        map.setPaintProperty(lid, key, keep ? (savedPaint[lid].value ?? 1) : SITE_DIM);
      }
    }
  } else if (savedPaint) {
    for (const [lid, { key, value }] of Object.entries(savedPaint)) {
      if (map.getLayer(lid)) {
        try { map.setPaintProperty(lid, key, value); } catch { /* style swapped */ }
      }
    }
    savedPaint = null;
  }
}

function setHomesRing(pt) {
  const map = app.map;
  if (!map?.getSource('ov-homes')) return;
  if (!pt) {
    map.getSource('ov-homes').setData(EMPTY);
    return;
  }
  map.getSource('ov-homes').setData({
    type: 'FeatureCollection',
    features: [circle(pt, HOMES_M, { label: '300 m homes' })],
  });
}

function setPinRings(pt) {
  clearRings();
  if (!pt) return;
  addRing(pt, 10, '#5f6368');
  addRing(pt, 25, '#202124');
}

/** Draw chosen route + faint alternatives; number cascade stations. */
export function setSiteRouteOverlay({ tapoff, stations = [], alternatives = [], substation } = {}) {
  ensureSiteOverlays();
  const map = app.map;
  if (!map || !sitePt) return;
  const lines = [];
  const pts = [];
  if (tapoff?.coordinates) {
    lines.push(lineTo(sitePt, tapoff.coordinates, '#0b8043', tapoff.label || 'Tap-off'));
    pts.push({
      type: 'Feature',
      properties: { label: tapoff.label || 'Tap-off', color: '#0b8043', selected: 1 },
      geometry: { type: 'Point', coordinates: tapoff.coordinates },
    });
  }
  stations.forEach((s, i) => {
    if (!s?.coordinates) return;
    lines.push(lineTo(sitePt, s.coordinates, s.color || '#1a73e8', s.label || `${i + 1}`));
    pts.push({
      type: 'Feature',
      properties: {
        label: s.label || String(i + 1),
        color: s.color || '#1a73e8',
        selected: s.selected ? 1 : 0,
        id: s.id,
      },
      geometry: { type: 'Point', coordinates: s.coordinates },
    });
  });
  for (const alt of alternatives) {
    if (!alt?.coordinates) continue;
    lines.push({
      type: 'Feature',
      properties: { color: '#9aa0a6', faint: 1, label: alt.label || '' },
      geometry: { type: 'LineString', coordinates: [sitePt, alt.coordinates] },
    });
  }
  if (substation?.coordinates) {
    lines.push(lineTo(sitePt, substation.coordinates, '#f9ab00', substation.label || 'Substation'));
    pts.push({
      type: 'Feature',
      properties: { label: substation.label || 'SS', color: '#f9ab00' },
      geometry: { type: 'Point', coordinates: substation.coordinates },
    });
  }
  map.getSource('ov-site-route')?.setData({ type: 'FeatureCollection', features: lines });
  map.getSource('ov-site-stations')?.setData({ type: 'FeatureCollection', features: pts });
}

function clearSiteOverlays() {
  const map = app.map;
  if (!map) return;
  for (const id of ['ov-homes', 'ov-site-route', 'ov-site-stations']) {
    map.getSource(id)?.setData(EMPTY);
  }
}

async function ensureSuitability() {
  if (suitabilityLoaded || !app.map) return;
  ensureSiteOverlays();
  const plants = app.raw?.plants?.features || [];
  const byDistrict = {};
  for (const f of plants) {
    const d = f.properties?.district || 'Unknown';
    const st = (f.properties?.status || '').toLowerCase();
    const tpd = +f.properties?.tpd || 0;
    const w = st.includes('operational') ? 1 : st.includes('under') ? 0.7 : st.includes('planned') || st.includes('registered') ? 0.35 : 0.2;
    (byDistrict[d] ||= []).push(w * Math.min(20, tpd || 5));
  }
  const scores = {};
  for (const [d, arr] of Object.entries(byDistrict)) {
    const mid = [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)] || 0;
    scores[d] = Math.max(15, Math.min(95, mid * 8));
  }
  // Soft point heat at plant locations coloured by district median (no invented district polygons).
  const features = plants.map(f => ({
    type: 'Feature',
    properties: {
      score: scores[f.properties?.district || 'Unknown'] || 30,
      district: f.properties?.district || '',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [circle(f.geometry.coordinates, 8).geometry.coordinates[0]],
    },
  }));
  app.map.getSource('ov-suitability')?.setData({ type: 'FeatureCollection', features });
  suitabilityLoaded = true;
}

function statusBucket(status) {
  const s = String(status || '').toLowerCase();
  if (s.includes('operational') || s.includes('commissioned')) return 'operational';
  if (s.includes('under')) return 'under construction';
  if (s.includes('not started') || s.includes('yet to')) return 'not started';
  return 'registered';
}

const STATUS_FILTER = new Set(['operational', 'under construction', 'registered', 'not started']);

export function refreshExploreList() {
  ensureChrome();
  if (mode !== MAP_MODE.explore || !exploreRail || !app.map) return;
  const b = app.map.getBounds();
  const center = app.map.getCenter();
  const c = [center.lng, center.lat];
  const plants = (app.raw?.plants?.features || []).filter(f => {
    const [lon, lat] = f.geometry.coordinates;
    if (!b.contains([lon, lat])) return false;
    return STATUS_FILTER.has(statusBucket(f.properties?.status));
  }).map(f => ({
    f,
    d: km(c, f.geometry.coordinates),
    bucket: statusBucket(f.properties?.status),
  })).sort((a, b) => a.d - b.d);
  exploreRail.hidden = false;
  exploreRail.innerHTML = `
    <header><b>Plants in view</b><small>${plants.length}</small></header>
    <div class="explore-filters" role="group" aria-label="Plant status">
      ${[...STATUS_FILTER].map(s => `<button type="button" class="map-chip-btn on" data-plant-status="${esc(s)}">${esc(s)}</button>`).join('')}
    </div>
    <div class="explore-list">${plants.slice(0, 80).map(({ f, d, bucket }) => `
      <button type="button" class="li explore-plant" data-sel-key="plants:${esc(String(f.properties.id))}" data-lid="plants" data-id="${esc(String(f.properties.id))}">
        <span class="dot" style="background:${PLANT_STATUS_COLORS[bucket === 'registered' || bucket === 'not started' ? 'planned' : bucket] || '#5f6368'}"></span>
        <span class="li-t"><b>${esc(f.properties.name || 'CBG plant')}</b><small>${esc(bucket)} · ${f.properties.tpd ?? '?'} TPD</small></span>
        <span class="li-d">${d < 10 ? d.toFixed(1) : Math.round(d)} km</span>
      </button>`).join('') || '<p class="muted">No registered plants in this view.</p>'}
    </div>`;
}

function renderLegend(preset) {
  ensureChrome();
  if (!legendEl) return;
  const layers = [];
  if (mode === MAP_MODE.explore) {
    layers.push(['Gas trunk', '#f9ab00'], ['Operational', '#188038'], ['Under construction', '#f29900'], ['Registered', '#1a73e8']);
  } else {
    const o = preset?.overlays || {};
    if (o.route !== false) layers.push(['Chosen route', '#0b8043']);
    if (o.rings !== false) layers.push(['10 / 25 km', '#5f6368']);
    if (o.homes) layers.push(['300 m homes', '#c5221f']);
    if (o.napierZone) layers.push(['Procurement zone', '#0b8043']);
    if (o.substations) layers.push(['Substation', '#f9ab00']);
  }
  legendEl.innerHTML = `
    <div class="map-mode-legend__rows">${layers.map(([l, c]) => `<span><i style="--swatch:${c}"></i>${esc(l)}</span>`).join('')}</div>
    <button type="button" class="map-chip-btn" id="btn-map-customise">+ Customise</button>`;
  legendEl.hidden = false;
}

export function enterExploreMode() {
  mode = MAP_MODE.explore;
  sitePt = null;
  if (typeof document !== 'undefined') {
    document.body?.classList.remove('map-mode-site');
    document.body?.classList.add('map-mode-explore');
  }
  ensureChrome();
  ensureSiteOverlays();
  clearSiteOverlays();
  dimSiteLayers(false);
  setClusterVisible(true);
  restoreNapierHex();
  if (app.cfg?.pipelines) setVisible('pipelines', true);
  if (app.cfg?.plants) setVisible('plants', true);
  if (app.cfg?.ipsv) setVisible('ipsv', true);
  ensureSuitability().then(() => {
    app.map?.setLayoutProperty?.('ov-suitability', 'visibility', 'visible');
  }).catch(() => {});
  if (searchBtn) searchBtn.hidden = false;
  refreshExploreList();
  renderLegend();
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-mode', { detail: { mode } }));
  }
}

export function enterSiteMode(pt, { analysis } = {}) {
  const entering = mode !== MAP_MODE.site;
  mode = MAP_MODE.site;
  sitePt = pt;
  if (typeof document !== 'undefined') {
    document.body?.classList.add('map-mode-site');
    document.body?.classList.remove('map-mode-explore');
  }
  ensureChrome();
  ensureSiteOverlays();
  if (exploreRail) exploreRail.hidden = true;
  if (searchBtn) searchBtn.hidden = true;
  // Napier hex OFF and not rendered (0 features) on first entry; Napier tab toggle can restore.
  if (entering) {
    parkNapierHex();
    setNapierLandVisible(false);
    setNapierZoneVisible(true);
    setClusterVisible(false);
    dimSiteLayers(true);
  }
  try { setPinRings(pt); } catch { /* map stub */ }
  setHomesRing(pt);
  try { app.map?.setLayoutProperty?.('ov-suitability', 'visibility', 'none'); } catch { /* map stub */ }

  const tap = analysis?.tapoff?.f;
  const stations = (analysis?.cascadeOutlets || []).slice(0, 12).map((o, i) => ({
    id: o.id || o.name || `s${i}`,
    coordinates: o.lon != null ? [o.lon, o.lat] : (o.f?.geometry?.coordinates || null),
    label: String(i + 1),
    color: '#1a73e8',
  })).filter(s => s.coordinates);
  const sub = analysis?.power?.lead || analysis?.osm?.substations?.[0];
  setSiteRouteOverlay({
    tapoff: tap ? { coordinates: tap.geometry.coordinates, label: tap.properties?.name || 'Tap-off' } : null,
    stations,
    alternatives: (analysis?.cng ? [analysis.cng] : []).filter(x => x?.f).map(x => ({
      coordinates: x.f.geometry.coordinates, label: x.f.properties?.name,
    })),
    substation: sub?.c || sub?.at ? { coordinates: sub.c || sub.at, label: sub.name || 'Substation' }
      : (sub?.d != null && analysis?.pt ? null : null),
  });

  if (entering) {
    try {
      const preset = applyTabPreset(getActiveMapTab());
      parkNapierHex();
      setNapierLandVisible(false);
      renderLegend(preset);
    } catch { parkNapierHex(); }
  }
  syncMapPadding();
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-mode', { detail: { mode, pt } }));
  }
}

export function exitSiteMode() {
  clearRings();
  clearSiteOverlays();
  dimSiteLayers(false);
  enterExploreMode();
}

/** Keep the pin visually centred in the map area not covered by the left panel. */
export function syncMapPadding() {
  const map = app.map;
  if (!map?.setPadding || typeof document === 'undefined') return;
  const panel = document.getElementById('panel');
  const open = panel?.classList.contains('open') && !panel.classList.contains('minimized');
  const sheet = document.body.classList.contains('m88-sheet-mode');
  const w = open && !sheet ? Math.round(panel.getBoundingClientRect().width || 420) : 0;
  const bottom = open && sheet ? Math.round((panel.getBoundingClientRect().height || 0) * 0.5) : 0;
  map.setPadding({ top: 60, bottom: Math.max(30, bottom), left: w ? w + 16 : 30, right: 30 });
}

export function initMapModes() {
  ensureChrome();
  ensureSiteOverlays();
  const pinAlready = app.selected?.point
    || (app.selected?.f?.geometry?.type === 'Point' ? app.selected.f.geometry.coordinates : null);
  const panelOpen = typeof document !== 'undefined' && document.getElementById('panel')?.classList.contains('open');
  if (pinAlready || panelOpen) enterSiteMode(pinAlready || sitePt || [0, 0], { analysis: app._lastAnalysis || null });
  else enterExploreMode();
  document.addEventListener('analysis-opened', () => {
    const pt = app.selected?.point
      || (app.selected?.f?.geometry?.type === 'Point' ? app.selected.f.geometry.coordinates : null);
    if (pt) enterSiteMode(pt, { analysis: app._lastAnalysis || null });
    syncMapPadding();
  });
  document.addEventListener('analysis-closed', () => {
    exitSiteMode();
    syncMapPadding();
  });
  document.addEventListener('analysis-minimized', syncMapPadding);
  document.addEventListener('analysis-restored', syncMapPadding);
  document.addEventListener('map-tab-preset', e => {
    if (mode === MAP_MODE.site) {
      renderLegend(e.detail?.preset);
      // Site mode keeps hex parked unless Customise / Napier land toggle restores it.
      if (!e.detail?.customise && e.detail?.tab !== 'supply') parkNapierHex();
    }
  });
  app.map?.on?.('moveend', () => {
    if (mode === MAP_MODE.explore) refreshExploreList();
  });
  exploreRail?.addEventListener('click', e => {
    const b = e.target.closest('[data-lid][data-id]');
    if (!b) return;
    document.dispatchEvent(new CustomEvent('map-select-row', { detail: { lid: b.dataset.lid, id: b.dataset.id } }));
  });
  legendEl?.addEventListener('click', e => {
    if (e.target.closest('#btn-map-customise')) {
      document.dispatchEvent(new CustomEvent('map-customise'));
    }
  });
  window.addEventListener('resize', syncMapPadding);
}

/** Test helper: site mode must report 0 Napier hex features. */
export function siteModeNapierHexCount() {
  return mode === MAP_MODE.site ? napierHexFeatureCount() : napierHexFeatureCount();
}
