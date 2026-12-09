import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS, HABITATION_SETBACK } from '../src/config/model-config.js';
import { habitationDistance, setbackGate } from '../src/habitation.js';
import { siteScore, decide, constraints } from '../src/sitescore.js';
import { DEFAULTS } from '../src/engine.js';

test('Phase 6: habitation_setback lives in the library', () => {
  assert.equal(HABITATION_SETBACK.km, 1.5);
  assert.equal(HABITATION_SETBACK.regulatoryKm, null);
  assert.equal(GLOBALS.habitation_setback.status, 'user-judgement');
  assert.equal(DEFAULTS.setbackKm, 1.5);
});

test('Phase 6: distance prefers building, then residential, then place', () => {
  const pt = [80.25, 16.88];
  const b = habitationDistance(pt, { buildings: { nearest: [{ lon: 80.251, lat: 16.881, areaM2: 400 }] } });
  assert.equal(b.basis, 'building');
  assert.ok(b.km < 0.2);
  const r = habitationDistance(pt, { osm: { residential: [{ d: 0.8, name: 'Res' }], villages: [{ d: 1.2, name: 'Vill', kind: 'village' }] } });
  assert.equal(r.basis, 'residential');
  assert.equal(r.km, 0.8);
  const p = habitationDistance(pt, { osm: { villages: [{ d: 1.2, name: 'Vill', kind: 'village' }], parts: { places: { ok: true } } } });
  assert.equal(p.basis, 'place');
  assert.equal(p.km, 1.2);
});

test('Phase 6: with regulatoryKm null, 1.20 km is review not fail', () => {
  const g = setbackGate({ km: 1.2, basis: 'place', name: 'X' }, { km: 1.5, regulatoryKm: null });
  assert.equal(g.status, 'review');
  assert.equal(g.ok, null);
  assert.equal(g.severity, 'material');
  assert.match(g.text, /judgement/);
  const base = { analysis: { score: 80 }, tpd: 15, needAcres: 1000, napierAble25: 5000, waterM3Day: 150, waterSupplyM3Day: 150, powerOptions: [{ d: 1, voltageKv: 11, suitable: true }], evidence: {}, villageKm: 1.2, setbackKm: 1.5, habitation: { km: 1.2, basis: 'place' }, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water', drainDistanceKm: 1.5 } };
  const S = siteScore(base);
  const gate = S.gates.find(x => x.kind === 'setback');
  assert.equal(gate.status, 'review');
  assert.ok(constraints(S, base).some(c => c.kind === 'setback' && c.severity === 'material'));
  assert.notEqual(decide(S, base).title, 'Constraint to resolve'); // review alone is not a critical fail
});

test('Phase 6: below regulatoryKm is critical fail', () => {
  const g = setbackGate({ km: 1.0, basis: 'building' }, { km: 1.5, regulatoryKm: 1.2 });
  assert.equal(g.status, 'fail');
  assert.equal(g.ok, false);
  assert.equal(g.severity, 'critical');
});

test('Phase 6: unknown distance is pending', () => {
  const g = setbackGate({ km: null, basis: null });
  assert.equal(g.status, 'pending');
  assert.equal(g.ok, null);
});
