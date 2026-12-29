/**
 * UI 9.4 — map modes, linked selection, phone sheet snaps, tab presets.
 * Golden CI must stay unchanged (this file only adds UI assertions).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TAB_PRESETS, presetForTab, applyTabPreset, getActiveMapTab, allowListFor } from '../src/map-tab-presets.js';
import { SITE_ROUTE_FORBIDDEN, SITE_TAB_ALLOW } from '../src/map-layer-registry.js';
import {
  selectMapFeature, clearMapSelection, selectFromPanelRow, getMapSelection, selectionKey,
} from '../src/map-selection.js';
import { buildAtlasUrl, parseAtlasState } from '../src/map-url-state.js';
import { SNAPS, SHEET_SNAP_NAMES } from '../src/ui/responsive-shell.js';
import { RESCORE_MS } from '../src/pin-compare.js';
import { napierHexFeatureCount, parkNapierHex, setNapierLandData } from '../src/napier-map.js';
import { MAP_MODE, getMapMode, enterSiteMode, enterExploreMode, siteModeNapierHexCount, applyRegistryVisibility } from '../src/map-modes.js';
import { bindNapierSite, setNapierSiteToggle, clearNapierSite } from '../src/napier-visibility.js';
import { app } from '../src/app.js';
import { decisionHTML, ledgerHTML } from '../src/ui/screens.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { evaluateSite } from '../src/assessment.js';
import { loadFixture } from './golden/load-fixture.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import fs from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const css = readFileSync(path.join(HERE, '../src/map-modes.css'), 'utf8');
const shellCss = readFileSync(path.join(HERE, '../src/ui/model884-responsive.css'), 'utf8');
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

test('UI 9.4 tab presets exist for Decision / Money / Napier / Insights / Checks', () => {
  assert.equal(presetForTab('decision').id, 'decision');
  assert.equal(TAB_PRESETS.decision.overlays.napierZone, false, 'Decision hides Napier zone until Supply / toggle');
  assert.equal(TAB_PRESETS.decision.overlays.napierLand, false, 'Decision hides Napier hex until user toggle');
  assert.equal(TAB_PRESETS.site.overlays.napierZone, false, 'Delivery hides procurement zone (Supply tab)');
  assert.equal(TAB_PRESETS.money.overlays.route, true);
  assert.equal(TAB_PRESETS.supply.overlays.napierZone, true);
  assert.equal(TAB_PRESETS.supply.overlays.napierLand, false, 'Napier land only via toggle');
  assert.equal(TAB_PRESETS.insights.overlays.cropMix, true);
  assert.equal(TAB_PRESETS.checks.overlays.homes, false);
  assert.equal(TAB_PRESETS.checks.overlays.substations, true);
});

test('UI 9.4 Site/Route allow-list hides statewide CNG/fuel/ipsv/napier/buffers', () => {
  const allow = allowListFor('site', 'money');
  assert.ok(allow.has('pipelines'));
  assert.equal(allow.has('ipsv'), false, 'statewide green T (ipsv) hidden — chosen route only via overlays');
  assert.ok(allow.has('_rings'));
  assert.ok(allow.has('ov-site-stations'));
  assert.ok(allow.has('ov-competitors'));
  assert.ok(allow.has('_napierZone'));
  for (const id of SITE_ROUTE_FORBIDDEN) {
    assert.equal(allow.has(id), false, `${id} must be hidden on Site/Route`);
  }
  assert.equal(SITE_TAB_ALLOW.money.includes('ov-homes'), false);
  assert.equal(allow.has('cng'), false);
  assert.equal(allow.has('_napierLand'), false);
  assert.equal(allow.has('substations'), false);
  assert.equal(allow.has('ov-focus-pts'), false, 'CNG focus halo/labels hidden on Route');
  assert.equal(allow.has('sources'), false, 'industry/feedstock dots hidden');
  assert.equal(allow.has('_opp'), false, 'pipeline buffer / opp surface hidden');
  // Delivery tab shares the quiet map (no statewide ipsv).
  const delivery = allowListFor('site', 'site');
  assert.equal(delivery.has('ipsv'), false);
  assert.ok(delivery.has('ov-site-stations'));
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
  bindNapierSite([80.249547, 16.883371]);
  setNapierSiteToggle(true);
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
  assert.equal(napierHexFeatureCount(), 2, 'hex on source when user toggled Napier land on');
  // Site-mode contract: hex not rendered (parked to 0).
  parkNapierHex();
  assert.equal(napierHexFeatureCount(), 0);
  clearNapierSite();
  enterSiteMode([80.249547, 16.883371], {});
  assert.equal(getMapMode(), MAP_MODE.site);
  assert.equal(siteModeNapierHexCount(), 0);
});

test('registry re-apply keeps Napier land on when the site toggle is on', () => {
  app.map = {
    getSource: () => ({ setData() {} }),
    getLayer: () => null,
    setLayoutProperty() {},
    setPaintProperty() {},
    setPadding() {},
    getZoom: () => 12.5,
    addSource() {},
    addLayer() {},
    on() {},
    getBounds: () => ({ contains: () => false }),
    getCenter: () => ({ lng: 80.25, lat: 16.88 }),
  };
  app.visible = { _napierLand: false, _napierZone: true };
  app.cfg = {};
  bindNapierSite([80.249547, 16.883371]);
  setNapierSiteToggle(true);
  applyRegistryVisibility(MAP_MODE.site, 'supply');
  assert.equal(app.visible._napierLand, true);
  applyRegistryVisibility(MAP_MODE.site, 'decision');
  assert.equal(app.visible._napierLand, true);
  clearNapierSite();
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

test('UI 9.4 pin drag rescore delay is 400 ms; panel width 420 / expanded 60vw', () => {
  assert.equal(RESCORE_MS, 400);
  assert.match(css, /--panel-w:\s*420px/);
  assert.match(css, /max-width:\s*min\(420px/);
  assert.match(css, /#panel\.expanded[\s\S]*60vw/);
  assert.doesNotMatch(css, /1000px/);
  assert.match(css, /panel-resize-handle/);
  assert.match(css, /pin-delta-chip/);
  assert.match(css, /drop-pin--ghost/);
  assert.match(css, /#explore-rail/);
});

test('UI 9.4 Evidence gauge is proofs attached / 11; source count on ledger footer', () => {
  const fix = loadFixture('A');
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', pinLandClass: fix.live.landcoverAtPin?.class, evidenceFactorProofs: {} },
    fix.live,
    fix.analysis,
    null,
    {},
  );
  const progress = { settled: 7, total: 11, complete: true, tasks: [], gaps: 1 };
  const vm = analysisViewModel(A, { place: fix.live.place, progress });
  assert.equal(vm.decision.evidence.attached, 0, 'Pin A has 0 proofs attached');
  assert.equal(vm.decision.evidence.total, 11);
  const html = decisionHTML(vm, A);
  assert.match(html, /data-feature="decision-gauge-evidence"/);
  assert.match(html, /0\/11/);
  assert.match(html, /proofs attached/);
  assert.doesNotMatch(html, /source checks settled/);
  const led = ledgerHTML(vm, A);
  assert.match(led, /data-feature="ledger-source-footer"/);
  assert.match(led, /Sources checked 7\/11/);
});
