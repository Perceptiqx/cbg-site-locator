import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
import { evaluateSite } from '../src/assessment.js';
import { classifyLivestock } from '../shared/livestock-classify.js';
import { livestockSupply, siteSupply, censusFor } from '../src/livestock-sites.js';
import { livestockQuery } from '../api/osm.js';
import { GLOBALS } from '../src/config/model-config.js';

const A15 = { 10: 69.3, 30: 40.4, 40: 535.0, 50: 48.4, 60: 1.0, 70: 0, 80: 17.0, 90: 0 };
const radii = [10, 15, 20, 25, 50];
const land = { byRadius: Object.fromEntries(radii.map(r => [r, Object.fromEntries(Object.entries(A15).map(([c, v]) => [c, v * (r / 15) ** 2]))])) };
const wellsAt = depth => Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth, t: '2026-11-25' }, last_year: { depth: depth - 0.5 }, age_days: 4 }));
const site = (model, raw = {}, extra = {}, depth = 8) => evaluateSite({ tpd: 15, scoringModel: model, ...raw },
  { place: { state: 'Andhra Pradesh', district: 'NTR' }, land, gw: { stations: wellsAt(depth), category: { category: 'safe' } }, ...extra },
  { pt: [80.24, 16.88], score: 80, cng: { d: 4 }, mother: { d: 15 }, cgs: { d: 30 }, tapoff: { d: 5 }, cng50: 4, ga: { code: 'NOSNAP', residual_tpd: 13.92 } }, null, {});
const sites = [
  { id: 'a', name: 'Sri Gaushala', kind: 'goshala', d: 4, c: [80.2, 16.9] },
  { id: 'b', name: 'Raju Dairy Farm', kind: 'dairy_farm', d: 9, c: [80.3, 16.9] },
  { id: 'c', name: '', kind: 'cattle_shed', d: 12, c: [80.3, 16.8] },
  { id: 'd', name: 'Far goshala', kind: 'goshala', d: 40, c: [80.6, 16.8] },
];

test('livestock_sites and seasonality constants carry metadata and honest status', () => {
  for (const k of ['livestock_sites', 'procurement_seasonality_81']) for (const f of ['value', 'unit', 'source', 'status', 'asOf']) assert.ok(GLOBALS[k][f] != null, `${k}.${f}`);
  assert.equal(GLOBALS.livestock_sites.status, 'estimated');
  assert.match(GLOBALS.livestock_sites.source, /never the herd|planning priors/);
});

test('classifier: goshalas, dairy farms and cattle sheds in; processors, shops and dog shelters out', () => {
  assert.equal(classifyLivestock({ name: 'Sri Krishna Gaushala' })?.kind, 'goshala');
  assert.equal(classifyLivestock({ name: 'Go Shala', amenity: 'place_of_worship' })?.kind, 'goshala');
  assert.equal(classifyLivestock({ name: 'Pinjrapol Trust' })?.kind, 'goshala');
  assert.deepEqual(classifyLivestock({ amenity: 'animal_shelter', animal: 'cow', capacity: '250' }), { kind: 'goshala', head: 250 });
  assert.equal(classifyLivestock({ amenity: 'animal_shelter', name: 'Stray dog pound' }), null, 'a dog pound is not a cattle source');
  assert.equal(classifyLivestock({ name: 'Ramesh Dairy Farm', landuse: 'farmyard' })?.kind, 'dairy_farm');
  assert.equal(classifyLivestock({ building: 'cowshed' })?.kind, 'cattle_shed');
  assert.equal(classifyLivestock({ landuse: 'farmyard', animal: 'buffalo' })?.kind, 'cattle_shed');
  for (const t of [{ name: 'Vijaya Dairy Plant' }, { name: 'Milk Chilling Centre', craft: 'dairy' }, { name: 'Dairy Products Industry' }, { name: 'Krishna Dairy', industrial: 'dairy' }, { name: 'Sweets and Dairy Farm Fresh', shop: 'confectionery' }, { name: 'Gaushala Hotel', amenity: 'restaurant' }]) {
    assert.equal(classifyLivestock(t), null, JSON.stringify(t));
  }
});

test('goshala and dairy-farm supply: radius filter, mapped herd replaces the prior, band brackets base', () => {
  const S = livestockSupply(sites, 25);
  assert.equal(S.count, 3, 'the 40 km goshala is outside a 25 km radius');
  assert.ok(S.annualT.low < S.annualT.base && S.annualT.base < S.annualT.high);
  assert.ok(Math.abs(S.annualT.base - S.rows.reduce((a, r) => a + r.dungT.base, 0)) < 1e-9);
  const prior = siteSupply(sites[0]), mapped = siteSupply({ ...sites[0], head: 400 });
  assert.equal(prior.headObserved, false);
  assert.equal(mapped.headObserved, true);
  assert.ok(mapped.dungT.base > prior.dungT.base * 3.5, 'a tagged herd of 400 beats the 100-head prior');
  // goshala: 100 head x 10 kg x 365 / 1000 x 0.6 collectable x 0.5 supplied
  assert.ok(Math.abs(prior.dungT.base - 100 * 10 * 365 / 1000 * 0.6 * 0.5) < 1e-6);
  assert.ok(S.tpdCbg.base > 0 && S.tpdCbg.low < S.tpdCbg.high);
  assert.equal(livestockSupply([], 25).count, 0);
});

test('8.1: mapped sites quantify cow dung; no sites keeps it unresolved; 7.3k ignores them', () => {
  const mix = { napier: 50, cattle_dung: 50 };
  const withSites = site('8.1', { mix }, { livestock: { sites, parts: {} } });
  const none = site('8.1', { mix }, { livestock: { sites: [], parts: {} } });
  const old = site('7.3l', { mix }, { livestock: { sites, parts: {} } });
  const dung = r => r.estimate.feedstock.others.find(o => o.id === 'cattle_dung');
  assert.equal(dung(withSites).quantified, true);
  assert.equal(dung(withSites).auto, true);
  assert.ok(dung(withSites).coverageLow < dung(withSites).coverageHigh);
  assert.equal(withSites.estimate.livestock.count, 3);
  assert.ok(withSites.estimate.inputs.supply.cattle_dung.annualT > 0);
  assert.equal(dung(none).quantified, false, 'no mapped sites is not proof of no supply: unresolved, not zero');
  assert.equal(dung(old).quantified, false, '7.3k never sized dung from OSM');
  assert.ok(withSites.estimate.feedstock.unresolvedShare < none.estimate.feedstock.unresolvedShare);
  assert.ok(withSites.estimate.feedstock.high >= withSites.estimate.feedstock.value && withSites.estimate.feedstock.low <= withSites.estimate.feedstock.value);
});

test('a user-entered dung supply wins over the mapped-site estimate', () => {
  const r = site('8.1', { mix: { napier: 50, cattle_dung: 50 }, supply: { cattle_dung: { annualT: 99999 } }, manualOverrides: { 'supply.cattle_dung.annualT': true } }, { livestock: { sites, parts: {} } });
  assert.equal(r.estimate.inputs.supply.cattle_dung.annualT, 99999);
  assert.equal(r.estimate.feedstock.others.find(o => o.id === 'cattle_dung').auto, false);
});

test('8.1 stops counting water in seasonality and the supply bottleneck', () => {
  const shallow = site('8.1', {}, {}, 5).estimate.procurement.selected, deep = site('8.1', {}, {}, 30).estimate.procurement.selected;
  assert.ok(shallow.criteria.irrigation > deep.criteria.irrigation, 'irrigation criterion still sees the water');
  assert.equal(shallow.criteria.seasonality, deep.criteria.seasonality, 'seasonality no longer follows zone water');
  for (const p of [shallow, deep]) {
    const composite = Object.entries({ land: 25, irrigation: 25, affordability: 20, logistics: 15, seasonality: 10, evidence: 5 }).reduce((s, [k, w]) => s + w * p.criteria[k], 0) / 100;
    assert.ok(Math.abs(p.score - Math.min(p.landEvidenceCap, composite * Math.min(1, p.coverage))) < 1e-9, 'no second water multiplier');
  }
  const o1 = site('7.3l', {}, {}, 5).estimate.procurement.selected, o2 = site('7.3l', {}, {}, 30).estimate.procurement.selected;
  assert.notEqual(o1.criteria.seasonality, o2.criteria.seasonality, '7.3k is unchanged');
});

test('8.1: district bovine density from the census snapshot drives fodder competition; missing data stays off', () => {
  const dense = { state: 'Andhra Pradesh', district: 'NTR', totalBovines: 800000, areaKm2: 3500, dairyDensityPerKm2: 228.57, censusYear: '2019', source: 'https://data.gov.in/' };
  const on = site('8.1', {}, { livestockCensus: dense }), off = site('8.1', {}, { livestockCensus: { ...dense, areaKm2: null, dairyDensityPerKm2: null } }), legacy = site('7.3l', {}, { livestockCensus: dense });
  assert.equal(on.estimate.inputs.dairyDensityPerKm2, 228.57);
  assert.ok(on.estimate.procurement.dairyFactor < 1);
  assert.equal(off.estimate.procurement.dairyFactor, 1);
  assert.equal(legacy.estimate.procurement.dairyFactor, 1, '7.3k does not read the snapshot');
  assert.ok(on.estimate.procurement.selected.totalAvailableT < off.estimate.procurement.selected.totalAvailableT);
  const snap = { byDistrict: { 'andhra pradesh|ntr': dense, 'telangana|khammam': { state: 'Telangana', district: 'Khammam', totalBovines: 1 } } };
  assert.equal(censusFor(snap, { state: 'Andhra Pradesh', district: 'NTR district' })?.district, 'NTR');
  assert.equal(censusFor(snap, { district: 'Nowhere' }), null);
});

test('Overpass livestock query: tag searches for cattle places, bounded box, reduced radius for the fallback', () => {
  const q = livestockQuery([80.24, 16.88], 50), small = livestockQuery([80.24, 16.88], 15);
  for (const s of ['amenity=animal_shelter', 'building=cowshed', 'farm=dairy', 'gau ?-?shala', '[timeout:25]']) assert.ok(q.includes(s), s);
  const box = x => x.match(/nwr\(([-\d.,]+)\)/)[1].split(',').map(Number);
  const [s1, w1, n1, e1] = box(q), [s2, w2, n2, e2] = box(small);
  assert.ok(n1 - s1 > (n2 - s2) * 3 && e1 - w1 > (e2 - w2) * 3);
});
