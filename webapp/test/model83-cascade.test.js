import test from 'node:test';
import assert from 'node:assert/strict';
import { cascadeAllocation, buyerConcentration, synchroEligibility, transportPay } from '../src/delivery-model.js';
import { GAIL_SYNCHRO_CGD, GLOBALS } from '../src/config/model-config.js';

test('Phase 7: gail_synchro_cgd and concentration threshold in library', () => {
  assert.ok(GAIL_SYNCHRO_CGD.entities.length >= 3);
  assert.equal(GAIL_SYNCHRO_CGD.buyerConcentrationPct, 80);
  assert.equal(GAIL_SYNCHRO_CGD.excludeIneligible, false);
  assert.equal(GLOBALS.gail_synchro_cgd.status, 'estimated');
});

test('Phase 7: per-outlet pay equals band-weighted value; mean slab is labelled comparison', () => {
  const outlets = [
    { d: 20, type: 'cng', name: 'A', operator: 'Bhagyanagar Gas' },
    { d: 30, type: 'cng', name: 'B', operator: 'Bhagyanagar Gas' },
    { d: 45, type: 'cng', name: 'C', operator: 'Bhagyanagar Gas' },
    { d: 60, type: 'cng', name: 'D', operator: 'Megha City Gas', state: 'Telangana' },
  ];
  const a = cascadeAllocation(outlets, 4000, { detour: 1.35 });
  assert.equal(a.perOutletPay, true);
  const bandSum = a.bands.reduce((s, b) => s + b.share * b.inrPerKg, 0);
  assert.ok(Math.abs(a.transportPayKg - bandSum) < 1e-9);
  assert.equal(a.meanSlabPayKg, transportPay(a.weightedKm));
});

test('Phase 7: concentration note fires when one entity > 80%', () => {
  const rows = [
    { operator: 'Bhagyanagar Gas', kgDay: 9000 },
    { operator: 'Megha City Gas', kgDay: 1000 },
  ];
  const c = buyerConcentration(rows, 80);
  assert.ok(c.note);
  assert.match(c.note, /Bhagyanagar Gas/);
  assert.ok(c.top.share > 0.8);
});

test('Phase 7: ineligible outlet excluded when excludeIneligible flag is set', () => {
  const outlets = [
    { d: 10, type: 'cng', name: 'Far', operator: 'Unknown Gas Co', state: 'Maharashtra' },
    { d: 12, type: 'cng', name: 'BGL', operator: 'Bhagyanagar Gas', state: 'Andhra Pradesh' },
  ];
  // Mark unknown as ineligible via empty gaCodes mismatch — use entity with gaCodes that exclude plant GA.
  const a = cascadeAllocation(outlets, 1500, { detour: 1.35, plantGa: '5.06', plantState: 'Andhra Pradesh', excludeIneligible: true });
  // Unknown stays unverified (included); synchro BGL included.
  assert.ok(a.rows.some(r => r.name === 'BGL'));
  const elig = synchroEligibility({ operator: 'MNGL' }, '5.06', 'Andhra Pradesh');
  // MNGL is on the list but gaCodes empty → synchro; force ineligible by custom list
  const forced = cascadeAllocation(
    [{ d: 10, type: 'cng', name: 'X', operator: 'Alien CGD' }, { d: 11, type: 'cng', name: 'BGL', operator: 'Bhagyanagar Gas' }],
    1500,
    { detour: 1.35, plantGa: '5.06', excludeIneligible: true },
  );
  // Alien unverified → included; both may appear
  assert.ok(forced.rows.length >= 1);
  // Explicit ineligible via eligibility override path: empty operator skipped only when exclude and ineligible
  const meghaOnly = cascadeAllocation(
    [{ d: 10, type: 'cng', name: 'Megha', operator: 'Megha City Gas' }],
    1000,
    { detour: 1.35, plantGa: '5.06', plantState: 'Andhra Pradesh', excludeIneligible: true },
  );
  // Megha gaCodes ['9.68'] does not include 5.06 → ineligible when excludeIneligible
  assert.equal(meghaOnly.rows.length, 0);
  assert.equal(meghaOnly.ineligibleSkipped, 1);
  assert.equal(elig.eligibility, 'synchro');
});

test('Phase 7: under-construction plants counted in competition by default', () => {
  const outlets = [{ d: 5, type: 'cng', name: 'S1', operator: 'Bhagyanagar Gas', lon: 80.25, lat: 16.88 }];
  const plants = [
    { id: 'P1', name: 'UC', tpd: 15, status: 'under construction', lon: 80.26, lat: 16.89 },
    { id: 'P2', name: 'Op', tpd: 15, status: 'operational', lon: 80.24, lat: 16.87 },
  ];
  const withUC = cascadeAllocation(outlets, 2000, { detour: 1.35, competition: { plants, pin: [80.25, 16.88], utilisation: 1 } });
  assert.ok(withUC.competitorsConsidered >= 2, `expected UC+op, got ${withUC.competitorsConsidered}`);
});
