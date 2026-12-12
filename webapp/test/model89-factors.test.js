/**
 * Model 8.9 — LFOM land factor + competition to 100 km.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { lfomBalance, biogasDensityKgNm3 } from '../src/lfom.js';
import {
  napierFeedOverlap, distanceWeight, statusWeight, competingT, feedCompetition,
  competitorPlants, ownProjectSet, plantRows,
} from '../src/competition.js';
import { estimateSite } from '../src/estimation.js';
import { evaluateSite } from '../src/assessment.js';
import { feedstockFactors85, SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { MODEL_85_VERSION } from '../src/config/scoring-mode.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { MODEL_LABEL } from '../src/build-info.js';
import { analysisViewModel, todoItems } from '../src/ui/view-model.js';
import { OWN_PROJECT_IDS, COMPETITION_RADIUS_KM } from '../src/config/model-config.js';
import { km } from '../src/lib/geo.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = JSON.parse(readFileSync(path.join(HERE, 'golden.json'), 'utf8'));
const PLANTS = JSON.parse(readFileSync(path.join(HERE, '../public/data/plants.geojson'), 'utf8'));

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const wells = (depth = 8, n = 8) => ({
  stations: Array.from({ length: n }, (_, i) => ({
    name: `W${i}`, d: i + 1, lat: 16.9, lon: 80.3,
    latest: { depth, t: '2026-11-25' }, deepest: { depth: depth + 2 }, dry_est: depth + 1,
    monthly: Array.from({ length: 8 }, () => ({ depth })),
    last_year: { depth: depth - 0.5 }, age_days: 4,
  })),
  category: { category: 'safe' },
});

function liveFor(pin, crop = 0.55) {
  return {
    place: { state: pin.state, district: pin.district },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * crop }])), source: 'fixture' },
    gw: wells(),
    osm: { roads: [{ d: 0.6, class: 'primary', highway: 'primary' }], parts: { roads: { ok: true }, places: { ok: true }, power: { ok: true } }, lines: [{ d: 3, voltage_kv: 33, name: 'L33', kind: 'line' }], substations: [{ d: 3, voltage_kv: 33, name: 'SS33', kind: 'substation' }], residential: [] },
    flood: { occurrencePct: 0, hand: 12, drainDistanceKm: 2 },
    landcoverAtPin: { class: 40, label: 'cropland' },
    habitation: [],
  };
}

function cascadeNear(pt, maxKm = 100) {
  return PLANTS.features.map(f => {
    const c = f.geometry.coordinates;
    const d = +km(pt, c).toFixed(2);
    return { id: f.properties.id, name: f.properties.name, tpd: +f.properties.tpd || 0, status: f.properties.status, feedstock: f.properties.feedstock, lon: c[0], lat: c[1], d };
  }).filter(p => p.d <= maxKm);
}

function analysisFor(pin, id) {
  const pt = [pin.lon, pin.lat];
  const cascadePlants = cascadeNear(pt);
  const plants75 = cascadePlants.filter(p => p.d <= 75).map(p => ({
    f: { properties: { id: p.id, name: p.name, tpd: p.tpd, status: p.status, feedstock: p.feedstock }, geometry: { coordinates: [p.lon, p.lat] } },
    d: p.d,
  }));
  return {
    pt,
    tapoff: { d: GOLDEN.tapKm[id], f: { properties: { status: 'operational', name: `${id}-tap`, id: `${id}-ip`, tapoff: true } } },
    cgs: { d: 40 }, cng: { d: 12 }, mother: { d: 18 }, cng50: 4,
    ga: { code: /telangana/i.test(pin.state) ? '9.68' : '5.06', residual_tpd: 20 },
    cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 12 + i * 6, type: 'cng', name: `O${i}`, absorptionKgDay: 900 })),
    habitation: { km: 2.1, basis: 'place' },
    plants75, cascadePlants,
  };
}

test('8.9 version labels', () => {
  assert.equal(MODEL_LABEL, '9.1.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.1.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.1.1');
  assert.equal(MODEL_85_VERSION, '9.1.1');
  assert.equal(COMPETITION_RADIUS_KM, 100);
  assert.deepEqual(OWN_PROJECT_IDS, ['P-HAPL-TS-0001']);
});

test('LFOM mass balance closes: feed = biogas + solid + liquid within 0.5%', () => {
  const I = { tpd: 15, mix: { napier: 100 }, napierRatio: 28.6, biogasCh4Pct: 55, days: 330, utilisationPct: 90, conv: { 40: 5 } };
  const live = liveFor(GOLDEN.pins.A);
  const L = lfomBalance(I, live);
  const sum = L.biogasTDay + L.solidFomTDay + L.liquidTDay;
  const err = Math.abs(sum - L.feedTDay) / L.feedTDay;
  assert.ok(err < 0.005, `mass balance err ${err}`);
  close(L.landNeededAcres, L.surplusM3Yr / 2.5 * 2.471, 1e-6);
  assert.ok(L.share25 > 0.10 && L.share25 < 0.35, `share25 ${L.share25}`);
});

test('Pin A LFOM share stored in golden and land acres exact', () => {
  const pin = GOLDEN.pins.A;
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, liveFor(pin), analysisFor(pin, 'A'));
  const L = A.estimate.lfom;
  assert.ok(L, 'lfom present');
  close(L.landNeededAcres, L.surplusM3Yr / 2.5 * 2.471, 1e-6);
  const exp = GOLDEN.expected.A.lfomShare25;
  assert.ok(Number.isFinite(exp), 'golden lfomShare25 required');
  assert.ok(Math.abs(L.share25 - exp) <= Math.max(Math.abs(exp) * 0.02, 0.002), `share25 ${L.share25} vs ${exp}`);
  const fac = A.score.parts.feedstock.factors.find(f => f.label === 'Liquid manure land');
  assert.ok(fac && fac.known !== false);
  assert.equal(fac.weight, 15);
});

test('Competition: Harivi excluded by default; toggle changes pct; dung 0; 100 km 0', () => {
  assert.ok(ownProjectSet({}).has('P-HAPL-TS-0001'));
  const pin = GOLDEN.pins.A;
  const an = analysisFor(pin, 'A');
  const plants = competitorPlants(an);
  assert.ok(plants.some(p => p.id === 'P-HAPL-TS-0001'), 'Harivi listed within 100 km');
  const I = { mix: { napier: 100 }, radius: 25, days: 330, napierRatio: 28.6 };
  const rows = plantRows('napier', an.pt, 25, plants, I);
  const harivi = rows.find(r => r.id === 'P-HAPL-TS-0001');
  assert.ok(harivi.excluded);
  assert.equal(harivi.tonnes, 0);

  const dung = competingT('napier', an.pt, 25, [{ id: 'D', tpd: 20, status: 'operational', feedstock: 'Cattle dung', d: 10 }], I);
  assert.equal(dung, 0);

  const far = competingT('napier', an.pt, 25, [{ id: 'F', tpd: 20, status: 'operational', feedstock: 'Napier', d: 100 }], I);
  assert.equal(far, 0);
  assert.equal(distanceWeight(100), 0);
  assert.equal(distanceWeight(0), 1);

  const E0 = estimateSite({ tpd: 15 }, liveFor(pin), an);
  const pct0 = E0.inputs.competingByFeed.napier;
  assert.ok(Number.isFinite(pct0));
  // Re-include Harivi → competing % rises.
  const E1 = estimateSite({ tpd: 15, ownProjectIncludeIds: ['P-HAPL-TS-0001'] }, liveFor(pin), an);
  assert.ok(E1.inputs.competingByFeed.napier > pct0, `${E1.inputs.competingByFeed.napier} > ${pct0}`);
});

test('Napier feed overlap weights', () => {
  assert.equal(napierFeedOverlap('Napier grass'), 1);
  assert.equal(napierFeedOverlap('AGR RES'), 0.3);
  assert.equal(napierFeedOverlap('OTHERS'), 0.5);
  assert.equal(napierFeedOverlap('MIXED'), 0.5);
  assert.equal(napierFeedOverlap('Cattle dung'), 0);
  assert.equal(napierFeedOverlap('PRESS MUD'), 0);
  assert.equal(napierFeedOverlap('IND EFFL'), 0);
  assert.equal(statusWeight('unknown'), 0.5);
  assert.equal(statusWeight('operational'), 1);
});

test('No not-yet-known competition on Pin A, Shaligouraram, Korutla', () => {
  for (const id of ['A', 'Shaligouraram', 'Korutla']) {
    const pin = GOLDEN.pins[id];
    const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: id === 'Korutla' ? 50 : 40, plantState: /telangana/i.test(pin.state) ? 'TG' : 'AP' }, liveFor(pin, id === 'Korutla' ? 0.4 : 0.55), analysisFor(pin, id));
    const fac = A.score.parts.feedstock.factors.find(f => /Competition/i.test(f.label));
    assert.ok(fac, `${id} competition factor`);
    assert.notEqual(fac.known, false, `${id} competition must be known`);
    const vm = analysisViewModel(A, {});
    const labels = vm.site.grass.factorBars.map(f => f.label).join(' ');
    assert.doesNotMatch(labels, /Competition \(not yet known\)/i, `${id}: ${labels}`);
  }
});

test('Feedstock weights include liquid manure 15% and sum to 100', () => {
  const pin = GOLDEN.pins.A;
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, liveFor(pin), analysisFor(pin, 'A'));
  const factors = A.score.parts.feedstock.factors;
  const w = factors.reduce((s, f) => s + f.weight, 0);
  close(w, 100, 0.05);
  assert.equal(factors.find(f => f.label === 'Liquid manure land').weight, 15);
});

test('LFOM Watch/Problem adds SITE to-do', () => {
  // Force a high share by shrinking cultivated land (tiny crop fraction).
  const pin = GOLDEN.pins.A;
  const live = liveFor(pin, 0.02);
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, live, analysisFor(pin, 'A'));
  assert.ok(A.estimate.lfom.share25 >= 0.30, `share ${A.estimate.lfom.share25}`);
  const todos = todoItems(A, { includeDone: true });
  assert.ok(todos.some(t => t.id === 'verify:lfom' && t.type === 'SITE'), JSON.stringify(todos.map(t => t.id)));
});

test('biogas density at 55% CH4', () => {
  close(biogasDensityKgNm3(0.55), 0.55 * 0.717 + 0.45 * 1.977, 1e-9);
});
