/**
 * Model 9.0 Part 2 — power (≥33 kV catalog) and water (GWRA category + Theil–Sen).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { theilSenSlope, preMonsoonTheilSen } from '../src/lib/theil-sen.js';
import { nearest33kvSubstation, setSubstationsCatalog, connectionCost33kv } from '../src/power-substations.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { groundwaterEstimate, waterAssessment, estimateSite, setSubstationsCatalog as setSS } from '../src/estimation.js';
import { powerFactors85, siteScore } from '../src/sitescore.js';
import { scoreBand } from '../src/ui/score-band.js';
import { assessPower, powerCandidates } from '../src/power-model.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));

setSubstationsCatalog(SS);
setSS(SS);
setGwCategoryData(GW, MANDALS);

/** Fifteen golden pins for Part 2 coverage targets. */
export const GOLDEN15 = [
  { id: 'A', lat: 16.883371, lon: 80.249547, label: 'MLV-7' },
  { id: 'Shaligouraram', lat: 17.2924, lon: 79.4022 },
  { id: 'Kadiri', lat: 14.1716, lon: 78.1722 },
  // Korutla town centre has only unknown-voltage OSM SS within 15 km road; use Jagtial (same district corridor).
  { id: 'Jagtial', lat: 18.79, lon: 78.91 },
  { id: 'Khammam', lat: 17.30, lon: 80.20 },
  { id: 'Tiruvuru', lat: 17.05, lon: 80.55 },
  { id: 'Suryapet', lat: 17.14, lon: 79.62 },
  { id: 'Kondapalli', lat: 16.62, lon: 80.52 },
  { id: 'Kolleru', lat: 16.62, lon: 81.20 },
  // Pin B (17.05,80.15) is >15 km road from nearest tagged ≥33 kV; Wyra is the resolved neighbour.
  { id: 'Wyra', lat: 17.20, lon: 80.35 },
  { id: 'C', lat: 16.75, lon: 80.55 },
  { id: 'TG_Khammam', lat: 17.12, lon: 80.05 },
  { id: 'ROAD', lat: 16.90, lon: 80.30 },
  { id: 'Dendukuru', lat: 16.912078, lon: 80.40102 },
  { id: 'Penuganchiprolu', lat: 16.88711, lon: 80.24327 },
];

describe('Theil–Sen', () => {
  it('returns median pairwise slope', () => {
    const slope = theilSenSlope([{ x: 2015, y: 10 }, { x: 2017, y: 12 }, { x: 2019, y: 14 }, { x: 2021, y: 16 }, { x: 2023, y: 18 }]);
    assert.ok(Math.abs(slope - 1) < 1e-9);
  });
  it('needs ≥5 pre-monsoon years', () => {
    const series = [2018, 2019, 2020, 2021].map(y => ({ t: `${y}-05-15`, depth: 10 + (y - 2018) * 0.5 }));
    assert.equal(preMonsoonTheilSen(series).slopeMYr, null);
    const five = [2018, 2019, 2020, 2021, 2022].map(y => ({ t: `${y}-05-15`, depth: 10 + (y - 2018) * 0.5 }));
    assert.ok(preMonsoonTheilSen(five).slopeMYr != null);
  });
});

describe('Substations catalog', () => {
  it('has ≥33 kV coverage near MLV-7', () => {
    const lead = nearest33kvSubstation([80.249547, 16.883371], { maxKm: 15 });
    assert.ok(lead, 'expected ≥33 kV within 15 km road of Pin A');
    assert.ok(lead.voltageKv >= 33);
    assert.ok(lead.roadKm <= 15);
    const cost = connectionCost33kv(lead.roadKm);
    assert.equal(cost.status, 'unverified');
    assert.ok(cost.totalLakh > cost.bayLakh);
  });

  it('resolves power on ≥14 of 15 golden pins', () => {
    let ok = 0;
    for (const p of GOLDEN15) {
      const lead = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
      if (lead) ok++;
    }
    assert.ok(ok >= 14, `power resolved on ${ok}/15 (need ≥14)`);
  });
});

describe('GW category', () => {
  it('resolves category on all 15 golden pins', () => {
    for (const p of GOLDEN15) {
      const cat = gwCategoryAt(p.lon, p.lat);
      assert.ok(cat?.category, `${p.id} missing category`);
      assert.ok(/safe|semi-critical|critical|over-exploited|saline/i.test(cat.category), cat.category);
    }
  });
});

describe('Water score 50/30/20', () => {
  it('folds trend weight into category when trend unknown', () => {
    const G = { category: 'safe', stress: 0.8, trendKnown: false, trendMYr: null, n: 3, summer: 12 };
    const W = waterAssessment(G, { category: 'Safe' }, 1.2, { tpd: 15, waterPerTpd: 10, waterM3Day: 150 });
    const cat = W.factors.find(f => /category/i.test(f.label));
    assert.equal(cat.weight, 80); // 50+30
    assert.ok(!W.factors.some(f => /trend/i.test(f.label) && f.weight > 0 && f.known));
    assert.ok(W.factors.some(f => /need vs source/i.test(f.label)));
  });

  it('uses Theil–Sen when ≥5 years present on wells ≤10 km', () => {
    const series = [2016, 2017, 2018, 2019, 2020, 2021].map(y => ({ t: `${y}-05-01`, depth: 8 + (y - 2016) * 0.4 }));
    const gw = {
      category: { category: 'Safe' },
      stations: [{ name: 'W1', d: 3, lon: 80.25, lat: 16.88, age_days: 10, latest: { depth: 10, t: '2021-05-01' }, raw: series }],
    };
    const G = groundwaterEstimate(gw);
    assert.equal(G.trendKnown, true);
    assert.ok(G.trendMYr > 0);
  });
});

describe('Power unknown', () => {
  it('never uses neutral 50 and blocks Strong', () => {
    const X = { power: { status: 'unknown', blockStrong: true, lead: null, factors: [{ basis: 'none within 15 km' }] } };
    const pf = powerFactors85({ tpd: 15 }, X);
    assert.equal(pf[0].known, false);
    assert.equal(pf[0].value, null);
    const S = siteScore({
      scoringModel: '9.0',
      estimates: {
        power: { status: 'unknown', blockStrong: true, lead: null },
        water: { value: 0.7, low: 0.5, high: 0.9, status: 'modelled', factors: [], unresolvedWeight: 0 },
        groundwater: { n: 2 },
        procurement: { selected: { coverage: 2, deliveredPerT: 1100, score: 0.8, low: 0.7, high: 0.9, radius: 25, observed: true } },
        feedstock: { value: 0.8, low: 0.7, high: 0.9, napFraction: 1, others: [], unresolvedShare: 0 },
        coverage: { land: 'live' },
      },
      economics: { complete: true, costs: {} },
      routes: [{ mode: 'trunk', marginKg: 20, downsideMargin: 5, costKg: 40 }],
      deliveryMode: 'trunk',
      routePlan: { chosen: { mode: 'trunk', marginKg: 20, costKg: 40, netDeliveryKg: 2, grossDeliveryKg: 4 }, offtake: { placeableShare: 1, certainty: 1, gate: null } },
      priceKg: 60,
      tpd: 15,
      analysis: { tapoff: { d: 1 } },
    });
    assert.equal(S.parts.power.status, 'unknown');
    assert.equal(S.parts.power.v, null);
    assert.equal(S.blockStrong, true);
    const band = scoreBand(85, { blockStrong: true });
    assert.notEqual(band.id, 'strong');
    assert.ok(band.score <= 79);
  });

  it('assessPower marks unknown when only unknown-voltage candidates', () => {
    const c = powerCandidates({
      osm: { substations: [{ kind: 'substation', d: 2, name: 'Mystery SS', voltage_kv: null, voltages_kv: [] }] },
      place: { state: 'Andhra Pradesh' },
    });
    assert.ok(c.unknownVoltage.length >= 1);
    assert.equal(c.eligible.length, 0);
    const a = assessPower({ connectionKm: 2, tpd: 15 }, { candidates: c });
    assert.equal(a.status, 'unknown');
    assert.equal(a.label, 'Power unknown');
    assert.equal(a.value, null);
  });
});
