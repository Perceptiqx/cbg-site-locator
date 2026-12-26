// Map overlay for Napier H3 land: zoom-aware fill, optional excluded cells, zone outline.
import maplibregl from 'maplibre-gl';
import { app, esc } from './app.js';
import { napierLandDesired } from './napier-visibility.js';
import { store } from './lib/store.js';
import { CLASS_COLORS } from './napier-colors.js';

const SRC = 'ov-napier-land';
const SRC_ZONE = 'ov-napier-zone';
const SRC_PLOTS = 'ov-napier-plots';
const SRC_SMOOTH = 'ov-napier-smooth';
const FILL = 'ov-napier-land-fill';
const LINE = 'ov-napier-land-line';
const ZONE_LINE = 'ov-napier-zone-line';
const SMOOTH = 'ov-napier-smooth-img';
const PLOTS = 'ov-napier-plots-circle';
const EMPTY = { type: 'FeatureCollection', features: [] };
const ZOOM_CELLS = 12;
let cellPopup = null;
let lastGeo = EMPTY;
let smoothJob = 0;
let smoothUrl = null;

function showExcluded() {
  return !!app.napierShowExcluded;
}

function landOn() {
  return !!app.visible._napierLand;
}

function zoneOn() {
  return app.visible._napierZone !== false;
}

function classFilter() {
  if (showExcluded()) return null;
  return ['in', ['get', 'class'], ['literal', ['green', 'amber']]];
}

/** Napier H3 fill / cell / smooth layer ids (not the procurement zone outline). */
export const NAPIER_HEX_LAYER_IDS = Object.freeze([FILL, LINE, SMOOTH, PLOTS]);

function syncLayerVisibility() {
  const map = app.map;
  if (!map) return;
  const z = map.getZoom();
  const on = landOn();
  const cells = on && z >= ZOOM_CELLS;
  const smooth = on && z < ZOOM_CELLS;
  // Hex/grid stay layout visibility 'none' unless Supply "Napier land" is on.
  if (map.getLayer(FILL)) {
    map.setLayoutProperty(FILL, 'visibility', cells ? 'visible' : 'none');
    map.setPaintProperty(FILL, 'fill-opacity', 0.4);
    const f = classFilter();
    map.setFilter(FILL, f);
  }
  if (map.getLayer(LINE)) {
    // Borders only with H3 cells at zoom ≥ 12.
    map.setLayoutProperty(LINE, 'visibility', cells ? 'visible' : 'none');
    const f = classFilter();
    map.setFilter(LINE, f);
  }
  if (map.getLayer(SMOOTH)) {
    map.setLayoutProperty(SMOOTH, 'visibility', smooth && map.getSource(SRC_SMOOTH) ? 'visible' : 'none');
  }
  if (map.getLayer(PLOTS)) {
    map.setLayoutProperty(PLOTS, 'visibility', on ? 'visible' : 'none');
  }
  if (map.getLayer(ZONE_LINE)) {
    map.setLayoutProperty(ZONE_LINE, 'visibility', zoneOn() ? 'visible' : 'none');
  }
}

/** Count rendered Napier hex/grid features in the current viewport (0 when land toggle off). */
export function queryRenderedNapierHexCount(map = app.map) {
  if (!map?.queryRenderedFeatures || !map.getLayer) return 0;
  const layers = NAPIER_HEX_LAYER_IDS.filter((id) => {
    if (!map.getLayer(id)) return false;
    try {
      return (map.getLayoutProperty(id, 'visibility') ?? 'visible') !== 'none';
    } catch {
      return false;
    }
  });
  if (!layers.length) return 0;
  try {
    return map.queryRenderedFeatures({ layers }).length;
  } catch {
    return 0;
  }
}

async function paintSmoothRaster(geojson) {
  const map = app.map;
  if (!map) return;
  if (typeof document === 'undefined') return; // Node unit tests — no canvas
  const job = ++smoothJob;
  const feats = (geojson?.features || []).filter(f => {
    const c = f.properties?.class;
    return showExcluded() ? true : (c === 'green' || c === 'amber');
  });
  if (!feats.length) {
    try {
      if (typeof map.getLayer === 'function' && map.getLayer(SMOOTH) && typeof map.removeLayer === 'function') map.removeLayer(SMOOTH);
      if (typeof map.getSource === 'function' && map.getSource(SRC_SMOOTH) && typeof map.removeSource === 'function') map.removeSource(SRC_SMOOTH);
    } catch { /* test doubles / missing style */ }
    if (smoothUrl) { URL.revokeObjectURL(smoothUrl); smoothUrl = null; }
    syncLayerVisibility();
    return;
  }
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const f of feats) {
    const rings = f.geometry?.type === 'Polygon' ? f.geometry.coordinates
      : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : [];
    for (const ring of rings) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lat < minLat) minLat = lat;
        if (lon > maxLon) maxLon = lon;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  if (!(maxLon > minLon && maxLat > minLat)) return;
  const W = 512, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const sx = W / (maxLon - minLon);
  const sy = H / (maxLat - minLat);
  for (const f of feats) {
    const color = f.properties?.color || CLASS_COLORS[f.properties?.class] || CLASS_COLORS.grey;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.4;
    const polys = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates]
      : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : [];
    for (const poly of polys) {
      ctx.beginPath();
      for (let r = 0; r < poly.length; r++) {
        const ring = poly[r];
        for (let i = 0; i < ring.length; i++) {
          const x = (ring[i][0] - minLon) * sx;
          const y = (maxLat - ring[i][1]) * sy;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
  }
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
  if (job !== smoothJob || !blob) return;
  if (smoothUrl) URL.revokeObjectURL(smoothUrl);
  smoothUrl = URL.createObjectURL(blob);
  const coordinates = [
    [minLon, maxLat], [maxLon, maxLat], [maxLon, minLat], [minLon, minLat],
  ];
  try {
    if (typeof map.getLayer === 'function' && map.getLayer(SMOOTH) && typeof map.removeLayer === 'function') map.removeLayer(SMOOTH);
    if (typeof map.getSource === 'function' && map.getSource(SRC_SMOOTH) && typeof map.removeSource === 'function') map.removeSource(SRC_SMOOTH);
  } catch { /* test doubles */ }
  if (typeof map.addSource !== 'function' || typeof map.addLayer !== 'function') return;
  map.addSource(SRC_SMOOTH, { type: 'image', url: smoothUrl, coordinates });
  map.addLayer({
    id: SMOOTH, type: 'raster', source: SRC_SMOOTH,
    layout: { visibility: landOn() && map.getZoom() < ZOOM_CELLS ? 'visible' : 'none' },
    paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 },
  }, map.getLayer?.(ZONE_LINE) ? ZONE_LINE : undefined);
  syncLayerVisibility();
}

function ensureLayers() {
  const map = app.map;
  if (!map) return;
  if (typeof map.isStyleLoaded === 'function' && !map.isStyleLoaded()) {
    map.once?.('load', () => { try { ensureLayers(); } catch { /* */ } });
    return;
  }
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: FILL, type: 'fill', source: SRC,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': ['coalesce', ['get', 'color'], CLASS_COLORS.grey],
        'fill-opacity': 0.4,
      },
    });
    map.addLayer({
      id: LINE, type: 'line', source: SRC,
      layout: { visibility: 'none' },
      paint: {
        'line-color': ['coalesce', ['get', 'color'], CLASS_COLORS.grey],
        'line-width': 0.6,
        'line-opacity': 0.8,
      },
    });
  }
  if (!map.getSource(SRC_ZONE)) {
    map.addSource(SRC_ZONE, { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: ZONE_LINE, type: 'line', source: SRC_ZONE,
      layout: { visibility: zoneOn() ? 'visible' : 'none' },
      paint: {
        // Board 9: procurement-zone outline green 2.5 px.
        'line-color': '#0b8043',
        'line-width': 2.5,
        'line-opacity': 0.95,
      },
    });
  }
  if (!map.getSource(SRC_PLOTS)) {
    map.addSource(SRC_PLOTS, { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: PLOTS, type: 'circle', source: SRC_PLOTS,
      layout: { visibility: 'visible' },
      paint: {
        'circle-radius': 7,
        'circle-color': ['coalesce', ['get', 'color'], '#0b8043'],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#ffffff',
        'circle-opacity': 0.92,
      },
    });
  }
  if (!map._napierLandClick) {
    map._napierLandClick = (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const p = f.properties || {};
      const factors = [
        ['Water', p.factor_water, 'summer-green / canal / GW category'],
        ['pH', p.factor_ph, 'ISRIC soilgrids pH'],
        ['EC', p.factor_ec, 'CGWB saline → 0.7; measured EC when present'],
        ['Texture', p.factor_texture, 'clay/sand → loam band'],
        ['Drainage', p.factor_drainage, 'standing-water share'],
      ].map(([k, v, src]) => `<tr><th>${k}</th><td>${v == null ? '—' : Number(v).toFixed(2)} <small>${src}</small></td></tr>`).join('');
      const html = `<div class="napier-popup">
        <strong>${esc(p.village || p.mandal || p.h3)}</strong>
        <div class="muted">${esc([p.mandal, p.district].filter(Boolean).join(' · '))}</div>
        <table class="fields">
          <tr><th>Class</th><td>${esc(p.class || '—')}${p.exclude_reason ? ` · ${esc(p.exclude_reason)}` : ''}</td></tr>
          <tr><th>Cropland</th><td>${p.cropland_acres != null ? Number(p.cropland_acres).toFixed(1) + ' acres' : '—'}</td></tr>
          <tr><th>Expected t/acre</th><td>150→${fmt(p.expected_t_150)} · 100→${fmt(p.expected_t_100)} · 60→${fmt(p.expected_t_60)}</td></tr>
          <tr><th>Road km</th><td>${fmt(p.road_km, 1)}</td></tr>
          <tr><th>Water source</th><td>${esc(p.water_source || '—')}</td></tr>
        </table>
        <h4>Factors</h4>
        <table class="fields">${factors}</table>
      </div>`;
      if (!cellPopup) cellPopup = new maplibregl.Popup({ closeButton: true, maxWidth: '320px' });
      cellPopup.setLngLat(e.lngLat).setHTML(html).addTo(map);
    };
    map.on('click', FILL, map._napierLandClick);
    map.on('mouseenter', FILL, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', FILL, () => { map.getCanvas().style.cursor = ''; });
  }
  if (!map._napierZoomSync) {
    map._napierZoomSync = () => syncLayerVisibility();
    map.on('zoom', map._napierZoomSync);
    map.on('zoomend', map._napierZoomSync);
  }
}

const fmt = (v, d = 1) => (Number.isFinite(+v) ? (+v).toFixed(d) : '—');

export function setNapierShowExcluded(on) {
  app.napierShowExcluded = !!on;
  store.set('napierShowExcluded', app.napierShowExcluded);
  paintSmoothRaster(lastGeo);
  syncLayerVisibility();
}

export function setNapierLandVisible(on) {
  app.visible._napierLand = !!on;
  ensureLayers();
  if (on) {
    if (parkedGeo?.features?.length && !(lastGeo?.features?.length)) {
      lastGeo = parkedGeo;
      parkedGeo = null;
      app.map?.getSource?.(SRC)?.setData?.(lastGeo);
    }
    paintSmoothRaster(lastGeo);
  } else {
    parkNapierHex();
  }
  syncLayerVisibility();
  // Never persist Napier land across reloads — strip before writing visible bag.
  persistVisibleWithoutNapierLand();
}

export function setNapierZoneVisible(on) {
  app.visible._napierZone = !!on;
  ensureLayers();
  syncLayerVisibility();
  persistVisibleWithoutNapierLand();
}

function persistVisibleWithoutNapierLand() {
  const bag = { ...(app.visible || {}) };
  delete bag._napierLand;
  store.set('visible', bag);
}

export function setNapierLandData(geojson, zoneGeoJSON) {
  ensureLayers();
  const map = app.map;
  if (!map) return;
  // Procurement outline stays available with the pin; H3 fill never hits the source until toggle on.
  if (app.visible._napierZone == null) app.visible._napierZone = true;
  if (app.visible._napierLand == null) app.visible._napierLand = false;
  const incoming = geojson || EMPTY;
  map.getSource(SRC_ZONE)?.setData(zoneGeoJSON || EMPTY);
  if (app.visible._napierLand) {
    lastGeo = incoming;
    parkedGeo = null;
    map.getSource(SRC)?.setData(lastGeo);
    paintSmoothRaster(lastGeo);
  } else {
    if (incoming.features?.length) parkedGeo = incoming;
    lastGeo = EMPTY;
    map.getSource(SRC)?.setData(EMPTY);
    try {
      if (typeof map.getLayer === 'function' && map.getLayer(SMOOTH) && typeof map.removeLayer === 'function') map.removeLayer(SMOOTH);
      if (typeof map.getSource === 'function' && map.getSource(SRC_SMOOTH) && typeof map.removeSource === 'function') map.removeSource(SRC_SMOOTH);
    } catch { /* test doubles */ }
    if (smoothUrl) { URL.revokeObjectURL(smoothUrl); smoothUrl = null; }
  }
  if (!napierLandDesired({ mode: 'site' })) parkNapierHex();
  syncLayerVisibility();
}

/** Signed / imported farmer plots (Prompt C field data). */
export function setFieldPlotsData(geojson) {
  ensureLayers();
  app.map?.getSource(SRC_PLOTS)?.setData(geojson || EMPTY);
}

export function clearNapierLand() {
  const map = app.map;
  if (!map) return;
  lastGeo = EMPTY;
  parkedGeo = null;
  map.getSource(SRC)?.setData?.(EMPTY);
  map.getSource(SRC_ZONE)?.setData?.(EMPTY);
  map.getSource(SRC_PLOTS)?.setData?.(EMPTY);
  try { if (typeof map.getLayer === 'function' && map.getLayer(SMOOTH) && typeof map.removeLayer === 'function') map.removeLayer(SMOOTH); } catch { /* test doubles */ }
  try { if (typeof map.getSource === 'function' && map.getSource(SRC_SMOOTH) && typeof map.removeSource === 'function') map.removeSource(SRC_SMOOTH); } catch { /* test doubles */ }
  if (smoothUrl) { URL.revokeObjectURL(smoothUrl); smoothUrl = null; }
}

/** Park hex geometry so Site mode renders 0 features; zone may remain. Prefer applyNapierLandVisibility. */
let parkedGeo = null;
export function parkNapierHex() {
  const map = app.map;
  if (lastGeo?.features?.length) parkedGeo = lastGeo;
  lastGeo = EMPTY;
  map?.getSource?.(SRC)?.setData?.(EMPTY);
  try {
    if (typeof map?.getLayer === 'function' && map.getLayer(SMOOTH) && typeof map.removeLayer === 'function') map.removeLayer(SMOOTH);
    if (typeof map?.getSource === 'function' && map.getSource(SRC_SMOOTH) && typeof map.removeSource === 'function') map.removeSource(SRC_SMOOTH);
  } catch { /* test doubles */ }
  if (smoothUrl) { URL.revokeObjectURL(smoothUrl); smoothUrl = null; }
  // Force layout none on hex layers.
  for (const lid of NAPIER_HEX_LAYER_IDS) {
    if (map?.getLayer?.(lid)) {
      try { map.setLayoutProperty(lid, 'visibility', 'none'); } catch { /* */ }
    }
  }
  syncLayerVisibility();
}

export function restoreNapierHex() {
  if (!parkedGeo) return;
  lastGeo = parkedGeo;
  parkedGeo = null;
  app.map?.getSource?.(SRC)?.setData?.(lastGeo);
  if (landOn()) paintSmoothRaster(lastGeo);
  syncLayerVisibility();
}

/** Count of Napier hex features currently on the map source (0 when parked / cleared). */
export function napierHexFeatureCount() {
  return lastGeo?.features?.length || 0;
}
