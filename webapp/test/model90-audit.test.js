/**
 * Model 9.0 Part 3 — audit golden set, Spearman, road/setback/bankability/verdict/loading.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { nearest33kvSubstation } from '../src/power-substations.js';
import { roadAccessGate, nearestAllWeatherKm, isAllWeatherRoad } from '../src/site-gates.js';
import { setbackGate, nearestWellOrWatercourseKm } from '../src/habitation.js';
import { HABITATION_SETBACK, CASHFLOW, PRICE_SCHEMES, ROAD_ACCESS_GATE } from '../src/config/model-config.js';
import { investmentCase } from '../src/cashflow.js';
import { scoreBand } from '../src/ui/score-band.js';
import { feasibilityVerdict, siteScore } from '../src/sitescore.js';
import { analysisProgress } from '../src/analysis-progress.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { digestateMassBalance } from '../src/lfom.js';
import { ANALYSIS_TASKS } from '../src/analysis-progress.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const PINS = JSON.parse(fs.readFileSync(path.join(HERE, '../tests/golden/pins.json'), 'utf8')).pins;

const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

function spearman(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const rank = arr => {
    const sorted = [...arr].map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const r = Array(n);
    for (let i = 0; i < n;) {
      let j = i;
      while (j < n && sorted[j].v === sorted[i].v) j++;
      const avg = (i + j - 1) / 2 + 1;
      for (let k = i; k < j; k++) r[sorted[k].i] = avg;
      i = j;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys);
  let num = 0, dx = 0, dy = 0;
  const mx = rx.reduce((s, v) => s + v, 0) / n, my = ry.reduce((s, v) => s + v, 0) / n;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx, b = ry[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

function wellsNear(lat, lon) {
  return Array.from({ length: 6 }, (_, i) => ({
    name: `W${i}`, d: 1 + i, lat, lon,
    latest: { depth: 8 + i * 0.2, t: '2026-05-15' },
    deepest: { depth: 40 }, dry_est: 12, age_days: 30,
    raw: [2016, 2017, 2018, 2019, 2020, 2021].map(y => ({ t: `${y}-05-15`, depth: 8 + (y - 2016) * 0.3 })),
  }));
}

function liveFor(p, { roadClass = 'primary', roadKm = 0.5, habitationKm = 1.8 } = {}) {
  const cat = gwCategoryAt(p.lon, p.lat);
  const lead = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
  return {
    place: { state: 'Andhra Pradesh', district: p.id },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.45 }])) },
    gw: { stations: wellsNear(p.lat, p.lon), category: cat || { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: {
      roads: [{ d: roadKm, class: roadClass, highway: roadClass }],
      water: [{ d: 1.5, kind: 'canal', name: 'canal' }],
      villages: [{ d: habitationKm, name: 'village', kind: 'village' }],
      substations: lead ? [{ name: lead.name, d: lead.roadKm / 1.35, voltages_kv: [lead.voltageKv], voltage_kv: lead.voltageKv, kind: 'substation' }] : [],
      lines: [],
      parts: { roads: { ok: true }, places: { ok: true }, power: { ok: true } },
    },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
}

function analysisFor(p) {
  return {
    pt: [p.lon, p.lat],
    tapoff: { d: p.id === 'A' || p.id === 'Penuganchiprolu' ? 0.8 : 12, f: { properties: { status: 'planned', name: 'IP' } } },
    cgs: { d: 25 }, cng: { d: 15 }, cng50: 3, mother: { d: 20 },
    ga: { code: '5.06', residual_tpd: 20, name: 'GA' },
    cascadeOutlets: Array.from({ length: 3 }, (_, i) => ({ d: 12 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 1000 })),
  };
}

describe('Model 9.0 Part 3 — road / setback / bankability / verdict / loading / mass balance / price', () => {
  it('road access counts trunk–tertiary and paved district roads; Pin A passes', () => {
    assert.ok(ROAD_ACCESS_GATE.pavedDistrictClasses?.includes('unclassified'));
    assert.ok(isAllWeatherRoad({ class: 'unclassified', surface: 'asphalt' }));
    assert.ok(!isAllWeatherRoad({ class: 'unclassified', surface: 'dirt' }));
    const pinA = PINS.find(p => p.id === 'A');
    const live = liveFor(pinA, { roadClass: 'primary', roadKm: 0.4 });
    const g = roadAccessGate({ roadAccessKm: nearestAllWeatherKm(live.osm) }, live.osm);
    assert.equal(g.status, 'pass');
    assert.ok(g.km <= 2);
  });

  it('CPCB setback: 300 m dwelling / 100 m watercourse fail; 1.5 km advisory only', () => {
    assert.equal(HABITATION_SETBACK.regulatoryKm, 0.3);
    assert.equal(HABITATION_SETBACK.watercourseKm, 0.1);
    const fail = setbackGate({ km: 0.2, basis: 'building' }, HABITATION_SETBACK);
    assert.equal(fail.status, 'fail');
    const advisory = setbackGate({ km: 1.2, basis: 'place' }, HABITATION_SETBACK);
    assert.equal(advisory.status, 'pass');
    assert.equal(advisory.advisory, true);
    const ww = setbackGate({ km: 2.0, basis: 'place' }, HABITATION_SETBACK, null, { osm: { water: [{ d: 0.05, kind: 'well' }] } });
    assert.equal(ww.status, 'fail');
    assert.match(ww.text, /100 m|0\.1/);
  });

  it('bankability uses base ≥1.3 and bad-year ≥1.0; stress informational', () => {
    assert.equal(CASHFLOW.minDscr, 1.3);
    assert.equal(CASHFLOW.minDscrBadYear, 1.0);
    const V = investmentCase({
      tpd: 15, utilisationPct: 100, napierRatio: 22, planningEstimate: true,
      plantCapexCr: 97.5, landCapexCr: 2, labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30,
      waterPriceM3: 20, powerFixedLakh: 50, roadKm: 50, cascadePayloadKg: 4000, cascadeCycleHours: 8,
      truckKmRate: 40, plantState: 'AP', availableEquityCr: 40, manualOverrides: { availableEquityCr: true },
    });
    assert.equal(V.stressInformational, true);
    const baseOk = V.baseDebtCover != null && V.baseDebtCover >= 1.3;
    const badOk = V.badYearDebtCover != null && V.badYearDebtCover >= 1.0;
    assert.equal(V.bankable, baseOk && badOk && (V.scenarios.base.peakEquityCr <= 40));
  });

  it('verdict follows score band; failed gate → Not feasible', () => {
    assert.equal(scoreBand(85).verdict, 'Strong');
    assert.equal(scoreBand(70).verdict, 'Feasible with conditions');
    assert.equal(scoreBand(50).verdict, 'Possible but weak');
    assert.equal(scoreBand(20).verdict, 'Not recommended');
    const FV = feasibilityVerdict(
      { score: 82, blockStrong: false, bandCap: null, gates: [{ ok: false, status: 'fail', kind: 'setback', text: 'too close' }], parts: {}, weights: {} },
      { economics: { marginKg: 20, downsideMargin: 5 }, evidence: {}, feedCoverage: 2, feedCoverageSource: 'entered' },
    );
    assert.equal(FV.outcome, 'Not feasible');
    const ok = feasibilityVerdict(
      { score: 82, blockStrong: false, bandCap: null, gates: [{ ok: true, status: 'pass', kind: 'roadAccess' }], parts: { economics: { v: 0.8 }, offtake: { v: 1 }, feedstock: { v: 0.8 }, water: { v: 0.8 }, power: { v: 0.9 } }, weights: { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 }, have: 5, of: 5 },
      {
        economics: { marginKg: 20, downsideMargin: 5, annualKg: 4.5e6 },
        evidence: { offtake: true, feedstock: true, water: true, setback: true, title: 'pass', flood: 'pass', protected: 'pass' },
        feedCoverage: 2, feedCoverageSource: 'entered', powerConfirmed: true,
        estimates: { procurement: { selected: { coverage: 2, radius: 25 } }, power: { lead: { d: 2 } }, coverage: { land: 'live' } },
        analysis: { tapoff: { d: 1 }, cgs: { d: 20 } },
        gw: { age_days: 10, stations: [], latest: { depth: 8 } },
      },
    );
    assert.equal(ok.outcome, 'Strong');
  });

  it('loading shows Checking sources n/N and hides score until complete', () => {
    const p = analysisProgress();
    const snap = p.snapshot();
    assert.match(snap.label, /Checking sources 0\/\d+/);
    const pinA = PINS.find(x => x.id === 'A');
    const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, liveFor(pinA), analysisFor(pinA), null, {});
    const tasks = ANALYSIS_TASKS.map(([id, label], i) => ({ id, label, state: i < 3 ? 'loading' : 'ready', message: '' }));
    const progress = { tasks, settled: tasks.length - 3, total: tasks.length, complete: false, calculating: false };
    const vm = analysisViewModel(A, { progress });
    assert.equal(vm.decision.score, null);
    assert.equal(vm.decision.outcome, null);
    assert.match(vm.decision.headline, /Checking sources/);
  });

  it('one digestate mass balance feeds solids, liquid and recycle', () => {
    const MB = digestateMassBalance({
      tpd: 15, days: 330, utilisationPct: 90, napierShare: 100, napierRatio: 28.6,
      biogasCh4Pct: 55, mix: { napier: 100 },
    });
    assert.ok(MB.totalSolidsTDay > 0);
    assert.ok(Number.isFinite(MB.wetTDay));
    assert.ok(Number.isFinite(MB.liquidM3Day));
    assert.ok(MB.recycledM3Day >= 0);
    assert.ok(MB.recycledM3Day <= Math.max(0, MB.liquidM3Day) + 1e-9);
  });

  it('GAIL scheme price ≈ ₹69/kg on ACP energy basis; ACP stays ₹98', () => {
    const acp = PRICE_SCHEMES.acp_gobardhan;
    const gail = PRICE_SCHEMES.sync_gail;
    assert.ok(Math.abs(acp.inrPerMmbtu * acp.mmbtuPerKg - 98) < 0.5);
    assert.equal(gail.mmbtuPerKg, acp.mmbtuPerKg);
    const kg = gail.inrPerMmbtu * gail.mmbtuPerKg;
    assert.ok(Math.abs(kg - 69) < 1.5, `expected ~69 got ${kg}`);
    assert.match(gail.label, /GAIL scheme/i);
  });
});

describe('Model 9.0 Part 3 — golden audit CI', () => {
  it('prints pin table and enforces Spearman / band / resolution', () => {
    const rows = [];
    for (const p of PINS) {
      const live = liveFor(p);
      const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, live, analysisFor(p), null, {});
      const power = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
      const water = gwCategoryAt(p.lon, p.lat);
      const score = A.score?.score ?? null;
      const margin = A.economics?.marginKg ?? A.basisEconomics?.marginKg ?? null;
      const verdict = A.decision?.feasibility?.outcome || A.decision?.title || null;
      const route = A.basisRoute || A.score?.strategy?.bestRoute || null;
      const gateFail = !!(A.score?.gates?.some(g => g.ok === false || g.status === 'fail')
        || verdict === 'Not feasible' || verdict === 'NOT FEASIBLE');
      rows.push({
        id: p.id, score, marginKg: margin, verdict, route,
        powerResolved: !!power, waterResolved: !!water?.category, gateFail,
      });
      console.log(`GOLDEN\t${p.id}\tscore=${score}\tmargin=${margin?.toFixed?.(2)}\tverdict=${verdict}\troute=${route}\tpower=${power ? 'yes' : 'no'}\twater=${water?.category || 'no'}`);
    }

    const powerOk = rows.filter(r => r.powerResolved).length;
    const waterOk = rows.filter(r => r.waterResolved).length;
    assert.ok(powerOk / rows.length >= 0.9, `power resolution ${powerOk}/${rows.length} < 90%`);
    assert.ok(waterOk / rows.length >= 0.9, `water resolution ${waterOk}/${rows.length} < 90%`);

    for (const r of rows) {
      if (r.gateFail) {
        assert.ok(/not feasible/i.test(r.verdict || ''), `${r.id} gate fail but verdict ${r.verdict}`);
        continue;
      }
      if (!Number.isFinite(r.score)) continue;
      const band = scoreBand(r.score, {});
      assert.equal(r.verdict, band.verdict, `${r.id}: verdict ${r.verdict} vs band ${band.verdict} (score ${r.score})`);
    }

    const passing = rows.filter(r => !r.gateFail && Number.isFinite(r.score) && Number.isFinite(r.marginKg));
    const rho = spearman(passing.map(r => r.score), passing.map(r => r.marginKg));
    console.log(`GOLDEN_SPEARMAN\tn=${passing.length}\trho=${rho}`);
    assert.ok(rho != null && rho >= 0.6, `Spearman ${rho} < 0.6 over ${passing.length} gate-passing pins`);
  });
});
