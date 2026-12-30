import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS, HABITATION_SETBACK } from '../src/config/model-config.js';
import { habitationDistance, setbackGate } from '../src/habitation.js';
import { siteScore, decide, constraints } from '../src/sitescore.js';
import { DEFAULTS } from '../src/engine.js';

test('Phase 6 / Model 9.0: habitation_setback CPCB fail line in the library', () => {
  assert.equal(HABITATION_SETBACK.km, 1.5);
  assert.equal(HABITATION_SETBACK.regulatoryKm, 0.3);
  assert.equal(HABITATION_SETBACK.watercourseKm, 0.1);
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

test('Model 9.0: 1.20 km is advisory pass (not fail); CPCB dwelling fail is 300 m', () => {
  const g = setbackGate({ km: 1.2, basis: 'place', name: 'X' }, HABITATION_SETBACK);
  assert.equal(g.status, 'pass');
  assert.equal(g.ok, true);
  assert.equal(g.advisory, true);
  assert.match(g.text, /Advisory|advisory|1\.5/);
  const base = { analysis: { score: 80 }, tpd: 15, needAcres: 1000, napierAble25: 5000, waterM3Day: 150, waterSupplyM3Day: 150, powerOptions: [{ d: 1, voltageKv: 11, suitable: true }], evidence: {}, villageKm: 1.2, setbackKm: 1.5, habitation: { km: 1.2, basis: 'place' }, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water', drainDistanceKm: 1.5 }, osm: { roads: [{ d: 0.5, class: 'primary' }], parts: { roads: { ok: true } } }, pinLandClass: 40 };
  const S = siteScore(base);
  const gate = S.gates.find(x => x.kind === 'setback');
  assert.equal(gate, undefined); // not part of the site score
  assert.notEqual(decide(S, base).feasibility?.outcome, 'Not feasible');
});

test('Model 9.0: below CPCB 300 m dwelling is critical fail', () => {
  const g = setbackGate({ km: 0.2, basis: 'building' }, HABITATION_SETBACK);
  assert.equal(g.status, 'fail');
  assert.equal(g.ok, false);
  assert.equal(g.severity, 'critical');
});

test('Model 9.0.2: place node alone within 300 m is amber, not fail', () => {
  const g = setbackGate({ km: 0.15, basis: 'place', name: 'Guntur' }, HABITATION_SETBACK);
  assert.equal(g.status, 'review');
  assert.equal(g.ok, null);
  assert.match(g.text, /settlement marker nearby - check on the ground/);
  const openLegacy = setbackGate({ km: 0.15, basis: 'open_buildings' }, HABITATION_SETBACK);
  assert.equal(openLegacy.status, 'fail');
  const loaderReview = setbackGate(
    { km: 0.1, basis: 'open_buildings' },
    HABITATION_SETBACK,
    null,
    { buildings: { setback: { status: 'review', km: 0.1, text: 'Building mapped at 100 m.' } } },
  );
  assert.equal(loaderReview.status, 'review');
});

test('Phase 6: unknown distance is pending', () => {
  const g = setbackGate({ km: null, basis: null });
  assert.equal(g.status, 'pending');
  assert.equal(g.ok, null);
});
