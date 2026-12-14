/**
 * UI 9.4 — Explore vs Site map modes.
 * One layer registry allow-list: anything not listed is HIDDEN (not faded).
 * Explore: gas + plants + district suitability; CNG/fuel hidden below z10; clusters for plants only.
 * Site/Route: pin, rings, zone, trunk+MLV, chosen cascade 1..n, 33 kV link, 300 m homes,
 * competitors ≤25 km as faded dots (hover labels).
 */
import { app, esc } from './app.js';
import { setVisible, layerIds, addRing, clearRings, lineTo } from './mapcore.js';
import { setNapierLandVisible, setNapierZoneVisible, napierHexFeatureCount, parkNapierHex, restoreNapierHex } from './napier-map.js';
import { circle, km } from './lib/geo.js';
import { PLANT_STATUS_COLORS } from './config/layers.js';
import { applyTabPreset, applyPermanentAllowList, getActiveMapTab, presetForTab } from './map-tab-presets.js';
import { allowListFor, SITE_ROUTE_FORBIDDEN, mapLayerIdsForRegistry, VISIBLE_KEYS, EXPLORE_FUEL_ALLOW } from './map-layer-registry.js';
import { FONT, FONT_BOLD } from './config/basemaps.js';

export const MAP_MODE = { explore: 'explore', site: 'site' };

const HOMES_M = 0.3; // 300 m
const FRAME_KM = 25;
const EMPTY = { type: 'FeatureCollection', features: [] };

const SYNTHETIC_LAYERS = [
  'ov-homes', 'ov-homes-label',
  'ov-site-route',
  'ov-site-stations', 'ov-site-stations-label',
  'ov-competitors', 'ov-competitors-label',
  'ov-suitability',
];

let mode = MAP_MODE.explore;
let sitePt = null;
let exploreRail = null;
let searchBtn = null;
let legendEl = null;
let suitabilityLoaded = false;
let lastRouteStations = [];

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
      'text-size': 11, 'symbol-spacing': 280, 'text-max-width': 8, 'text-optional': true,
      'text-allow-overlap': false,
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
      'text-allow-overlap': false, 'text-max-width': 6,
    },
    paint: { 'text-color': '#202124', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
  });
  // Competitor CBG plants ≤25 km — small faded dots; labels on hover only (empty text-field).
  map.addSource('ov-competitors', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'ov-competitors', type: 'circle', source: 'ov-competitors',
    paint: {
      'circle-radius': 4,
      'circle-color': '#5f6368',
      'circle-opacity': 0.35,
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 1,
      'circle-stroke-opacity': 0.5,
    },
  });
  map.addLayer({
    id: 'ov-competitors-label', type: 'symbol', source: 'ov-competitors',
    layout: {
      'text-field': '', // hover tooltip via map-selection / mouse; no always-on labels
      'text-font': FONT, 'text-size': 11, 'text-optional': true, 'text-max-width': 8,
      'text-allow-overlap': false,
    },
    paint: { 'text-color': '#5f6368', 'text-halo-color': '#fff', 'text-halo-width': 1.2 },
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

/** Clusters only for CBG plants (never CNG / industries / etc.). */
function setClusterVisible(on) {
  const map = app.map;
  if (!map?.getLayer) return;
  for (const id of Object.keys(layerIds || {})) {
    const cluster = `ov-${id}-cluster`;
    const count = `ov-${id}-count`;
    const show = on && id === 'plants' && app.visible[id];
    if (map.getLayer(cluster)) map.setLayoutProperty(cluster, 'visibility', show ? 'visible' : 'none');
    if (map.getLayer(count)) map.setLayoutProperty(count, 'visibility', show ? 'visible' : 'none');
  }
}

function setSyntheticVisibility(allow) {
  const map = app.map;
  if (!map?.getLayer) return;
  const want = {
    'ov-homes': allow.has('ov-homes'),
    'ov-homes-label': allow.has('ov-homes'),
    'ov-site-route': allow.has('ov-site-route'),
    'ov-site-stations': allow.has('ov-site-stations'),
    'ov-site-stations-label': allow.has('ov-site-stations'),
    'ov-competitors': allow.has('ov-competitors'),
    'ov-competitors-label': allow.has('ov-competitors'),
    'ov-suitability': allow.has('ov-suitability'),
  };
  for (const [lid, on] of Object.entries(want)) {
    if (map.getLayer(lid)) {
      try { map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none'); } catch { /* style swap */ }
    }
  }
}

/** Apply full registry allow-list for mode + tab. Hidden = not faded. */
export function applyRegistryVisibility(modeArg = mode, tabArg = getActiveMapTab()) {
  const allow = applyPermanentAllowList(modeArg, tabArg);
  setSyntheticVisibility(allow);
  if (modeArg === MAP_MODE.explore) {
    setClusterVisible(true);
    applyExploreZoomGates();
  } else {
    setClusterVisible(false);
  }
  return allow;
}

/** CNG / fuel / CGD icons hidden below zoom 10 in Explore. */
function applyExploreZoomGates() {
  const map = app.map;
  if (!map?.getZoom || mode !== MAP_MODE.explore) return;
  const showFuel = map.getZoom() >= 10;
  for (const id of EXPLORE_FUEL_ALLOW) {
    const lids = layerIds[id] || [];
    const on = showFuel && (app.visible[id] !== false);
    for (const lid of lids) {
      if (!map.getLayer(lid)) continue;
      try { map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
    }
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

function setCompetitors(pt) {
  const map = app.map;
  if (!map?.getSource('ov-competitors')) return;
  if (!pt) {
    map.getSource('ov-competitors').setData(EMPTY);
    return;
  }
  const feats = (app.raw?.plants?.features || [])
    .filter(f => {
      const c = f.geometry?.coordinates;
      return c && km(pt, c) <= FRAME_KM;
    })
    .map(f => ({
      type: 'Feature',
      properties: {
        id: f.properties?.id || f.properties?.code,
        name: f.properties?.name || 'CBG plant',
        tpd: f.properties?.tpd,
        status: f.properties?.status,
        fullName: f.properties?.name || 'CBG plant',
      },
      geometry: f.geometry,
    }));
  map.getSource('ov-competitors').setData({ type: 'FeatureCollection', features: feats });
}

/**
 * Draw chosen route + faint alternatives; number cascade stations 1..n.
 * For trunk routes, stations stay empty (tap-off + trunk only).
 */
export function setSiteRouteOverlay({ tapoff, stations = [], alternatives = [], substation, routeMode } = {}) {
  ensureSiteOverlays();
  const map = app.map;
  if (!map || !sitePt) return;
  const showStations = routeMode !== 'trunk';
  const lines = [];
  const pts = [];
  if (tapoff?.coordinates) {
    lines.push(lineTo(sitePt, tapoff.coordinates, '#0b8043', tapoff.label || 'Tap-off'));
    pts.push({
      type: 'Feature',
      properties: { label: tapoff.label || 'Tap-off', color: '#0b8043', selected: 1, fullName: tapoff.label || 'Tap-off' },
      geometry: { type: 'Point', coordinates: tapoff.coordinates },
    });
  }
  if (showStations) {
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
          fullName: s.fullName || s.name || s.label || String(i + 1),
        },
        geometry: { type: 'Point', coordinates: s.coordinates },
      });
    });
  }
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
      properties: {
        label: substation.label || 'SS',
        color: '#f9ab00',
        fullName: substation.fullName || substation.label || '33 kV substation',
      },
      geometry: { type: 'Point', coordinates: substation.coordinates },
    });
  }
  lastRouteStations = showStations ? stations.filter(s => s?.coordinates) : [];
  map.getSource('ov-site-route')?.setData({ type: 'FeatureCollection', features: lines });
  map.getSource('ov-site-stations')?.setData({ type: 'FeatureCollection', features: pts });
}

function clearSiteOverlays() {
  const map = app.map;
  if (!map) return;
  for (const id of ['ov-homes', 'ov-site-route', 'ov-site-stations', 'ov-competitors']) {
    map.getSource(id)?.setData(EMPTY);
  }
  lastRouteStations = [];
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
  // Plants list only after 'Just explore' (welcome dismissed).
  if (typeof document !== 'undefined' && !document.body.classList.contains('exploring')) {
    exploreRail.hidden = true;
    return;
  }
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
      <button type="button" class="li explore-plant" data-sel-key="plants:${esc(String(f.properties.id))}" data-lid="plants" data-id="${esc(String(f.properties.id))}" title="${esc(f.properties.name || 'CBG plant')}">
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
    layers.push(['Gas trunk', '#f9ab00'], ['Operational', '#188038'], ['Under construction', '#f29900'], ['Registered', '#1a73e8'], ['Suitability', '#34a853']);
  } else {
    const o = preset?.overlays || {};
    if (o.route !== false) layers.push(['Chosen route', '#0b8043']);
    if (o.rings !== false) layers.push(['10 / 25 km', '#5f6368']);
    if (o.homes) layers.push(['300 m homes', '#c5221f']);
    if (o.napierZone) layers.push(['Procurement zone', '#0b8043']);
    if (o.substations) layers.push(['Substation', '#f9ab00']);
    layers.push(['Competitors ≤25 km', '#5f6368']);
  }
  legendEl.innerHTML = `
    <div class="map-mode-legend__rows">${layers.map(([l, c]) => `<span><i style="--swatch:${c}"></i>${esc(l)}</span>`).join('')}</div>
    <button type="button" class="map-chip-btn" id="btn-map-customise">+ Customise</button>`;
  legendEl.hidden = false;
}

/** Panel width used for map padding / fitBounds (capped at 40% viewport). */
export function getPanelPadWidth() {
  if (typeof document === 'undefined') return 0;
  const panel = document.getElementById('panel');
  const open = panel?.classList.contains('open') && !panel.classList.contains('minimized');
  const sheet = document.body.classList.contains('m88-sheet-mode');
  if (!open || sheet) return 0;
  const raw = Math.round(panel.getBoundingClientRect().width || 420);
  const cap = Math.floor((window.innerWidth || 1440) * 0.4);
  return Math.min(raw, cap);
}

/** Keep the pin visually centred in the map area not covered by the left panel. */
export function syncMapPadding() {
  const map = app.map;
  if (!map?.setPadding || typeof document === 'undefined') return;
  const panel = document.getElementById('panel');
  const open = panel?.classList.contains('open') && !panel.classList.contains('minimized');
  const sheet = document.body.classList.contains('m88-sheet-mode');
  const w = getPanelPadWidth();
  const bottom = open && sheet ? Math.round((panel.getBoundingClientRect().height || 0) * 0.5) : 0;
  map.setPadding({ top: 60, bottom: Math.max(30, bottom), left: w ? w + 24 : 30, right: 30 });
}

/**
 * Auto-frame: fitBounds to the 25 km ring (or route stations if wider),
 * padding = panel width + 24 so the pin sits centred in the visible map.
 */
export function autoFrameSite(extraCoords = []) {
  const map = app.map;
  if (!map?.fitBounds || !sitePt) return;
  syncMapPadding();
  const ring = circle(sitePt, FRAME_KM);
  const lons = [];
  const lats = [];
  for (const c of ring.geometry.coordinates[0]) {
    lons.push(c[0]); lats.push(c[1]);
  }
  for (const s of lastRouteStations) {
    if (s?.coordinates) { lons.push(s.coordinates[0]); lats.push(s.coordinates[1]); }
  }
  for (const c of extraCoords) {
    if (c && Number.isFinite(c[0])) { lons.push(c[0]); lats.push(c[1]); }
  }
  // Prefer the pin-centred 25 km ring; only expand if route stations sit outside.
  const pad = getPanelPadWidth() + 24;
  try {
    map.fitBounds(
      [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
      { padding: { top: 72, bottom: 48, left: Math.max(48, pad), right: 32 }, maxZoom: 11.5, duration: 600 },
    );
  } catch { /* map stub / empty */ }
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
  restoreNapierHex();
  applyRegistryVisibility(MAP_MODE.explore, getActiveMapTab());
  ensureSuitability().then(() => {
    if (mode === MAP_MODE.explore) {
      app.map?.setLayoutProperty?.('ov-suitability', 'visibility', 'visible');
    }
  }).catch(() => {});
  if (searchBtn) searchBtn.hidden = false;
  // Plants list is the only left panel once welcome is dismissed (body.exploring).
  if (typeof document !== 'undefined' && document.body.classList.contains('exploring')) {
    refreshExploreList();
  } else if (exploreRail) {
    exploreRail.hidden = true;
  }
  renderLegend();
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-mode', { detail: { mode } }));
  }
}

function stationsFromAnalysis(analysis, routeMode) {
  if (routeMode === 'trunk') return [];
  const outlets = analysis?.cascadeOutlets
    || analysis?.estimate?.procurement?.cascadePlan?.outlets
    || [];
  // Prefer explicit cascadeStations list when it carries coordinates (routes[] match).
  const listed = analysis?.cascadeStations;
  const src = Array.isArray(listed) && listed.some(s => s?.coordinates || s?.lon != null)
    ? listed
    : outlets;
  return src.slice(0, 24).map((o, i) => ({
    id: o.id || o.name || `s${i}`,
    coordinates: o.lon != null ? [o.lon, o.lat] : (o.coordinates || o.f?.geometry?.coordinates || null),
    label: String(i + 1),
    name: o.name || o.label,
    fullName: o.name || o.label || `Station ${i + 1}`,
    color: '#1a73e8',
  })).filter(s => s.coordinates);
}

export function enterSiteMode(pt, { analysis, routeMode, frame = true } = {}) {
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

  if (entering) {
    parkNapierHex();
    setNapierLandVisible(false);
  }

  try { setPinRings(pt); } catch { /* map stub */ }
  setHomesRing(pt);
  setCompetitors(pt);

  const rMode = routeMode
    || analysis?.basisRoute
    || analysis?.inputs?.deliveryMode
    || app._lastAnalysis?.basisRoute
    || null;
  const tap = analysis?.tapoff?.f;
  const stations = stationsFromAnalysis(analysis, rMode);
  const sub = analysis?.power?.lead || analysis?.osm?.substations?.[0];
  setSiteRouteOverlay({
    tapoff: tap ? { coordinates: tap.geometry.coordinates, label: tap.properties?.name || 'Tap-off' } : null,
    stations,
    alternatives: (analysis?.cng ? [analysis.cng] : []).filter(x => x?.f).map(x => ({
      coordinates: x.f.geometry.coordinates, label: x.f.properties?.name,
    })),
    substation: sub?.c || sub?.at
      ? { coordinates: sub.c || sub.at, label: sub.name || '33 kV', fullName: sub.name || '33 kV substation' }
      : null,
    routeMode: rMode,
  });

  const tab = getActiveMapTab();
  try {
    const preset = entering ? applyTabPreset(tab) : presetForTab(tab);
    applyRegistryVisibility(MAP_MODE.site, tab);
    parkNapierHex();
    if (!preset.overlays?.napierLand) setNapierLandVisible(false);
    renderLegend(preset);
  } catch {
    parkNapierHex();
    applyRegistryVisibility(MAP_MODE.site, tab);
  }

  syncMapPadding();
  if (frame) autoFrameSite();
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-mode', { detail: { mode, pt } }));
  }
}

export function exitSiteMode() {
  clearRings();
  clearSiteOverlays();
  enterExploreMode();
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
  document.addEventListener('analysis-restored', () => { syncMapPadding(); autoFrameSite(); });
  document.addEventListener('map-tab-preset', e => {
    if (mode === MAP_MODE.site) {
      applyRegistryVisibility(MAP_MODE.site, e.detail?.tab || getActiveMapTab());
      renderLegend(e.detail?.preset);
      if (!e.detail?.customise && e.detail?.tab !== 'supply') parkNapierHex();
      autoFrameSite();
    }
  });
  document.addEventListener('route-changed', e => {
    if (mode !== MAP_MODE.site || !sitePt) return;
    enterSiteMode(sitePt, {
      analysis: app._lastAnalysis || null,
      routeMode: e.detail?.route || e.detail?.mode,
      frame: true,
    });
  });
  app.map?.on?.('moveend', () => {
    if (mode === MAP_MODE.explore) refreshExploreList();
  });
  app.map?.on?.('zoomend', () => {
    if (mode === MAP_MODE.explore) applyExploreZoomGates();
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
  // After Just explore: welcome is gone; plants list is the only left panel.
  document.addEventListener('explore-started', () => {
    if (mode === MAP_MODE.explore) refreshExploreList();
  });
  window.addEventListener('resize', () => { syncMapPadding(); });
  initPanelResize();
}

/** Desktop panel resize 360–560 px, never >40% viewport; collapse to strip via existing minimize. */
function initPanelResize() {
  if (typeof document === 'undefined') return;
  const panel = document.getElementById('panel');
  if (!panel || panel.querySelector('.panel-resize-handle')) return;
  const handle = document.createElement('div');
  handle.className = 'panel-resize-handle';
  handle.title = 'Drag to resize';
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  panel.appendChild(handle);
  let startX = 0;
  let startW = 420;
  const onMove = (ev) => {
    const x = ev.clientX ?? ev.touches?.[0]?.clientX;
    if (x == null) return;
    const cap = Math.floor(window.innerWidth * 0.4);
    const next = Math.max(360, Math.min(560, Math.min(cap, startW + (x - startX))));
    document.documentElement.style.setProperty('--panel-w', `${next}px`);
    panel.style.setProperty('--panel-w', `${next}px`);
    syncMapPadding();
  };
  const onUp = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
  };
  handle.addEventListener('pointerdown', ev => {
    if (window.matchMedia('(max-width: 639px)').matches) return;
    startX = ev.clientX;
    startW = panel.getBoundingClientRect().width || 420;
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    ev.preventDefault();
  });
}

/**
 * Visual-check helper: count rendered features belonging to non-allow-listed layers.
 * Site/Route must return 0. Prefers layout visibility === 'none' (fast); queries only
 * layers that claim to be visible.
 */
export function countNonAllowlistedRendered(tab = 'money') {
  const map = app.map;
  if (!map?.getLayer) return -1;
  const allow = allowListFor(MAP_MODE.site, tab);
  let n = 0;
  const checkIds = [...SITE_ROUTE_FORBIDDEN, ...VISIBLE_KEYS.filter(id => !allow.has(id))];
  const seen = new Set();
  for (const id of checkIds) {
    if (seen.has(id) || allow.has(id)) continue;
    seen.add(id);
    const lids = mapLayerIdsForRegistry(id, layerIds).filter(lid => map.getLayer?.(lid));
    for (const lid of lids) {
      let vis = 'visible';
      try { vis = map.getLayoutProperty(lid, 'visibility') ?? 'visible'; } catch { /* */ }
      if (vis === 'none') continue;
      // Visible forbidden layer: count features in the current viewport only.
      if (typeof map.queryRenderedFeatures === 'function') {
        try {
          n += map.queryRenderedFeatures({ layers: [lid] }).length;
        } catch {
          n += 1; // treat unqueryable-but-visible as a violation
        }
      } else {
        n += 1;
      }
    }
  }
  return n;
}

/** Test helper: site mode must report 0 Napier hex features. */
export function siteModeNapierHexCount() {
  return napierHexFeatureCount();
}

export { SYNTHETIC_LAYERS, allowListFor };
