// screening-7.0 regression tests: load model, cost buckets, connection rules, tariffs, water,
// unresolved evidence, sensitivity, constraints, saved-site compatibility and data.gov.in handling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { processLoad, compressionKwhKg, nextTransformerKva } from '../src/power-load.js';
import { powerCandidates, connectionOptions, tariffFor } from '../src/power-model.js';
import { normaliseInputs, economics } from '../src/engine.js';
import { estimateSite, waterAssessment, ESTIMATION_VERSION } from '../src/estimation.js';
import { activeModelVersion } from '../src/config/scoring-mode.js';
import { evaluateSite } from '../src/assessment.js';
import { savedAssessment, comparisonStatus, commonBasis } from '../src/saved-assessments.js';
import { briefMarkdown, nextActions } from '../src/summary-ui.js';
import { fetchDataset, fetchPage, checkDataGov, _test as dg } from '../api/_lib/datagov.js';
import { datagovGET } from '../api/industries.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17 + i * .01, lon: 80 + i * .01, latest: { depth: 6 + i * .2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * .2 }, age_days: 4 }));
const live = { place: { state: 'Telangana', district: 'Khammam' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) }, gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } }, osm: { substations: [{ name: '33/11 kV SS', kind: 'substation', d: 2.1, voltages_kv: [33, 11] }], lines: [{ name: '11 kV feeder', kind: 'line', d: .8, voltage_kv: 11 }] } };
const analysis = { pt: [80.4, 17], score: 80, cng: { d: 10 }, mother: { d: 15 }, cgs: { d: 18 }, tapoff: { d: 3 }, cng50: 4 };

test('compression is counted once and follows delivery pressure', () => {
  assert.ok(compressionKwhKg(250) > compressionKwhKg(70) && compressionKwhKg(70) > compressionKwhKg(26));
  const cascade = processLoad(normaliseInputs({ tpd: 15, deliveryMode: 'cascade' })), cgd = processLoad(normaliseInputs({ tpd: 15, deliveryMode: 'cgd' }));
  assert.equal(cascade.components.filter(c => c.id === 'compression').length, 1);
  assert.ok(cascade.kwhKg > cgd.kwhKg);
  const E = estimateSite({ tpd: 15, scoringModel: '8.5', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true } }, live, analysis);
  assert.equal(E.inputs.compressionKwhKg, 0, 'delivery cost must not add a second compression load');
  assert.ok(E.inputs.kwhPerKg > 0 && E.load.kwhKg > 0);
  assert.ok(Math.abs(cascade.components.reduce((s, c) => s + c.kwhKg, 0) - cascade.kwhKg) < 1e-9, 'components sum to the total');
});

test('kVA follows average kW, load factor and power factor; overrides scale components', () => {
  const L = processLoad(normaliseInputs({ tpd: 15, loadFactor: .7, powerFactor: .9 }));
  assert.ok(Math.abs(L.averageKw - L.kwhDay / 24) < 1e-9);
  assert.ok(Math.abs(L.kva - L.kwhDay / 24 / .7 / .9) < 1e-6);
  assert.ok(L.transformerKva >= L.kva && L.transformerKva === nextTransformerKva(L.kva));
  const O = processLoad(normaliseInputs({ tpd: 15, kwhPerKg: 1.5, manualOverrides: { kwhPerKg: true } }));
  assert.ok(O.scaledToOverride && Math.abs(O.kwhKg - 1.5) < 1e-9);
  assert.ok(Math.abs(O.components.reduce((s, c) => s + c.kwhKg, 0) - 1.5) < 1e-9);
});

test('cost buckets reconcile to the full delivered cost', () => {
  for (const mode of ['cascade', 'cgd', 'trunk']) {
    const A = evaluateSite({ tpd: 15, scoringModel: '8.5', deliveryMode: mode, manualOverrides: { deliveryMode: true } }, live, analysis);
    const C = A.economics, sum = C.cashOperatingKg + C.financingKg + C.capitalKg;
    assert.ok(Math.abs(sum - C.costKg) < 1e-6, `${mode}: ${sum} vs ${C.costKg}`);
    assert.ok(C.breakdown.cash.powerEnergy > 0 && C.breakdown.cash.powerDemand > 0);
  }
});

test('verified voltage rules: Telangana prescribes 11 kV up to 1,500 kVA and 33 kV above, with a conditional exclusive 11 kV feeder', () => {
  const c = powerCandidates(live);
  const small = connectionOptions(c, 1160, 'Telangana');
  assert.ok(small.rows.every(r => r.kv === 11)); assert.equal(small.rule.kv, 11);
  const big = connectionOptions(c, 2000, 'Telangana');
  assert.equal(big.selected.kv, 33);
  assert.ok(big.rows.some(r => r.kv === 11 && r.assetType === 'substation' && !r.primary));
  assert.ok(!big.rows.some(r => r.kv === 11 && r.assetType === 'line'), 'line taps cannot provide an exclusive feeder');
  const ap = connectionOptions(c, 2000, 'Andhra Pradesh');
  assert.equal(ap.rule.kv, 33); assert.ok(ap.rows.every(r => r.kv === 33) || ap.rows.some(r => r.kv === 33));
  const unknown = connectionOptions(c, 1160, '');
  assert.equal(unknown.rule, null); assert.ok(unknown.rows.some(r => r.kv === 33) && unknown.rows.some(r => r.kv === 11));
});

test('cross-border assets are excluded and factories are never connection points', () => {
  const c = powerCandidates({ place: { state: 'Telangana' }, osm: { lines: [{ name: 'AP feeder', kind: 'line', d: .5, voltage_kv: 11, operator: 'APSPDCL' }], industries: [{ name: 'Mill', d: .1 }] } });
  assert.equal(c.eligible.length, 0); assert.equal(c.crossBorder.length, 1);
});

test('tariffs: Telangana HT-I(A) is verified and converted from kVAh; AP energy stays a planning rate with verified demand', () => {
  const tg = tariffFor('Telangana', 11);
  assert.equal(tg.energy, 7.65); assert.equal(tg.unit, 'kVAh'); assert.equal(tg.demand, 500);
  const tg33 = tariffFor('Telangana', 33);
  assert.equal(tg33.energy, 7.15); assert.equal(tg33.demand, 500);
  const ap = tariffFor('Andhra Pradesh', 11);
  assert.equal(ap.partial, true); assert.equal(ap.energyStatus, 'unverified'); assert.ok(Number.isFinite(ap.energy)); assert.equal(ap.demand, 475);
  // 15 TPD → 1,950 kVA → 33 kV tariff (TG verified).
  const E = estimateSite({ tpd: 15 }, { ...live, osm: { lines: [{ name: 'f', kind: 'line', d: .8, voltage_kv: 33 }], substations: [{ name: 'ss', kind: 'substation', d: .8, voltage_kv: 33 }] } }, analysis);
  assert.equal(E.tariffVerified, true);
  assert.equal(E.tariff?.kv, 33);
  const expected = (7.15 + (1.5 * 8 - .5 * 8) / 24) / E.inputs.powerFactor;
  assert.ok(Math.abs(E.inputs.tariff - expected) < .05, `${E.inputs.tariff} vs ${expected}`);
  const A = estimateSite({ tpd: 15 }, { ...live, place: { state: 'Andhra Pradesh' }, osm: { lines: [{ name: 'f', kind: 'line', d: .8, voltage_kv: 33 }], substations: [{ name: 'ss', kind: 'substation', d: .8, voltage_kv: 33 }] } }, analysis);
  assert.equal(A.tariffVerified, false); assert.ok(Number.isFinite(A.inputs.tariff)); assert.equal(A.inputs.demandChargeKvaMonth, 475);
  assert.equal(A.tariff?.kv, 33); assert.equal(A.tariff?.energy, 5.85);
});

test('water: no wells and no category is unresolved, a falling trend lowers the score', () => {
  const none = waterAssessment({ n: 0 }, null, 2, normaliseInputs({}));
  assert.equal(none.status, 'unknown'); assert.equal(none.value, .5);
  const years = [2016, 2017, 2018, 2019, 2020, 2021];
  const steady = wells.map(w => ({
    ...w, d: 3,
    premonsoon_series: years.map(y => ({ year: y, depth: w.latest.depth })),
  }));
  const declining = wells.map(w => ({
    ...w, d: 3,
    premonsoon_series: years.map((y, i) => ({ year: y, depth: w.latest.depth + i * 0.8 })),
  }));
  const E1 = estimateSite({ tpd: 15 }, { ...live, gw: { ...live.gw, stations: steady } }, analysis);
  const E2 = estimateSite({ tpd: 15 }, { ...live, gw: { ...live.gw, stations: declining } }, analysis);
  assert.ok(E2.water.value < E1.water.value);
  assert.ok(E1.water.factors.some(f => /trend|category/i.test(f.label)));
});

test('unresolved score range moves only unresolved inputs and sensitivity agrees with it', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, analysis, null, { withSensitivity: true });
  const S = A.score, unresolved = A.sensitivity.unresolved;
  assert.ok(S.unresolvedRange[0] <= S.score && S.score <= S.unresolvedRange[1]);
  if (unresolved.length) assert.ok(unresolved.some(u => u.lowScore === S.unresolvedRange[0] && u.highScore === S.unresolvedRange[1]));
  else assert.deepEqual(S.unresolvedRange, [S.score, S.score]);
  const swings = A.sensitivity.rows.map(r => r.swing);
  assert.deepEqual(swings, [...swings].sort((a, b) => b - a));
});

test('negative economics is a critical constraint that proximity cannot override', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5', priceMmbtu: 600, manualOverrides: { priceMmbtu: true } }, live, analysis, null, { withSensitivity: true });
  assert.ok(A.economics.marginKg < 0);
  assert.ok(A.decision.constraints.some(c => c.severity === 'critical' && c.kind === 'economics'));
  assert.equal(A.decision.feasibility?.outcome || A.decision.investigate, 'Not feasible');
  assert.match(nextActions(A)[0].text, /margin/);
});

test('saved snapshots from older models require reassessment; common basis keeps unlike designs unranked', () => {
  const now = Date.parse('2026-11-29T12:00:00Z'), A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, analysis);
  const snap = v => ({ snapshot: { assessedAt: '2026-11-29T10:00:00Z', estimation: { version: v }, score: 70, economics: A.economics, gates: [] }, inputs: A.inputs });
  assert.equal(savedAssessment(snap('screening-6.0'), now).status, 'Older model — reassess');
  assert.equal(savedAssessment(snap(activeModelVersion()), now).current, true);
  const B = evaluateSite({ tpd: 20, scoringModel: '8.5' }, live, analysis);
  const list = [savedAssessment(snap(activeModelVersion()), now), savedAssessment({ ...snap(activeModelVersion()), inputs: B.inputs }, now)];
  assert.equal(comparisonStatus(list).canRank, false);
  const basis = commonBasis(list, { priceMmbtu: 1800, deliveryMode: 'cgd' });
  assert.equal(basis.sameDesign, false); assert.equal(basis.canRank, false);
  assert.ok(basis.rows.every(r => r.deliveryMode === 'cgd' && r.priceMmbtu === 1800));
});

test('feasibility brief contains decision, cost buckets, sensitivity, unresolved checks and model version', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, analysis, null, { withSensitivity: true });
  const md = briefMarkdown(A, { site: { lat: 17, lon: 80.4, label: 'Test' }, generatedAt: '2026-11-29T00:00:00Z' });
  for (const s of ['## Decision', 'Cash operating', 'Annualised capital', '## Sensitivity', '## Unresolved checks', A.score.modelVersion, 'kVA']) assert.ok(md.includes(s), s);
});

const withKey = async (value, fn) => { const prior = process.env.DATA_GOV_API_KEY; if (value == null) delete process.env.DATA_GOV_API_KEY; else process.env.DATA_GOV_API_KEY = value; try { return await fn(); } finally { if (prior === undefined) delete process.env.DATA_GOV_API_KEY; else process.env.DATA_GOV_API_KEY = prior; dg.reset(); } };

test('data.gov.in: unconfigured, unauthorised and outages are distinct and never leak the key', async () => {
  await withKey(null, async () => { const r = await checkDataGov({ ids: ['udyam-units'] }); assert.equal(r.auth, 'unconfigured'); assert.equal(r.datasets[0].status, 'unconfigured'); });
  await withKey('secret-key-123', async () => {
    let calls = 0;
    const denied = async () => { calls++; return new Response(JSON.stringify({ status: 'error', message: 'Invalid api-key secret-key-123' }), { status: 403 }); };
    const r = await checkDataGov({ fetchImpl: denied });
    assert.equal(r.auth, 'unauthorised'); assert.equal(calls, 1, 'auth failure must not retry or continue');
    assert.doesNotMatch(JSON.stringify(r), /secret-key-123/);
    let n = 0; const down = async () => { n++; return new Response('busy', { status: 503 }); };
    await assert.rejects(fetchPage('8b68ae56-84cf-4728-a0a6-1be11028dea7', { fetchImpl: down, retries: 2 }), e => e.status === 'unavailable' && !/secret-key-123/.test(e.message));
    assert.equal(n, 3, 'bounded retries');
  });
});

test('data.gov.in: HTTP 200 with wrong schema, empty results, pagination, dedup and last-good fallback', async () => {
  await withKey('k', async () => {
    const ok = (records, extra = {}) => async () => Response.json({ status: 'ok', total: records.length, records, field: [{ id: 'State' }, { id: 'District' }, { id: 'EnterpriseName' }, { id: 'CommunicationAddress' }, { id: 'Activities' }, { id: 'RegistrationDate' }], updated_date: '2026-11-28', ...extra });
    assert.equal((await fetchDataset('udyam-units', { fetchImpl: async () => Response.json({ status: 'ok', total: 1, records: [{ Foo: 1 }], updated_date: '2026-11-28' }) })).status, 'schema-mismatch');
    assert.equal((await fetchDataset('udyam-units', { fetchImpl: ok([]), refresh: true })).status, 'empty');
    await assert.rejects(fetchDataset('udyam-units', { fetchImpl: async () => Response.json({ message: 'no records key' }), refresh: true }), e => e.status === 'schema-mismatch');
    const rows = Array.from({ length: 5 }, (_, i) => ({ State: 'TELANGANA', District: 'KHAMMAM', EnterpriseName: 'E' + (i % 4), CommunicationAddress: 'A' + (i % 4), Activities: '', RegistrationDate: '' }));
    const offsets = [];
    const paged = async url => { const q = new URL(url).searchParams, o = +q.get('offset'), l = +q.get('limit'); offsets.push(o); return Response.json({ status: 'ok', total: 5, records: rows.slice(o, o + l), field: [], updated_date: String(Date.parse('2026-11-28') / 1000) }); };
    const d = await fetchDataset('udyam-units', { fetchImpl: paged, pageSize: 2, refresh: true, now: Date.parse('2026-11-29') });
    assert.deepEqual(offsets, [0, 2, 4]); assert.equal(d.records.length, 4, 'duplicate enterprise removed'); assert.equal(d.status, 'ok');
    assert.equal(d.updatedAt.slice(0, 10), '2026-11-28');
    const fallback = await fetchDataset('udyam-units', { fetchImpl: async () => new Response('x', { status: 500 }), pageSize: 2, refresh: true });
    assert.equal(fallback.status, 'outdated'); assert.equal(fallback.stale, true); assert.equal(fallback.records.length, 4);
    const old = await fetchDataset('udyam-units', { fetchImpl: ok(rows.slice(0, 1), { updated_date: '2026-01-01' }), refresh: true, now: Date.parse('2026-11-29'), filters: { State: 'X' } });
    assert.equal(old.status, 'outdated');
  });
});

test('data.gov.in check endpoint requires the research session', async () => {
  const r = await datagovGET(new Request('https://x.test/api/industries?kind=datagov'), { check: async () => ({ ok: true }) });
  assert.equal(r.status, 401);
});
