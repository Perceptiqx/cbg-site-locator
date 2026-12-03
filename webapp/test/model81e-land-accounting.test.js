import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
import { evaluateSite } from '../src/assessment.js';
import { landAccount } from '../src/land-accounts.js';
import { GLOBALS } from '../src/config/model-config.js';

// Class areas in km2 within 15 km of the Penuganchiprolu pin (Esri / Impact Observatory 2025 land cover).
const A15 = { 10: 69.3, 30: 40.4, 40: 535.0, 50: 48.4, 60: 1.0, 70: 0, 80: 17.0, 90: 0 };
const radii = [10, 15, 20, 25, 50];
const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth: 8, t: '2026-11-25' }, last_year: { depth: 7.5 }, age_days: 4 }));
const landFor = scale => ({ byRadius: Object.fromEntries(radii.map(r => [r, Object.fromEntries(Object.entries(A15).map(([c, v]) => [c, v * (r / 15) ** 2 * scale]))])) });
const site = (land, model, raw = {}) => evaluateSite({ tpd: 15, scoringModel: model, ...raw }, { place: { state: 'Andhra Pradesh', district: 'NTR' }, land, gw: { stations: wells, category: { category: 'safe' } } }, { pt: [80.24, 16.88], score: 80, cng: { d: 4 }, mother: { d: 15 }, cgs: { d: 30 }, tapoff: { d: 5 }, cng50: 4, ga: { code: '5.06', residual_tpd: 13.92 } }, null, {});

test('land_accounting constant carries metadata and a low/base/high band', () => {
  const g = GLOBALS.land_accounting;
  for (const k of ['value', 'unit', 'source', 'status', 'asOf']) assert.ok(g[k] != null, k);
  for (const k of ['subpixelLoss', 'cultivatedShare']) assert.ok(g.value[k].pessimistic != null && g.value[k].optimistic != null && g.value[k].base != null);
});

test('observed land: only cultivated cropland is a candidate; built, water, trees and unused land are removed', () => {
  const a = landAccount(A15, 15, 0.05);
  assert.equal(a.observed, true);
  assert.equal(a.cropKm2, 535);
  assert.ok(Math.abs(a.groups.built - 48.4) < 1e-9 && Math.abs(a.groups.water - 17) < 1e-9 && Math.abs(a.groups.trees - 69.3) < 1e-9);
  assert.ok(Math.abs(a.groups.unused - 41.4) < 1e-9, 'rangeland plus bare ground');
  assert.ok(Math.abs(a.cultivatedKm2.base - 535 * 0.95 * 0.85) < 1e-9);
  assert.ok(Math.abs(a.interestedAcres.base - 535 * 0.95 * 0.85 * 247.10538 * 0.05) < 1e-6);
  assert.ok(a.interestedAcres.low < a.interestedAcres.base && a.interestedAcres.base < a.interestedAcres.high);
  assert.ok(Math.abs(a.excludedKm2 + a.cultivatedKm2.base - a.mappedKm2) < 1e-9, 'every mapped km2 is either removed or cultivated');
  const more = landAccount({ ...A15, 30: A15[30] * 5, 50: 200, 10: 300 }, 15, 0.05);
  assert.equal(more.interestedAcres.base, a.interestedAcres.base, 'more built, tree or rangeland area does not add candidate land');
});

test('unavailable land cover: a cropland prior with a wide band, flagged as unresolved', () => {
  const a = landAccount(null, 15, 0.05), b = landAccount(A15, 15, 0.05);
  assert.equal(a.observed, false);
  assert.ok(a.interestedAcres.base > 0, 'never blank');
  assert.ok(a.ratioHigh - a.ratioLow > b.ratioHigh - b.ratioLow, 'the prior band is wider than the observed band');
  assert.ok(/unresolved/.test(a.basis));
});

test('8.1 counts procurable acres from cultivated land; 7.3k keeps the class conversion', () => {
  const land = landFor(1);
  const old = site(land, '7.3k'), A = site(land, '8.1');
  const legacy = Object.entries(old.inputs.conv).reduce((s, [c, pct]) => s + (land.byRadius[old.inputs.radius][c] || 0) * 247.10538 * pct / 100, 0);
  assert.ok(Math.abs(old.estimate.potentialAcres - legacy) < 1e-6, '7.3k unchanged');
  assert.ok(A.estimate.potentialAcres < old.estimate.potentialAcres, 'unused rangeland is no longer counted');
  assert.ok(A.estimate.procurement.landAccounting.observed);
  assert.equal(old.estimate.procurement.landAccounting, null);
});

test('8.1 feedstock band comes from the land accounting and brackets the score', () => {
  const A = site(landFor(0.3), '8.1');
  const P = A.estimate.procurement.selected;
  assert.ok(P.landBand.low <= P.score && P.score <= P.landBand.high);
  assert.ok(P.low <= P.score && P.score <= P.high);
  const plentiful = site(landFor(1), '8.1').estimate.procurement.selected, hopeless = site(landFor(0.02), '8.1').estimate.procurement.selected;
  assert.ok(P.high - P.low > plentiful.high - plentiful.low, 'land uncertainty matters most when land roughly meets demand, not when it is plentiful');
  assert.ok(P.high - P.low > hopeless.high - hopeless.low, 'and not when land is hopelessly short');
});

test('unresolved band no longer collapses when land cover is unavailable (8.1); 7.3k unchanged', () => {
  const A = site(undefined, '8.1'), F = A.score.parts.feedstock;
  assert.ok(F.uhigh - F.ulow > 0.2, `band ${F.ulow}-${F.uhigh}`);
  assert.ok(F.unresolvedWeight > 0);
  assert.ok(F.ulow <= F.v && F.v <= F.uhigh);
  const old = site(undefined, '7.3k').score.parts.feedstock;
  assert.equal(old.ulow, old.uhigh, '7.3k keeps its zero-width band');
  const seen = site(landFor(1), '8.1').score.parts.feedstock;
  assert.equal(seen.unresolvedWeight, 0, 'observed land with every quantity known has nothing unresolved');
});

import { landAreaAt } from '../src/land-accounts.js';

test('a land ring the provider did not return is interpolated from its neighbours', () => {
  const rings = Object.fromEntries([10, 15, 25, 50].map(r => [r, Object.fromEntries(Object.entries(A15).map(([c, v]) => [c, v * (r / 15) ** 2]))]));
  const got = landAreaAt(rings, 20);
  assert.equal(got.source, 'interpolated');
  assert.deepEqual(got.from, [15, 25]);
  assert.ok(Math.abs(got.area[40] - A15[40] * (20 / 15) ** 2) < 1e-6, 'composition constant, so the interpolation reproduces the r2 law');
  assert.equal(landAreaAt(rings, 15).source, 'observed');
  assert.equal(landAreaAt(rings, 60).source, 'interpolated', 'beyond the outer ring the nearest ring is scaled by area');
  assert.equal(landAreaAt({}, 20), null);
  assert.equal(landAreaAt(undefined, 20), null);
});

test('8.1: a timed-out 20 km ring no longer caps the feedstock score or marks it unobserved; 7.3k unchanged', () => {
  const full = landFor(1), missing = { byRadius: { ...full.byRadius } };
  delete missing.byRadius[20];
  const a = site(full, '8.1'), b = site(missing, '8.1');
  assert.equal(b.estimate.procurement.selected.observed, true, 'interpolated rings are satellite-derived');
  assert.ok(b.estimate.procurement.selected.landEvidenceCap > 0.5, 'the 0.5 evidence cap applies only when land is truly unobserved');
  assert.ok(Math.abs(b.score.parts.feedstock.v - a.score.parts.feedstock.v) < 0.03, `feedstock ${b.score.parts.feedstock.v} vs ${a.score.parts.feedstock.v}`);
  assert.notEqual(b.score.parts.feedstock.status, 'unknown');
  const old = site(missing, '7.3k').estimate.procurement.selected;
  assert.equal(old.observed, false, '7.3k keeps its behaviour (flagged for sign-off)');
});
