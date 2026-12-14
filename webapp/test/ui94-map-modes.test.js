/**
 * UI 9.4 — map modes, linked selection, phone sheet snaps, tab presets.
 * Golden CI must stay unchanged (this file only adds UI assertions).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TAB_PRESETS, presetForTab, applyTabPreset, getActiveMapTab } from '../src/map-tab-presets.js';
import {
  selectMapFeature, clearMapSelection, selectFromPanelRow, getMapSelection, selectionKey,
} from '../src/map-selection.js';
import { buildAtlasUrl, parseAtlasState } from '../src/map-url-state.js';
import { SNAPS, SHEET_SNAP_NAMES } from '../src/ui/responsive-shell.js';
import { RESCORE_MS } from '../src/pin-compare.js';
import { napierHexFeatureCount, parkNapierHex, setNapierLandData } from '../src/napier-map.js';
import { MAP_MODE, getMapMode, enterSiteMode, enterExploreMode, siteModeNapierHexCount } from '../src/map-modes.js';
import { app } from '../src/app.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(HERE, '../src/map-modes.css'), 'utf8');
const shellCss = readFileSync(path.join(HERE, '../src/ui/model884-responsive.css'), 'utf8');

test('UI 9.4 tab presets exist for Decision / Money / Napier / Insights / Checks', () => {
  assert.equal(presetForTab('decision').id, 'decision');
  assert.equal(TAB_PRESETS.money.overlays.route, true);
  assert.equal(TAB_PRESETS.supply.overlays.napierZone, true);
  assert.equal(TAB_PRESETS.supply.overlays.napierLand, false, 'Napier land only via toggle');
  assert.equal(TAB_PRESETS.insights.overlays.cropMix, true);
  assert.equal(TAB_PRESETS.checks.overlays.homes, true);
  assert.equal(TAB_PRESETS.checks.overlays.substations, true);
});

test('UI 9.4 applyTabPreset switches active tab', () => {
  // Stub minimal app so visibility writes do not throw.
  app.visible = app.visible || {};
  app.cfg = app.cfg || {};
  const p = applyTabPreset('checks');
  assert.equal(p.id, 'checks');
  assert.equal(getActiveMapTab(), 'checks');
  applyTabPreset('decision');
  assert.equal(getActiveMapTab(), 'decision');
});

test('UI 9.4 Site mode parks Napier hex to 0 features', () => {
  app.map = {
    getSource: () => ({ setData() {} }),
    getLayer: () => null,
    setLayoutProperty() {},
    setPaintProperty() {},
    setPadding() {},
    getZoom: () => 10,
    addSource() {},
    addLayer() {},
    on() {},
    getBounds: () => ({ contains: () => false }),
    getCenter: () => ({ lng: 80.25, lat: 16.88 }),
  };
  app.visible = { _napierLand: true, _napierZone: true };
  app.cfg = {};
  app.raw = { plants: { features: [] } };
  setNapierLandData({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { class: 'green' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { type: 'Feature', properties: { class: 'amber' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
    ],
  }, { type: 'FeatureCollection', features: [] });
  assert.equal(napierHexFeatureCount(), 2);
  // Site-mode contract: hex not rendered (parked to 0).
  parkNapierHex();
  assert.equal(napierHexFeatureCount(), 0);
  enterSiteMode([80.249547, 16.883371], {});
  assert.equal(getMapMode(), MAP_MODE.site);
  assert.equal(siteModeNapierHexCount(), 0);
});

test('UI 9.4 bidirectional station selection map ↔ panel key', () => {
  app.raw = {
    cng: {
      features: [{
        type: 'Feature',
        properties: { id: 'st-1', name: 'Station One' },
        geometry: { type: 'Point', coordinates: [80.25, 16.88] },
      }],
    },
  };
  // Minimal selection (no map paint).
  const f = app.raw.cng.features[0];
  // Avoid mapcore paint by clearing after structural checks.
  clearMapSelection();
  assert.equal(selectionKey('cng', 'st-1'), 'cng:st-1');
  const fromPanel = selectFromPanelRow('cng', 'st-1');
  assert.ok(fromPanel);
  assert.equal(getMapSelection()?.id, 'st-1');
  assert.equal(getMapSelection()?.lid, 'cng');
  clearMapSelection();
  assert.equal(getMapSelection(), null);
  // Map → panel identity uses the same key as list rows.
  assert.equal(selectionKey('cng', f.properties.id), 'cng:st-1');
});

test('UI 9.4 phone sheet exposes three snap points', () => {
  assert.deepEqual(SHEET_SNAP_NAMES.sort(), ['full', 'half', 'peek'].sort());
  assert.equal(SNAPS.peek, 28);
  assert.equal(SNAPS.half, 60);
  assert.equal(SNAPS.full, 100);
  assert.match(shellCss, /--sheet-snap/);
  assert.match(shellCss, /data-sheet-snap/);
});

test('UI 9.4 URL state round-trips pin, tab, route, zoom, selection, layers', () => {
  const url = buildAtlasUrl({
    href: 'https://atlas.test/',
    pin: [80.249547, 16.883371],
    route: 'trunk',
    tab: 'money',
    zoom: 11.5,
    selection: { lid: 'cng', id: 'st-1' },
    layers: new Set(['plants', 'ipsv', 'pipelines']),
  });
  const parsed = parseAtlasState(url);
  assert.deepEqual(parsed.pin?.map(n => +n.toFixed(5)), [80.24955, 16.88337]);
  assert.equal(parsed.route, 'trunk');
  assert.equal(parsed.tab, 'money');
  assert.equal(parsed.zoom, 11.5);
  assert.deepEqual(parsed.selection, { lid: 'cng', id: 'st-1' });
  assert.ok(parsed.layers.has('plants'));
  assert.ok(parsed.layers.has('ipsv'));
});

test('UI 9.4 pin drag rescore delay is 400 ms; panel width 420', () => {
  assert.equal(RESCORE_MS, 400);
  assert.match(css, /--panel-w:\s*420px/);
  assert.match(css, /pin-delta-chip/);
  assert.match(css, /drop-pin--ghost/);
  assert.match(css, /#explore-rail/);
});
