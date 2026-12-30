/**
 * UI 9.4 — Explore vs Site map modes.
 * One layer registry allow-list: anything not listed is HIDDEN (not faded).
 * Explore: gas + plants + district suitability; CNG/fuel hidden below z10; clusters for plants only.
 * Site/Route: pin, rings, zone, trunk+MLV, chosen cascade 1..n, 33 kV link, 300 m homes,
 * competitors ≤25 km as faded dots (hover labels).
 */
import { app, esc } from './app.js';
import { layerIds, addRing, clearRings, lineTo, setVisible } from './mapcore.js';
import { coverageRejectReason } from './lib/aptg-coverage.js';
import { setNapierLandVisible, napierHexFeatureCount, queryRenderedNapierHexCount } from './napier-map-api.js';
import { bindNapierSite, applyNapierLandVisibility, clearNapierSite, napierLandDesired } from './napier-visibility.js';
import { circle, km } from './lib/geo.js';
import { PLANT_STATUS_COLORS } from './config/layers.js';
import { applyTabPreset, applyPermanentAllowList, getActiveMapTab, presetForTab } from './map-tab-presets.js';
import {
  allowListFor, SITE_ROUTE_FORBIDDEN, mapLayerIdsForRegistry, VISIBLE_KEYS,
  EXPLORE_FUEL_ALLOW, REGISTRY_IDS, MAP_LAYER_CATALOG,
} from './map-layer-registry.js';
import { FONT, FONT_BOLD } from './config/basemaps.js';
import { SNAPS } from './ui/responsive-shell.js';
import { CASCADE_PRIORS_90 } from './logistics/cascade-priors.js';
import { DETOUR } from './delivery-detour.js';

export const MAP_MODE = { explore: 'explore', site: 'site' };

const HOMES_M = 0.3; // 300 m
const FRAME_KM = 25;
const EMPTY = { type: 'FeatureCollection', features: [] };
const FUEL_MIN_ZOOM = 11;

const SYNTHETIC_LAYERS = [
  'ov-homes', 'ov-homes-label',
  'ov-site-route',
  'ov-site-stations', 'ov-site-stations-label',
  'ov-competitors', 'ov-competitors-label',
  'ov-suitability',
];

let mode = MAP_MODE.explore;
let sitePt = null;
/** Camera recorded by the last autoFrameSite. A later zoom or pan must not be undone by a late first frame. */
let lastAutoFrame = null;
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

function browserDom() {
  return typeof document !== 'undefined'
    && typeof document.getElementById === 'function'
    && typeof document.createElement === 'function'
    && typeof document.body?.appendChild === 'function';
}

function ensureChrome() {
  if (!browserDom()) return;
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
  if (!map?.getSource) return;
  // MapLibre throws if addSource runs before the basemap style finishes loading.
  if (typeof map.isStyleLoaded === 'function' && !map.isStyleLoaded()) {
    map.once?.('load', () => { try { ensureSiteOverlays(); } catch { /* */ } });
    map.once?.('idle', () => { try { ensureSiteOverlays(); } catch { /* */ } });
    return;
  }
  if (map.getSource('ov-homes')) return;
  try {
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
      'line-width': ['case', ['==', ['get', 'faint'], 1], 1.2, 2.2],
      // Board 9: dashed links from pin to cascade stations / tap-off / substation.
      'line-dasharray': ['case',
        ['==', ['get', 'faint'], 1], ['literal', [2, 2]],
        ['==', ['get', 'dashed'], 1], ['literal', [3, 2]],
        ['literal', [3, 2]],
      ],
      'line-opacity': ['case', ['==', ['get', 'faint'], 1], 0.35, 0.95],
    },
  });
  map.addSource('ov-site-stations', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'ov-site-stations', type: 'circle', source: 'ov-site-stations',
    paint: {
      'circle-radius': ['case', ['==', ['get', 'selected'], 1], 16, 11],
      'circle-color': ['coalesce', ['get', 'color'], '#1a73e8'],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5,
    },
  });
  map.addLayer({
    id: 'ov-site-stations-label', type: 'symbol', source: 'ov-site-stations',
    layout: {
      // Numbers sit in the circle so they match the panel cascade list 1..n.
      'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 12,
      'text-offset': [0, 0], 'text-anchor': 'center', 'text-optional': false,
      'text-allow-overlap': true, 'text-ignore-placement': true, 'text-max-width': 4,
    },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#1a73e8', 'text-halo-width': 0.2 },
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
      'fill-opacity': 0.42,
    },
  }, map.getLayer('ov-states-fill') ? 'ov-states-fill' : undefined);
  } catch (err) {
    console.warn('ensureSiteOverlays', err?.message || err);
  }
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

/** Set visibility on every MapLibre layer owned by a registry key. */
function setRegistryLayerVisibility(id, on) {
  const map = app.map;
  if (!map?.getLayer) return;
  const lids = mapLayerIdsForRegistry(id, layerIds);
  for (const lid of lids) {
    if (!map.getLayer(lid)) continue;
    try { map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none'); } catch { /* style swap */ }
  }
}

/**
 * Apply full registry allow-list for mode + tab. Hidden = not faded.
 * Walks every catalogued registry id (focus CNG halo/labels, napier hatch, li-*, links…).
 */
export function applyRegistryVisibility(modeArg = mode, tabArg = getActiveMapTab()) {
  const allow = applyPermanentAllowList(modeArg, tabArg);
  const map = app.map;
  for (const id of REGISTRY_IDS) {
    // Permanent keys already toggled via setVisible; still force MapLibre companions.
    setRegistryLayerVisibility(id, allow.has(id));
  }
  // Competitor labels always off (dots only; hover tooltip via map-selection).
  if (map?.getLayer?.('ov-competitors-label')) {
    try { map.setLayoutProperty('ov-competitors-label', 'visibility', 'none'); } catch { /* */ }
  }
  // Extra catalog keys not in REGISTRY_IDS alias list
  for (const id of Object.keys(MAP_LAYER_CATALOG)) {
    if (REGISTRY_IDS.includes(id)) continue;
    if (id === 'ov-competitors-label') continue;
    setRegistryLayerVisibility(id, allow.has(id));
  }
  if (modeArg === MAP_MODE.explore) {
    setClusterVisible(true);
    applyExploreZoomGates();
    setBasemapPoiVisible(true);
  } else {
    setClusterVisible(false);
    // Site: force fuel + statewide ipsv/plants off even if customise / showFocus raced.
    for (const id of EXPLORE_FUEL_ALLOW) setRegistryLayerVisibility(id, false);
    for (const id of ['ipsv', 'plants', ...SITE_ROUTE_FORBIDDEN]) {
      if (allow.has(id)) continue;
      // Supply / Layers "Napier land" is the only on-ramp. A later registry
      // pass must not wipe that toggle or hide the hex the user just turned on.
      if (id === '_napierLand' && napierLandDesired({ mode: 'site' })) {
        try { if (app.visible) app.visible._napierLand = true; } catch { /* */ }
        continue;
      }
      setRegistryLayerVisibility(id, false);
      try { if (app.visible) app.visible[id] = false; } catch { /* */ }
    }
    if (napierLandDesired({ mode: 'site' })) {
      applyNapierLandVisibility((desired) => {
        try { setNapierLandVisible(desired); } catch { /* style loading */ }
      }, { mode: 'site' });
    }
    // Hide basemap fuel/POI symbol labels so Site mode stays quiet (boards 9–10).
    setBasemapPoiVisible(false);
  }
  // Allow-lists hide _napierLand (SITE_ROUTE_FORBIDDEN). The per-site toggle is
  // the only on-ramp, so a live-source render must not leave the flag or hex off.
  try {
    applyNapierLandVisibility((desired) => {
      try { setNapierLandVisible(desired); } catch { /* style loading */ }
    }, { mode: modeArg === MAP_MODE.explore ? 'explore' : 'site' });
  } catch { /* map stub */ }
  return allow;
}

/** Hide OpenMapTiles / OpenFreeMap POI & fuel labels in Site mode. */
function setBasemapPoiVisible(on) {
  const map = app.map;
  if (!map?.getStyle || !map.getLayer) return;
  let layers = [];
  try { layers = map.getStyle()?.layers || []; } catch { return; }
  for (const layer of layers) {
    const id = layer?.id || '';
    if (!id || id.startsWith('ov-') || id.startsWith('li-')) continue;
    if (layer.type !== 'symbol' && layer.type !== 'circle') continue;
    if (!/poi|fuel|station|amenity|shop|parking|bus|rail|airport|golf|park|attraction/i.test(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
  }
}

/** CNG / fuel / CGD icons hidden below zoom 11 in Explore. Unclustered plant B glyphs too — clusters stay. */
function applyExploreZoomGates() {
  const map = app.map;
  if (!map?.getZoom || mode !== MAP_MODE.explore) return;
  const z = map.getZoom();
  const showFuel = z >= FUEL_MIN_ZOOM;
  for (const id of EXPLORE_FUEL_ALLOW) {
    const lids = mapLayerIdsForRegistry(id, layerIds);
    const on = showFuel && (app.visible[id] !== false);
    for (const lid of lids) {
      if (!map.getLayer(lid)) continue;
      try { map.setLayoutProperty(lid, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
    }
  }
  // Individual blue/orange B plant icons only at z≥11; clusters/counts remain at regional scale.
  if (map.getLayer('ov-plants')) {
    const showGlyph = z >= FUEL_MIN_ZOOM && app.visible.plants !== false;
    try { map.setLayoutProperty('ov-plants', 'visibility', showGlyph ? 'visible' : 'none'); } catch { /* */ }
  }
  if (map.getLayer('ov-plants-label')) {
    try {
      map.setLayoutProperty('ov-plants-label', 'visibility',
        (z >= FUEL_MIN_ZOOM && app.visible.plants !== false) ? 'visible' : 'none');
    } catch { /* */ }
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

/**
 * Straight-line km for the cascade search ring = road maxOneWayKm / detour.
 * Do not change CASCADE_PRIORS_90.maxOneWayKm; only the map ring uses the detoured radius.
 */
export function cascadeReachStraightKm(priors = CASCADE_PRIORS_90, detour = DETOUR.base) {
  const road = +priors?.maxOneWayKm?.value;
  const d = +detour > 0 ? +detour : DETOUR.base;
  if (!(road > 0)) return null;
  return road / d;
}

/** True when the chosen route uses cascade outlets (cascade or blend-*). */
export function routeShowsCascadeReach(routeMode) {
  const id = String(routeMode || '').toLowerCase();
  return id === 'cascade' || id.startsWith('blend-') || id.includes('cascade');
}

/** Legend / ring label — numbers come from config, not literals. */
export function cascadeReachLabel(straightKm, priors = CASCADE_PRIORS_90) {
  const n = Number.isFinite(+straightKm) ? Math.round(+straightKm) : null;
  const unit = priors?.maxOneWayKm?.unit || 'km';
  return n != null
    ? `Cascade delivery search reach ≈ ${n} ${unit}`
    : `Cascade delivery search reach (${priors?.maxOneWayKm?.source || 'maxOneWayKm'})`;
}

export function napierProcurementRadiusKm(analysis = app._lastAnalysis, scored = app._lastScored) {
  const live = analysis?.inputs?.radius
    ?? scored?.inputs?.radius
    ?? analysis?.scoreInputs?.analysis?.inputs?.radius
    ?? null;
  const r = +live;
  return Number.isFinite(r) && r > 0 ? r : 25;
}

export function napierProcurementLabel(radiusKm) {
  const r = Number.isFinite(+radiusKm) ? +radiusKm : 25;
  return `Napier procurement radius ${r} km`;
}

function setPinRings(pt, routeMode) {
  clearRings();
  if (!pt) return;
  // Board 9: dark-grey dashed 10 / 25 km rings.
  addRing(pt, 10, '#5f6368');
  addRing(pt, 25, '#5f6368');
  // Cascade/blend only: straight-line ring at maxOneWayKm / detour (≈74 km for 100/1.35).
  if (routeShowsCascadeReach(routeMode)) {
    const straight = cascadeReachStraightKm();
    if (straight != null) {
      addRing(pt, straight, '#1a73e8', cascadeReachLabel(straight));
    }
  }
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
  if (!map.getSource?.('ov-site-stations')) {
    // Style still loading — retry once overlays exist.
    map.once?.('load', () => {
      try { setSiteRouteOverlay({ tapoff, stations, alternatives, substation, routeMode }); } catch { /* */ }
    });
    return;
  }
  // Paint every station we were given — do not drop cascade markers when
  // basisRoute/deliveryMode still says 'trunk' for a blend/cascade choice.
  const showStations = Array.isArray(stations) && stations.length > 0;
  const lines = [];
  const pts = [];
  if (tapoff?.coordinates) {
    const tapLine = lineTo(sitePt, tapoff.coordinates, '#0b8043', tapoff.label || 'Tap-off');
    tapLine.properties.dashed = 1;
    lines.push(tapLine);
    pts.push({
      type: 'Feature',
      properties: { label: 'T', color: '#0b8043', selected: 1, fullName: tapoff.label || 'Tap-off', kind: 'Tap-off' },
      geometry: { type: 'Point', coordinates: tapoff.coordinates },
    });
  }
  if (showStations) {
    stations.forEach((s, i) => {
      if (!s?.coordinates) return;
      const link = lineTo(sitePt, s.coordinates, s.color || '#1a73e8', s.label || `${i + 1}`);
      link.properties.dashed = 1;
      lines.push(link);
      pts.push({
        type: 'Feature',
        properties: {
          label: s.label || String(i + 1),
          color: s.color || '#1a73e8',
          selected: s.selected ? 1 : 0,
          id: s.id,
          fullName: s.fullName || s.name || s.label || String(i + 1),
          kgDay: s.kgDay ?? null,
          tDay: Number.isFinite(+s.kgDay) ? +(+s.kgDay / 1000).toFixed(2) : null,
          kind: 'Cascade station',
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
    const ssLine = lineTo(sitePt, substation.coordinates, '#f9ab00', substation.label || 'Substation');
    ssLine.properties.dashed = 1;
    lines.push(ssLine);
    pts.push({
      type: 'Feature',
      properties: {
        label: substation.label || 'SS',
        color: '#f9ab00',
        fullName: substation.fullName || substation.label || '33 kV substation',
        kind: '33 kV substation',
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

/** Phone / bottom-sheet breakpoint (<640). Used by framePadding — do not reuse for legend. */
export function isPhoneViewport() {
  return typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639px)')?.matches;
}

/** Legend dock breakpoint (<1024): in-panel collapsible. Do not merge with isPhoneViewport. */
export function isNarrowLegendViewport() {
  // Below 1024: legend lives inside the panel/sheet (collapsible). ≥1024: floating map legend.
  return typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1023px)')?.matches;
}

export function legendRows(preset, { routeMode, napierRadiusKm } = {}) {
  const layers = [];
  if (mode === MAP_MODE.explore) {
    layers.push(['Gas trunk', '#f9ab00'], ['Operational', '#188038'], ['Under construction', '#f29900'], ['Registered', '#1a73e8'], ['Suitability', '#34a853']);
  } else {
    const o = preset?.overlays || {};
    const rMode = routeMode
      ?? app._siteRouteMode
      ?? app._lastScored?.selectedRouteId
      ?? app._lastScored?.strategy?.bestRoute
      ?? app._lastScored?.basisRoute
      ?? app._lastAnalysis?.basisRoute
      ?? app._lastAnalysis?.inputs?.deliveryMode
      ?? null;
    const napierR = napierRadiusKm != null ? +napierRadiusKm : napierProcurementRadiusKm();
    if (o.route !== false) layers.push(['Chosen route', '#0b8043']);
    if (o.rings !== false) {
      layers.push(['10 / 25 km', '#5f6368']);
      if (routeShowsCascadeReach(rMode)) {
        const straight = cascadeReachStraightKm();
        layers.push([cascadeReachLabel(straight), '#1a73e8']);
      }
      layers.push([napierProcurementLabel(napierR), '#0b8043']);
    }
    if (o.homes) layers.push(['300 m homes', '#c5221f']);
    if (o.napierZone) layers.push(['Procurement zone', '#0b8043']);
    if (o.substations) layers.push(['Substation', '#f9ab00']);
    layers.push(['Competitors ≤25 km', '#5f6368']);
  }
  return layers;
}

function syncPanelLegend(rowsHtml, customiseBtn) {
  if (typeof document === 'undefined') return;
  let host = document.getElementById('panel-map-legend');
  const panel = document.getElementById('panel');
  if (!isNarrowLegendViewport()) {
    if (host) host.hidden = true;
    return;
  }
  if (!host && panel) {
    host = document.createElement('details');
    host.id = 'panel-map-legend';
    host.className = 'panel-map-legend';
    host.open = false;
    // Prefer sheet/panel body top so it never floats over the map.
    const body = document.getElementById('panel-body');
    if (body?.parentElement) body.parentElement.insertBefore(host, body);
    else panel.prepend(host);
  }
  if (!host) return;
  host.hidden = false;
  host.innerHTML = `<summary>Map legend</summary>
    <div class="map-mode-legend__rows">${rowsHtml}</div>
    ${customiseBtn || ''}`;
}

function renderLegend(preset) {
  ensureChrome();
  if (!legendEl) return;
  const routeSelect = typeof document !== 'undefined'
    ? document.querySelector('#feas select[aria-label*="route" i], #panel select[aria-label*="route" i]')
    : null;
  const layers = legendRows(preset, {
    napierRadiusKm: napierProcurementRadiusKm(),
    routeMode: routeSelect?.value
      || app._siteRouteMode
      || app._lastScored?.selectedRouteId
      || app._lastScored?.strategy?.bestRoute
      || null,
  });
  const rowsHtml = layers.map(([l, c]) => `<span><i style="--swatch:${c}"></i>${esc(l)}</span>`).join('');
  const customiseBtn = `<button type="button" class="map-chip-btn" id="btn-map-customise">+ Customise</button>`;
  if (isNarrowLegendViewport()) {
    legendEl.hidden = true;
    legendEl.innerHTML = '';
    syncPanelLegend(rowsHtml, customiseBtn);
    return;
  }
  const panelHost = document.getElementById('panel-map-legend');
  if (panelHost) panelHost.hidden = true;
  legendEl.innerHTML = `
    <div class="map-mode-legend__rows">${rowsHtml}</div>
    ${customiseBtn}`;
  legendEl.hidden = false;
}

/**
 * Panel width for map padding / fitBounds.
 * Use the *actual* docked width (tablet right-dock ≤50vw) so the pin centres
 * in the visible map strip — do not clamp to the desktop 40% resize cap.
 */
export function getPanelPadWidth() {
  if (typeof document === 'undefined') return 0;
  const panel = document.getElementById('panel');
  const open = panel?.classList.contains('open') && !panel.classList.contains('minimized');
  const sheet = document.body.classList.contains('m88-sheet-mode');
  if (!open || sheet) return 0;
  const raw = Math.round(panel.getBoundingClientRect().width || 420);
  const vw = window.innerWidth || 1440;
  // Leave at least 280px of map so fitBounds does not explode the zoom.
  return Math.min(raw, Math.max(0, vw - 280));
}

/**
 * fitBounds / setPadding insets so the pin lands in the centre of the *visible* map:
 * desktop left panel → left = panel + 24; tablet right dock → right = panel + 24;
 * phone sheet → bottom = actual sheet height (peek/half/full), not always peek.
 */
export function framePadding() {
  const top = 72;
  let left = 32;
  let right = 32;
  let bottom = 48;
  if (typeof document === 'undefined') return { top, bottom, left, right };
  const panel = document.getElementById('panel');
  const open = panel?.classList.contains('open') && !panel.classList.contains('minimized');
  const sheet = document.body.classList.contains('m88-sheet-mode') || isPhoneViewport();
  if (open && sheet) {
    const vh = window.innerHeight || 844;
    const pr = panel.getBoundingClientRect();
    const snap = panel.dataset.sheetSnap || 'peek';
    const snapPct = SNAPS[snap] || SNAPS.peek;
    // Prefer measured sheet height so half/full keep the pin in the map band.
    const measured = Math.round(pr.height || 0);
    const fromSnap = Math.round(vh * (snapPct / 100));
    bottom = Math.min(vh - 120, Math.max(measured, fromSnap) + 16);
    return { top: 56, bottom, left: 16, right: 16 };
  }
  if (open) {
    const w = getPanelPadWidth() + 24;
    const pr = panel.getBoundingClientRect();
    const vw = window.innerWidth || 1440;
    // Tablet / narrow desktop right-dock: panel sits in the right half of the viewport.
    if (pr.left > vw * 0.4) right = Math.max(48, w);
    else left = Math.max(48, w);
  }
  return { top, bottom, left, right };
}

/** Keep the pin visually centred in the map area not covered by the panel / sheet. */
export function syncMapPadding() {
  const map = app.map;
  if (!map?.setPadding || typeof document === 'undefined') return;
  try { map.resize?.(); } catch { /* */ }
  map.setPadding(framePadding());
}

/**
 * Auto-frame: fitBounds to the 25 km ring.
 * Called after assessment settles and on every tab / route change.
 * After fit, hard-jump the centre to the pin so right-docked tablet panels
 * cannot leave the camera over Maharashtra while the pin sits under the sheet.
 */
export function autoFrameSite(_extraCoords = []) {
  const map = app.map;
  if (!map?.fitBounds || !sitePt) return;
  const pad = framePadding();
  try { map.resize?.(); } catch { /* */ }
  syncMapPadding();
  // Spec: fitBounds to the 25 km ring (pin centred in the visible map).
  const ring = circle(sitePt, FRAME_KM);
  const lons = [];
  const lats = [];
  for (const c of ring.geometry.coordinates[0]) {
    lons.push(c[0]); lats.push(c[1]);
  }
  const bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  const finish = () => {
    try {
      // Padding first so jumpTo centres the pin in the visible strip (not under the panel).
      map.setPadding?.(pad);
      const z = map.getZoom?.() || 10;
      map.jumpTo?.({ center: sitePt, zoom: Math.min(11.2, Math.max(9.2, z)) });
    } catch { /* stub */ }
  };
  try {
    map.fitBounds(bounds, { padding: pad, maxZoom: 11.2, duration: 0 });
    finish();
  } catch {
    try {
      map.setPadding?.(pad);
      map.jumpTo?.({ center: sitePt, zoom: 10.5 });
    } catch { /* stub */ }
  }
  try {
    const c = map.getCenter?.();
    const lon = Number.isFinite(c?.lng) ? c.lng : sitePt[0];
    const lat = Number.isFinite(c?.lat) ? c.lat : sitePt[1];
    lastAutoFrame = { lon, lat, zoom: map.getZoom?.() || 0 };
  } catch {
    lastAutoFrame = { lon: sitePt[0], lat: sitePt[1], zoom: 10.5 };
  }
}

/**
 * True when the camera has left the last site auto-frame.
 * Opening a site frames the 25 km ring, then the analysis chunk may finish later.
 * A zoom or pan in that gap is intentional; the late first frame must keep it.
 */
export function siteCameraMovedSinceFrame() {
  const map = app.map;
  if (!lastAutoFrame || !map?.getCenter) return false;
  try {
    const z = map.getZoom?.() || 0;
    if (Math.abs(z - lastAutoFrame.zoom) > 0.15) return true;
    const c = map.getCenter();
    const lon = Number.isFinite(c?.lng) ? c.lng : c?.[0];
    const lat = Number.isFinite(c?.lat) ? c.lat : c?.[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
    return km([lastAutoFrame.lon, lastAutoFrame.lat], [lon, lat]) > 0.4;
  } catch {
    return false;
  }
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
  clearNapierSite();
  applyNapierLandVisibility((desired) => {
    try { setNapierLandVisible(desired); } catch { /* */ }
  }, { mode: 'explore' });
  applyRegistryVisibility(MAP_MODE.explore, getActiveMapTab());
  ensureSuitability().then(() => {
    if (mode !== MAP_MODE.explore) return;
    const map = app.map;
    if (map?.getLayer?.('ov-suitability')) {
      try { map.setLayoutProperty('ov-suitability', 'visibility', 'visible'); } catch { /* */ }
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

/**
 * Numbered cascade stations for the chosen routes[] row.
 * Count = routes[].cascadeStations; coords from cascade station list / alloc rows.
 */
export function stationsFromAnalysis(analysis, routeMode, scored = null) {
  const A = scored || analysis || app._lastScored || {};
  const routes = A.routes || analysis?.routes || [];
  const selectedId = A.selectedRouteId || analysis?.selectedRouteId;
  const chosen = (selectedId && selectedId !== 'best'
    ? routes.find(r => r.id === selectedId)
    : null)
    || routes.find(r => r.chosen)
    || routes.find(r => r.mode === routeMode)
    || null;
  // Prefer the chosen routes[] row — basisRoute may be 'trunk' even when the
  // scored best option is blend/cascade with cascadeStations > 0.
  const modeKey = chosen?.mode
    || routeMode
    || A.basisRoute
    || analysis?.basisRoute
    || null;
  if (chosen?.mode === 'trunk' && !(+chosen.kgDayCascade > 0)) return [];
  if (!chosen && modeKey === 'trunk') return [];

  const kRaw = chosen?.cascadeStations;
  const k = Number.isFinite(+kRaw) && +kRaw > 0 ? Math.round(+kRaw) : null;

  const detailRows = A.routePlan?.cascadeDetail?.alloc?.rows
    || chosen?._cascade?.alloc?.rows
    || null;
  const listed = A.inputs?.cascadeStations
    || analysis?.cascadeStations
    || A.estimate?.inputs?.cascadeStations
    || analysis?.estimate?.procurement?.cascadePlan?.outlets
    || analysis?.cascadeOutlets
    || [];
  const src = Array.isArray(detailRows) && detailRows.length
    ? detailRows
    : (Array.isArray(listed) ? listed : []);
  const limited = k != null ? src.slice(0, k) : src.slice(0, 24);
  return limited.map((o, i) => ({
    id: o.id || o.name || `s${i}`,
    coordinates: o.lon != null ? [+o.lon, +o.lat] : (o.coordinates || o.f?.geometry?.coordinates || null),
    label: String(i + 1),
    name: o.name || o.label,
    fullName: o.name || o.label || `Station ${i + 1}`,
    roadKm: o.roadKm ?? o.straightKm ?? o.d ?? null,
    kgDay: o.kgDay ?? o.dayKg ?? o.allocKg ?? o.kg ?? null,
    color: '#1a73e8',
  })).filter(s => s.coordinates && Number.isFinite(s.coordinates[0]));
}

export function getLastRouteStations() {
  return lastRouteStations.slice();
}

export function enterSiteMode(pt, { analysis, scored, routeMode, frame = true } = {}) {
  // Never throw into panel open / analysis-opened — MapLibre style may still be loading.
  try {
    const entering = mode !== MAP_MODE.site;
    mode = MAP_MODE.site;
    sitePt = pt;
    bindNapierSite(pt);
    if (typeof document !== 'undefined') {
      document.body?.classList.add('map-mode-site');
      document.body?.classList.remove('map-mode-explore');
    }
    ensureChrome();
    ensureSiteOverlays();
    if (exploreRail) exploreRail.hidden = true;
    if (searchBtn) searchBtn.hidden = true;

    // Single visibility path — no redundant parkNapierHex; async callbacks use the same fn.
    applyNapierLandVisibility((desired) => {
      try { setNapierLandVisible(desired); } catch { /* style loading */ }
    });

    // Prefer the UI-chosen / strategy route id (e.g. blend-trunk-k8) over
    // basisRoute, which can stay 'trunk' even when cascade stations paint.
    const rMode = routeMode
      || scored?.selectedRouteId
      || analysis?.selectedRouteId
      || scored?.strategy?.bestRoute
      || analysis?.strategy?.bestRoute
      || scored?.basisRoute
      || analysis?.basisRoute
      || analysis?.inputs?.deliveryMode
      || app._lastScored?.selectedRouteId
      || app._lastAnalysis?.basisRoute
      || null;
    app._siteRouteMode = rMode;

    try { setPinRings(pt, rMode); } catch { /* map stub */ }
    try { setHomesRing(pt); } catch { /* */ }
    try { setCompetitors(pt); } catch { /* */ }
    const tap = analysis?.tapoff?.f;
    const stations = stationsFromAnalysis(analysis, rMode, scored || app._lastScored);
    const sub = analysis?.power?.lead || analysis?.osm?.substations?.[0] || scored?.estimate?.power?.lead;
    // Never paint fuel/CNG outside the chosen route stations (no faint alt lines).
    try {
      setSiteRouteOverlay({
        tapoff: tap ? { coordinates: tap.geometry.coordinates, label: tap.properties?.name || 'Tap-off' } : null,
        stations,
        alternatives: [],
        substation: sub?.c || sub?.at
          ? { coordinates: sub.c || sub.at, label: sub.name || '33 kV', fullName: sub.name || '33 kV substation' }
          : null,
        routeMode: rMode,
      });
    } catch { /* */ }

    const tab = getActiveMapTab();
    try {
      const preset = entering ? applyTabPreset(tab) : presetForTab(tab);
      applyRegistryVisibility(MAP_MODE.site, tab);
      applyNapierLandVisibility((desired) => {
        try { setNapierLandVisible(desired); } catch { /* */ }
      }, { tab });
      renderLegend(preset);
    } catch {
      try { applyRegistryVisibility(MAP_MODE.site, tab); } catch { /* */ }
      applyNapierLandVisibility((desired) => {
        try { setNapierLandVisible(desired); } catch { /* */ }
      }, { tab });
    }

    try { syncMapPadding(); } catch { /* */ }
    if (frame) {
      try { autoFrameSite(); } catch { /* */ }
    }
    if (typeof document !== 'undefined') {
      document.dispatchEvent(new CustomEvent('map-mode', { detail: { mode, pt } }));
    }
  } catch (err) {
    console.warn('enterSiteMode', err?.message || err);
  }
}

export function exitSiteMode() {
  lastAutoFrame = null;
  clearRings();
  try { setVisible('_rings', false); } catch { /* map stub */ }
  clearSiteOverlays();
  clearNapierSite();
  applyNapierLandVisibility((desired) => {
    try { setNapierLandVisible(desired); } catch { /* */ }
  }, { mode: 'explore' });
  enterExploreMode();
}

export function initMapModes() {
  ensureChrome();
  ensureSiteOverlays();
  const pinAlready = app.selected?.point
    || (app.selected?.f?.geometry?.type === 'Point' ? app.selected.f.geometry.coordinates : null);
  const panelOpen = typeof document !== 'undefined' && document.getElementById('panel')?.classList.contains('open');
  const outsideCoverage = pinAlready && coverageRejectReason(pinAlready[0], pinAlready[1]);
  if ((pinAlready || panelOpen) && !outsideCoverage) {
    enterSiteMode(pinAlready || sitePt || [0, 0], { analysis: app._lastAnalysis || null, scored: app._lastScored || null });
  } else enterExploreMode();

  // If Site mode started before the basemap style finished, rebuild overlays once idle.
  app.map?.once?.('idle', () => {
    try {
      ensureSiteOverlays();
      if (mode === MAP_MODE.site && sitePt && !coverageRejectReason(sitePt[0], sitePt[1])) {
        enterSiteMode(sitePt, {
          analysis: app._lastAnalysis || null,
          scored: app._lastScored || null,
          // Overlays may need a rebuild after the style loads; do not undo a zoom the user already set.
          frame: false,
        });
      } else if (mode === MAP_MODE.explore) {
        applyRegistryVisibility(MAP_MODE.explore);
      }
    } catch { /* */ }
  });

  document.addEventListener('analysis-opened', () => {
    const pt = app.selected?.point
      || (app.selected?.f?.geometry?.type === 'Point' ? app.selected.f.geometry.coordinates : null);
    if (!pt) return;
    if (coverageRejectReason(pt[0], pt[1])) {
      exitSiteMode();
      return;
    }
    // Pin-drag re-score reopens the same site workspace; keep the user's zoom.
    const frame = mode !== MAP_MODE.site;
    enterSiteMode(pt, { analysis: app._lastAnalysis || null, scored: app._lastScored || null, frame });
    syncMapPadding();
  });
  document.addEventListener('analysis-closed', () => {
    exitSiteMode();
    syncMapPadding();
  });
  document.addEventListener('analysis-minimized', syncMapPadding);
  document.addEventListener('analysis-restored', () => { syncMapPadding(); });
  document.addEventListener('map-tab-preset', e => {
    if (mode === MAP_MODE.site) {
      applyRegistryVisibility(MAP_MODE.site, e.detail?.tab || getActiveMapTab());
      renderLegend(e.detail?.preset);
      applyNapierLandVisibility((desired) => {
        try { setNapierLandVisible(desired); } catch { /* */ }
      }, { tab: e.detail?.tab || getActiveMapTab() });
      // Keep the user's zoom/pan; first site open already framed the pin.
    }
  });
  // Keep legend placement honest on resize (floating ≥1024 / in-panel <1024).
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      try { renderLegend(presetForTab(getActiveMapTab())); } catch { /* */ }
    });
  }
  // Live I.radius → Napier procurement legend label.
  document.addEventListener('catchment-radius-sync', () => {
    try { renderLegend(presetForTab(getActiveMapTab())); } catch { /* */ }
  });
  document.addEventListener('click', e => {
    if (e.target?.closest?.('#panel-map-legend #btn-map-customise')) {
      document.dispatchEvent(new CustomEvent('map-customise'));
    }
  });
  document.addEventListener('route-changed', e => {
    if (mode !== MAP_MODE.site || !sitePt) return;
    enterSiteMode(sitePt, {
      analysis: app._lastAnalysis || null,
      routeMode: e.detail?.route || e.detail?.mode,
      // Keep the user's zoom; route overlay rebuild must not steal the camera.
      frame: false,
    });
  });
  app.map?.on?.('moveend', () => {
    if (mode === MAP_MODE.explore) refreshExploreList();
  });
  app.map?.on?.('zoomend', () => {
    if (mode === MAP_MODE.explore) applyExploreZoomGates();
  });
  // Basemap / style swaps rebuild ov-* layers — re-apply allow-list + zoom gates.
  document.addEventListener('basemap', () => {
    app.map?.once?.('idle', () => {
      try {
        ensureSiteOverlays();
        if (mode === MAP_MODE.site && sitePt) {
          enterSiteMode(sitePt, {
            analysis: app._lastAnalysis || null,
            scored: app._lastScored || null,
            frame: true,
          });
        } else {
          applyRegistryVisibility(mode, getActiveMapTab());
          if (mode === MAP_MODE.explore) {
            ensureSuitability().then(() => {
              if (mode !== MAP_MODE.explore) return;
              const m = app.map;
              if (m?.getLayer?.('ov-suitability')) {
                try { m.setLayoutProperty('ov-suitability', 'visibility', 'visible'); } catch { /* */ }
              }
            }).catch(() => {});
            applyExploreZoomGates();
            refreshExploreList();
          }
        }
      } catch { /* */ }
    });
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

/** Desktop panel resize around the 420 px normal width; expand mode uses 60% via CSS. */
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
    // Drag only adjusts the normal (non-expanded) width; expanded is 60vw via CSS.
    if (panel.classList.contains('expanded')) return;
    const cap = Math.min(480, Math.floor(window.innerWidth * 0.45));
    const next = Math.max(360, Math.min(420, Math.min(cap, startW + (x - startX))));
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

/** Smoke helper: rendered Napier hex/grid features (must be 0 until Supply Napier land). */
export function siteModeRenderedNapierHexCount() {
  return queryRenderedNapierHexCount();
}

export { SYNTHETIC_LAYERS, allowListFor };
