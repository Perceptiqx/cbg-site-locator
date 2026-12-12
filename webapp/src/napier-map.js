// Map overlay for Napier H3 land: fill by class, zone outline, cell popup.
import maplibregl from 'maplibre-gl';
import { app, esc } from './app.js';
import { CLASS_COLORS } from './napier-grid.js';

const SRC = 'ov-napier-land';
const SRC_ZONE = 'ov-napier-zone';
const SRC_PLOTS = 'ov-napier-plots';
const FILL = 'ov-napier-land-fill';
const LINE = 'ov-napier-land-line';
const ZONE_LINE = 'ov-napier-zone-line';
const PLOTS = 'ov-napier-plots-circle';
const EMPTY = { type: 'FeatureCollection', features: [] };
let cellPopup = null;

function ensureLayers() {
  const map = app.map;
  if (!map) return;
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: FILL, type: 'fill', source: SRC,
      layout: { visibility: app.visible._napierLand ? 'visible' : 'none' },
      paint: {
        'fill-color': ['coalesce', ['get', 'color'], CLASS_COLORS.grey],
        'fill-opacity': 0.45,
      },
    });
    map.addLayer({
      id: LINE, type: 'line', source: SRC,
      layout: { visibility: app.visible._napierLand ? 'visible' : 'none' },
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
      layout: { visibility: app.visible._napierLand ? 'visible' : 'none' },
      paint: {
        'line-color': '#0b8043',
        'line-width': 2.4,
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
}

const fmt = (v, d = 1) => (Number.isFinite(+v) ? (+v).toFixed(d) : '—');

export function setNapierLandVisible(on) {
  app.visible._napierLand = !!on;
  ensureLayers();
  const map = app.map;
  if (!map) return;
  const vis = on ? 'visible' : 'none';
  for (const id of [FILL, LINE, ZONE_LINE]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
  }
}

export function setNapierLandData(geojson, zoneGeoJSON) {
  ensureLayers();
  const map = app.map;
  if (!map) return;
  map.getSource(SRC)?.setData(geojson || EMPTY);
  map.getSource(SRC_ZONE)?.setData(zoneGeoJSON || EMPTY);
  if (app.visible._napierLand == null) setNapierLandVisible(true);
  else setNapierLandVisible(!!app.visible._napierLand);
}

/** Signed / imported farmer plots (Prompt C field data). */
export function setFieldPlotsData(geojson) {
  ensureLayers();
  app.map?.getSource(SRC_PLOTS)?.setData(geojson || EMPTY);
}

export function clearNapierLand() {
  const map = app.map;
  if (!map) return;
  map.getSource(SRC)?.setData(EMPTY);
  map.getSource(SRC_ZONE)?.setData(EMPTY);
  map.getSource(SRC_PLOTS)?.setData(EMPTY);
}
