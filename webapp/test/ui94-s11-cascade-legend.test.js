/**
 * UI 9.4-S1.1 — cascade reach ring (maxOneWayKm / detour) + live Napier radius legend.
 * Does not edit existing golden / UI 9.4 tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CASCADE_PRIORS_90 } from '../src/logistics/cascade.js';
import { DETOUR } from '../src/delivery-model.js';
import {
  cascadeReachStraightKm,
  cascadeReachLabel,
  routeShowsCascadeReach,
  napierProcurementRadiusKm,
  napierProcurementLabel,
  legendRows,
  MAP_MODE,
  enterSiteMode,
  enterExploreMode,
} from '../src/map-modes.js';
import { app } from '../src/app.js';
import { presetForTab } from '../src/map-tab-presets.js';

test('S1.1 cascade reach straight km = maxOneWayKm / detour (~74)', () => {
  const road = CASCADE_PRIORS_90.maxOneWayKm.value;
  assert.equal(road, 100, 'do not change maxOneWayKm prior');
  assert.equal(DETOUR.base, 1.35);
  const straight = cascadeReachStraightKm();
  assert.ok(Math.abs(straight - 100 / 1.35) < 1e-9);
  assert.ok(Math.abs(straight - 74.074074) < 0.01);
  const label = cascadeReachLabel(straight);
  assert.match(label, /Cascade delivery search reach ≈ 74/);
  assert.doesNotMatch(label, /\b100\b/, 'label uses detoured km, not road maxOneWayKm literal');
});

test('S1.1 cascade reach ring only for cascade / blend-* (not trunk)', () => {
  assert.equal(routeShowsCascadeReach('trunk'), false);
  assert.equal(routeShowsCascadeReach('cascade'), true);
  assert.equal(routeShowsCascadeReach('blend-trunk-k9'), true);
  assert.equal(routeShowsCascadeReach('blend-cascade-k3'), true);
});

test('S1.1 legend: trunk omits cascade reach; blend includes it', () => {
  app.visible = app.visible || {};
  enterExploreMode();
  // Force site mode for legendRows site branch.
  enterSiteMode([80.25, 16.88], { routeMode: 'trunk', frame: false });
  const trunkRows = legendRows(presetForTab('decision'), { routeMode: 'trunk', napierRadiusKm: 25 });
  const trunkText = trunkRows.map(r => r[0]).join('\n');
  assert.doesNotMatch(trunkText, /Cascade delivery search reach/);

  const blendRows = legendRows(presetForTab('decision'), { routeMode: 'blend-trunk-k9', napierRadiusKm: 25 });
  const blendText = blendRows.map(r => r[0]).join('\n');
  assert.match(blendText, /Cascade delivery search reach ≈ 74/);
});

test('S1.1 Napier procurement legend follows live I.radius (15 updates label)', () => {
  assert.equal(napierProcurementLabel(15), 'Napier procurement radius 15 km');
  app._lastAnalysis = { inputs: { radius: 15 } };
  assert.equal(napierProcurementRadiusKm(), 15);
  enterSiteMode([80.25, 16.88], {
    analysis: app._lastAnalysis,
    routeMode: 'trunk',
    frame: false,
  });
  const rows = legendRows(presetForTab('decision'), { routeMode: 'trunk' });
  const text = rows.map(r => r[0]).join('\n');
  assert.match(text, /Napier procurement radius 15 km/);
  assert.doesNotMatch(text, /Napier procurement radius 25 km/);
});
