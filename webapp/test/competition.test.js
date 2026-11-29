// screening-7.3b B1: feedstock competition from registered CBG plants and dairy fodder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lensOverlap, feedMatch, statusWeight, competingT, autoPct, competitorPlants, feedCompetition } from '../src/competition.js';
import { estimateSite } from '../src/estimation.js';
import { procurementPlan } from '../src/procurement.js';
import { normaliseInputs, competingPct } from '../src/engine.js';
import { COMPETITION } from '../src/config/model-config.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17 + i * .01, lon: 80 + i * .01, latest: { depth: 6 + i * .2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * .2 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) }, gw: { stations: wells, category: { category: 'safe' } } };
const plant = (id, d, tpd, status, feedstock) => ({ f: { properties: { id, name: id, tpd, status, feedstock }, geometry: { coordinates: [80.2, 16.9] } }, d });
const site = plants75 => ({ pt: [80.243, 16.887], cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 1.5 }, plants75 });
const supply = E => E.procurement.selected.totalAvailableT;

test('lens overlap: full at d = 0, zero at d ≥ R1 + R2, partial between, nested circles', () => {
  assert.equal(lensOverlap(25, 25, 0), 1);
  assert.equal(lensOverlap(25, 25, 50), 0);
  assert.equal(lensOverlap(25, 25, 80), 0);
  const half = lensOverlap(25, 25, 25);
  assert.ok(half > 0.35 && half < 0.45, `${half}`);
  close(lensOverlap(25, 10, 5), 100 / 625);
  close(lensOverlap(10, 25, 5), 1);
});

test('feed match: matching text 1, stated other feed 0, missing or generic 0.5', () => {
  assert.equal(feedMatch('Napier grass', 'napier'), 1);
  assert.equal(feedMatch('AGR RES', 'napier'), 0);
  assert.equal(feedMatch('AGR RES', 'paddy_straw'), 1);
  assert.equal(feedMatch('CATTLE DUNG', 'napier'), 0);
  assert.equal(feedMatch('OTHERS', 'napier'), 0.5);
  assert.equal(feedMatch('MIXED', 'napier'), 0.5);
  assert.equal(feedMatch('', 'napier'), 0.5);
  assert.equal(feedMatch(undefined, 'napier'), 0.5);
  assert.equal(feedMatch('PRESS MUD', 'press_mud'), 1);
});

test('status weights: operational 1, under construction 0.7, planned 0.3', () => {
  assert.equal(statusWeight('operational'), 1);
  assert.equal(statusWeight('under construction'), 0.7);
  assert.equal(statusWeight('planned'), 0.3);
  assert.equal(statusWeight('something new'), COMPETITION.statusWeights.unknown);
});

test('competing tonnes = TPD × t/TPD × days × status × match × overlap', () => {
  const I = { napierRatio: 22, days: 330 }, plants = [{ id: 'A', tpd: 15, status: 'operational', feedstock: 'Napier', d: 10 }];
  close(competingT('napier', null, 25, plants, I), 15 * 22 * 330 * 1 * 1 * lensOverlap(25, 25, 10));
  const planned = competingT('napier', null, 25, [{ ...plants[0], status: 'planned' }], I);
  close(planned / competingT('napier', null, 25, plants, I), 0.3);
  assert.equal(competingT('napier', null, 25, [{ ...plants[0], feedstock: 'Cattle dung' }], I), 0, 'dung plant does not take Napier');
  assert.equal(competingT('napier', null, 25, plants, { ...I, ownPlantId: 'A' }), 0, 'own plant excluded');
});

test('automatic share is capped at 60% and unquantified supply stays unresolved', () => {
  assert.equal(autoPct(1e9, 1000), COMPETITION.maxCompetitionPct);
  assert.equal(autoPct(100, 1000), 10);
  assert.equal(autoPct(100, null), null);
  assert.equal(autoPct(0, null), 0);
});

test('own registration is excluded when selected', () => {
  const A = { plants75: [plant('OWN', 0, 12, 'planned', 'OTHERS'), plant('B', 5, 5, 'planned', 'OTHERS')] };
  assert.deepEqual(competitorPlants(A, 'OWN').map(p => p.id), ['B']);
});

test('an operational Napier plant at 10 km reduces Napier supply; a dung plant does not', () => {
  const none = estimateSite({ tpd: 15 }, live, site([]));
  const napier = estimateSite({ tpd: 15 }, live, site([plant('N', 10, 15, 'operational', 'Napier grass')]));
  const dung = estimateSite({ tpd: 15 }, live, site([plant('D', 10, 15, 'operational', 'Cattle dung')]));
  assert.equal(none.inputs.competingByFeed.napier, 0);
  assert.ok(napier.inputs.competingByFeed.napier > 0);
  assert.ok(supply(napier) < supply(none), `${supply(napier)} < ${supply(none)}`);
  close(supply(napier), supply(none) * (1 - napier.inputs.competingByFeed.napier / 100), 1);
  assert.equal(dung.inputs.competingByFeed.napier, 0);
  close(supply(dung), supply(none), 1e-6);
  const C = napier.competition.byFeed.napier;
  close(C.autoPct, Math.min(60, 100 * C.competingT / C.grossT), 0.01);
  assert.equal(napier.records.competingSupplyPct.value, Math.round(C.autoPct * 100) / 100);
});

test('a larger user competition value wins; a smaller one does not lower the automatic value', () => {
  const plants = [plant('N', 10, 15, 'operational', 'Napier grass')];
  const auto = estimateSite({ tpd: 15 }, live, site(plants)).inputs.competingByFeed.napier;
  const high = estimateSite({ tpd: 15, competingSupplyPct: 50, manualOverrides: { competingSupplyPct: true } }, live, site(plants));
  const low = estimateSite({ tpd: 15, competingSupplyPct: 1, manualOverrides: { competingSupplyPct: true } }, live, site(plants));
  assert.equal(high.inputs.competingByFeed.napier, 50);
  assert.equal(low.inputs.competingByFeed.napier, auto);
});

test('per-feed allocation falls back to the global input', () => {
  const I = normaliseInputs({ competingSupplyPct: 12, competingByFeed: { napier: 30 } });
  assert.equal(competingPct(I, 'napier'), 30);
  assert.equal(competingPct(I, 'paddy_straw'), 12);
});

test('feedCompetition lists only overlapping plants, nearest first', () => {
  const I = { mix: { napier: 100 }, radius: 25, days: 330, napierRatio: 22 };
  const R = feedCompetition(I, null, [{ id: 'far', tpd: 10, status: 'operational', feedstock: 'OTHERS', d: 60 }, { id: 'near', tpd: 10, status: 'planned', feedstock: 'OTHERS', d: 20 }], { napier: 1e6 });
  assert.deepEqual(R.plants.map(p => p.id), ['near']);
});

test('dairy density reduces Napier switching; not entered leaves it unchanged', () => {
  const base = procurementPlan({ tpd: 15 }, live, { pt: [80.2, 16.9] });
  const dairy = procurementPlan({ tpd: 15, dairyDensityPerKm2: 100 }, live, { pt: [80.2, 16.9] });
  const dense = procurementPlan({ tpd: 15, dairyDensityPerKm2: 1000 }, live, { pt: [80.2, 16.9] });
  assert.equal(base.dairyFactor, 1);
  close(dairy.dairyFactor, 0.75);
  close(dense.dairyFactor, 0.6);
  close(dairy.selected.totalAvailableT / base.selected.totalAvailableT, 0.75, 1e-6);
  const E = estimateSite({ tpd: 15 }, live, site([]));
  assert.equal(E.records.dairyDensityPerKm2.value, 0);
});
