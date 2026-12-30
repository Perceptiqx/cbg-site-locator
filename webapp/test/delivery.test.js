// screening-7.1: multi-outlet cascade distances, route-specific pipeline options and the data-driven industry layer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cascadeAllocation, cascadeFleet, detourFactor, pipelineOption, OUTLET_ABSORPTION_KG_DAY } from '../src/delivery-model.js';
import { estimateSite } from '../src/estimation.js';
import { economics, delivery } from '../src/engine.js';
import { routeInputs, commonBasis, savedAssessment } from '../src/saved-assessments.js';
import { buildIndustryLayer, mergeFeatures, recordFeature, industryLegend } from '../src/industry-layer.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17 + i * .01, lon: 80 + i * .01, latest: { depth: 6 + i * .2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * .2 }, age_days: 4 }));
const live = { place: { state: 'Telangana', district: 'Khammam' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) }, gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } } };
const outlets = (ds, type = 'cng') => ds.map((d, i) => ({ d, type, name: `O${i}`, operator: 'CGD' }));

test('one outlet cannot absorb the plant: output is spread and the weighted distance reflects the spread', () => {
  const A = cascadeAllocation(outlets([2, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90]), 15000, { detour: 1 });
  assert.equal(A.outletsUsed, 15);
  assert.equal(A.allocatedKgDay, 15000);
  assert.ok(A.weightedKm > 40 && A.weightedKm < 60, 'not the 2 km nearest outlet');
  const exact = A.rows.reduce((s, r) => s + r.kgDay * r.roadKm, 0) / 15000;
  assert.ok(Math.abs(exact - A.weightedKm) < 1e-9);
});

test('a site with many nearby outlets beats one with a single very close outlet', () => {
  const nearOne = cascadeAllocation(outlets([3.6, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95]), 15000);
  const manyNear = cascadeAllocation(outlets([10.4, 12, 13, 15, 16, 18, 20, 22, 24, 25, 27, 29, 31, 33, 35]), 15000);
  assert.ok(manyNear.weightedKm < nearOne.weightedKm);
});

test('missing outlet capacity is a costed shortfall, never sold nearby', () => {
  const A = cascadeAllocation(outlets([5, 10]), 15000, { detour: 1 });
  assert.equal(A.allocatedKgDay, 2 * OUTLET_ABSORPTION_KG_DAY.cng.base);
  assert.ok(A.shortfallPct > 80);
  assert.ok(A.weightedKm > 10, 'unabsorbed volume is costed beyond the farthest outlet');
});

test('detour is calibrated from a routed distance and clamped', () => {
  assert.equal(detourFactor(13, 10), 1.3);
  assert.equal(detourFactor(50, 10), 2);
  assert.equal(detourFactor(null, 10), 1.35);
});

test('fleet scales with distance and trips', () => {
  const near = cascadeFleet({ dayKg: 15000, payloadKg: 480, oneWayKm: 15 }), far = cascadeFleet({ dayKg: 15000, payloadKg: 480, oneWayKm: 60 });
  assert.ok(far.vehicles > near.vehicles);
  assert.ok(Math.abs(near.trips - 15000 / 480) < 1e-9);
});

test('estimate uses the outlet list: more nearby outlets lower cascade cost', () => {
  const base = { pt: [80.4, 17], score: 70, cgs: { d: 20 }, tapoff: { d: 1.5 } };
  // Pin 100% utilisation so outlet count matches the historic absorption arithmetic (Phase 4 default is 88%).
  const a = estimateSite({ tpd: 15, utilisationPct: 100 }, live, { ...base, cng: { d: 3.6 }, cascadeOutlets: outlets([3.6, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95]) });
  const b = estimateSite({ tpd: 15, utilisationPct: 100 }, live, { ...base, cng: { d: 10.4 }, cascadeOutlets: outlets([10.4, 12, 13, 15, 16, 18, 20, 22, 24, 25, 27, 29, 31, 33, 35]) });
  assert.ok(b.inputs.roadKm < a.inputs.roadKm);
  assert.ok(delivery(b.inputs).cascade < delivery(a.inputs).cascade);
  assert.match(a.records.roadKm.method, /Volume-weighted/);
  assert.equal(b.inputs.cascadePlan.outletsUsed, 15);
  assert.ok(a.inputs.cascadePlan.shortfallPct > 0, 'outlets beyond 100 km road are not counted');
});

test('pipeline options are target-specific and distance-driven', () => {
  const near = pipelineOption('trunk', 1.49), far = pipelineOption('trunk', 10.34), cgd = pipelineOption('cgd', 20);
  assert.ok(far.km > near.km && far.km * far.rateLakhKm > near.km * near.rateLakhKm);
  assert.ok(near.skidLakh > cgd.skidLakh, 'trunk tap-off works cost more than a CGD tie-in');
  assert.ok(near.leadMonths >= 0 && cgd.leadMonths >= 0);
});

test('switching route on a common basis uses that route’s own distance and compression', () => {
  // Keep cascade (Model 8.x would otherwise auto-pick interim when a tap-off is in reach).
  const E = estimateSite({ tpd: 15, deliveryMode: 'cascade', manualOverrides: { deliveryMode: true } }, live, { pt: [80.4, 17], score: 70, cng: { d: 5 }, cgs: { d: 20 }, tapoff: { d: 1.5 }, cascadeOutlets: outlets([5, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34]) });
  const trunk = routeInputs(E.inputs, { deliveryMode: 'trunk' }), cgd = routeInputs(E.inputs, { deliveryMode: 'cgd' });
  assert.equal(E.inputs.deliveryMode, 'cascade');
  assert.equal(trunk.pipelineKm, E.inputs.pipelineOptions.trunk.km);
  assert.equal(cgd.pipelineKm, E.inputs.pipelineOptions.cgd.km);
  assert.ok(cgd.pipelineKm > trunk.pipelineKm);
  assert.ok(trunk.kwhPerKg < E.inputs.kwhPerKg, 'trunk pressure needs less compression than a 250 bar cascade');
  const manual = routeInputs({ ...E.inputs, pipelineKm: 7, manualOverrides: { ...E.inputs.manualOverrides, pipelineKm: true } }, { deliveryMode: 'trunk' });
  assert.equal(manual.pipelineKm, 7, 'a user-entered route is kept');
  const site = { inputs: E.inputs, snapshot: { inputs: E.inputs, assessedAt: new Date().toISOString(), estimation: { version: E.version }, economics: economics(E.inputs, { computeBreakEven: false }), score: 70 } };
  const res = commonBasis([savedAssessment(site)], { deliveryMode: 'trunk' });
  assert.equal(res.rows[0].routeBasis, 'route-specific');
  assert.equal(res.rows[0].pipelineKm, trunk.pipelineKm);
});

test('industry layer categories, legend and dedupe come from the records', () => {
  const local = { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [80.1, 16.9] }, properties: { id: 'src-1', kind: 'sugar_mill', name: 'KCP Sugars', operator: 'KCP', status: 'Operating' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [80.3, 16.95] }, properties: { id: 'src-2', kind: 'substation', name: '132 kV Substation Madhira' } },
  ] };
  const rec = (id, name, category, point, role = 'feedstock') => ({ id, name, point, statusKind: 'operating', sourceId: 'apiic', sourceUrl: 'https://x.test', profile: { category, role, residues: 'r' } });
  const fc = buildIndustryLayer(local, [rec('disclosures:1', 'KCP Sugars', 'sugar', [80.101, 16.901]), rec('apiic:2', 'Steel Rolling', 'thermal', [80.2, 16.8], 'buyer'), rec('apiic:3', 'Plot 7', 'other', [80.21, 16.81], 'unknown')]);
  assert.equal(fc.features.length, 4, 'same mill within 1.5 km is merged');
  const kcp = fc.features.find(f => f.properties.name === 'KCP Sugars').properties;
  assert.equal(kcp.operator, 'KCP'); assert.equal(kcp.category, 'Sugar processing');
  const legend = industryLegend(fc.features).map(([l]) => l);
  assert.ok(legend.some(l => l.startsWith('Industrial thermal user')) && legend.some(l => l.startsWith('Substation')) && legend.some(l => l.startsWith('Unclassified')));
  const added = mergeFeatures(fc.features, [recordFeature(rec('udyam:9', 'Rice Mill A', 'rice', [80.4, 17]), 'live')]);
  assert.equal(added.length, 5); assert.equal(added.at(-1).properties.origin, 'live');
  assert.equal(recordFeature({ ...rec('x', 'No point', 'sugar', null) }), null, 'unmapped records are not plotted');
});
