/**
 * Model 9.0.2 — farmland golden pins, building setback, Spearman, road/bankability/verdict/loading.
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
import { setbackGate } from '../src/habitation.js';
import { HABITATION_SETBACK, CASHFLOW, PRICE_SCHEMES, ROAD_ACCESS_GATE } from '../src/config/model-config.js';
import { investmentCase } from '../src/cashflow.js';
import { scoreBand } from '../src/ui/score-band.js';
import { feasibilityVerdict } from '../src/sitescore.js';
import { analysisProgress, ANALYSIS_TASKS } from '../src/analysis-progress.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { digestateMassBalance } from '../src/lfom.js';
import { evaluateRoutes } from '../src/logistics/route-engine.js';
import { loadFixture, powerSourceLabel, waterMatchLabel } from './golden/load-fixture.js';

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

function partPts(parts, key, weight) {
  const p = parts?.[key];
  if (!p || p.v == null) return null;
  return Math.round(p.v * weight);
}

function evalPin(p) {
  const fix = loadFixture(p.id);
  const live = { ...fix.live };
  const cat = gwCategoryAt(p.lon, p.lat, { live: live.gw?.category || null });
  if (cat) live.gw = { ...(live.gw || {}), category: cat };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.1.1', pinLandClass: live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
  return { A, live, cat, fix };
}

describe('Model 9.0 Part 3 — road / setback / bankability / verdict / loading / mass balance / price', () => {
  it('road access counts trunk–tertiary and paved district roads; Pin A passes on fixture', () => {
    assert.ok(ROAD_ACCESS_GATE.pavedDistrictClasses?.includes('unclassified'));
    assert.ok(isAllWeatherRoad({ class: 'unclassified', surface: 'asphalt' }));
    assert.ok(!isAllWeatherRoad({ class: 'unclassified', surface: 'dirt' }));
    const pinA = PINS.find(p => p.id === 'A');
    const { live } = evalPin(pinA);
    const g = roadAccessGate({ roadAccessKm: nearestAllWeatherKm(live.osm) }, live.osm);
    assert.equal(g.status, 'pass');
    assert.ok(g.km <= 2);
  });

  it('CPCB setback: 300 m dwelling fail; place-only amber; 1.5 km advisory only', () => {
    assert.equal(HABITATION_SETBACK.regulatoryKm, 0.3);
    assert.equal(HABITATION_SETBACK.watercourseKm, 0.1);
    const fail = setbackGate({ km: 0.2, basis: 'building' }, HABITATION_SETBACK);
    assert.equal(fail.status, 'fail');
    const placeAmber = setbackGate({ km: 0.2, basis: 'place' }, HABITATION_SETBACK);
    assert.equal(placeAmber.status, 'review');
    assert.match(placeAmber.text, /settlement marker nearby/);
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
      { score: 82, forceStrong: false, bandCap: null, gates: [{ ok: true, status: 'pass', kind: 'roadAccess' }], parts: { economics: { v: 0.8 }, offtake: { v: 1 }, feedstock: { v: 0.8 }, water: { v: 0.8 }, power: { v: 0.9 } }, weights: { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 }, have: 5, of: 5 },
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
    const { A, live, fix } = evalPin(pinA);
    const tasks = ANALYSIS_TASKS.map(([id, label], i) => ({ id, label, state: i < 3 ? 'loading' : 'ready', message: '' }));
    const progress = { tasks, settled: tasks.length - 3, total: tasks.length, complete: false, calculating: false };
    const vm = analysisViewModel(A, { progress });
    assert.equal(vm.decision.score, null);
    assert.equal(vm.decision.outcome, null);
    assert.match(vm.decision.headline, /Checking sources/);
    assert.ok(live);
    assert.ok(fix);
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

  it('fixed costs stay on full output when placeable share < 1', () => {
    const I = {
      tpd: 15, days: 330, utilisationPct: 90, priceKg: 98,
      economics: { costs: { feedstock: 30, power: 14, capital: 20 } },
      siteWorksKg: 2,
      analysis: { tapoff: { d: 50 }, cgs: { d: 50 }, cascadeOutlets: [] },
    };
    const plan = evaluateRoutes(I, { stations: [{ name: 'S1', straightKm: 20, absorptionKgDay: 5000 }] });
    // Cascade alone with one station at 5 t/day cannot absorb ~13.5 t/day → partial placeable via blend/cascade.
    const partial = plan.options.find(o => o.placeableShare > 0 && o.placeableShare < 1 - 1e-9 && Number.isFinite(o.annualMarginCr));
    if (partial) {
      const fullKg = 15 * 1000 * 0.9 * 330;
      const sold = fullKg * partial.placeableShare;
      // Unit cost must load capital+site onto sold kg (higher than at 100% placeable).
      assert.ok(partial.costKg > 30 + 14 + 20 + 2 - 1, 'cost should include fixed loaded on sold');
      assert.ok(sold < fullKg);
    }
  });

  it('route plan exposes runner-up gap and flips-if lines', () => {
    const pinA = PINS.find(p => p.id === 'A');
    const { A } = evalPin(pinA);
    const plan = A.scoreInputs?.routePlan;
    assert.ok(plan?.chosen);
    assert.ok(Array.isArray(plan.flipsIf) && plan.flipsIf.length >= 2);
    assert.match(plan.flipsIf[0].if, /500 kg/);
    assert.match(plan.flipsIf[1].if, /compression pay/);
  });
});

describe('Model 9.0.2 — golden audit CI (fixtures)', () => {
  it('prints pin table and enforces Spearman / band / resolution / Kolleru / Guntur_centre / ≥10 pass', () => {
    const rows = [];
    const W = { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 };
    for (const p of PINS) {
      const { A, live, cat, fix } = evalPin(p);
      const power = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
      const plan = A.scoreInputs?.routePlan;
      const chosen = plan?.chosen;
      const runner = plan?.runnerUp;
      const score = A.score?.score ?? null;
      const margin = A.basisEconomics?.marginKg ?? A.economics?.marginKg ?? chosen?.marginKg ?? null;
      const verdict = A.decision?.feasibility?.outcome || A.decision?.title || null;
      const route = chosen?.mode || A.basisRoute || A.score?.strategy?.bestRoute || null;
      const landGate = A.score?.gates?.find(g => g.kind === 'landUse');
      const setbackGateRow = A.score?.gates?.find(g => g.kind === 'setback');
      const gateFail = !!(A.score?.gates?.some(g => g.ok === false || g.status === 'fail')
        || verdict === 'Not feasible' || verdict === 'NOT FEASIBLE');
      const pSrc = powerSourceLabel(power, live.osm);
      const wMatch = waterMatchLabel(cat);
      const setbackSource = A.scoreInputs?.habitation?.basis || fix.setbackSource || live.openBuildings?.[0] && 'open_buildings' || null;
      const G = A.estimate?.napierGrid?.scoreInputs || {};
      const parts = A.score?.parts || {};
      const pts = {
        economics: partPts(parts, 'economics', W.economics),
        offtake: partPts(parts, 'offtake', W.offtake),
        feedstock: partPts(parts, 'feedstock', W.feedstock),
        water: partPts(parts, 'water', W.water),
        power: partPts(parts, 'power', W.power),
      };
      rows.push({
        id: p.id, lat: p.lat, lon: p.lon, score, marginKg: margin, verdict, route,
        runnerUp: runner?.mode || null, runnerUpGapKg: runner?.gapKg ?? null,
        cascadeStations: chosen?.cascadeStations ?? null,
        cascadeTrucks: plan?.cascadeDetail?.fleet?.trucks ?? null,
        powerSource: pSrc, waterMatch: wMatch,
        powerResolved: !!power, waterResolved: !!cat?.category, gateFail,
        landUseStatus: landGate?.status || null,
        setbackStatus: setbackGateRow?.status || null,
        setbackSource,
        setbackKm: A.scoreInputs?.habitation?.km ?? fix.setbackKm ?? null,
        flipsIf: plan?.flipsIf || null,
        gridLoaded: G.gridLoaded === true,
        signUpShare: Number.isFinite(G.signUpShare) ? G.signUpShare : null,
        signUpShare10: Number.isFinite(G.signUpShare10) ? G.signUpShare10 : null,
        signUpShare25: Number.isFinite(G.signUpShare25) ? G.signUpShare25 : null,
        signUpBand: G.signUpBand || null,
        farmerEconRatio: Number.isFinite(A.estimate?.farmerEconomics?.zoneRatio) ? A.estimate.farmerEconomics.zoneRatio : null,
        partPts: pts,
        blockStrong: !!A.score?.blockStrong,
      });
      const su10 = rows.at(-1).signUpShare10;
      const su25 = rows.at(-1).signUpShare25;
      console.log(`GOLDEN\t${p.id}\t${p.lat},${p.lon}\tscore=${score}\tmargin=${margin?.toFixed?.(2)}\tverdict=${verdict}\troute=${route}\tsetback=${setbackSource}@${rows.at(-1).setbackKm}\tpower=${pSrc}\twater=${wMatch}\tgrid=${G.gridLoaded}\tsignUp10=${Number.isFinite(su10) ? (su10 * 100).toFixed(1) + '%' : 'null'}\tsignUp25=${Number.isFinite(su25) ? (su25 * 100).toFixed(1) + '%' : 'null'}\tfarmerRatio=${rows.at(-1).farmerEconRatio?.toFixed?.(2) ?? '—'}\tpts=e${pts.economics}/o${pts.offtake}/f${pts.feedstock}/w${pts.water}/p${pts.power}`);
    }

    const kolleru = rows.find(r => r.id === 'Kolleru');
    assert.ok(kolleru, 'Kolleru pin missing');
    assert.equal(kolleru.landUseStatus, 'fail', `Kolleru must fail land-use gate, got ${kolleru.landUseStatus}`);

    const gunturCentre = rows.find(r => r.id === 'Guntur_centre');
    assert.ok(gunturCentre, 'Guntur_centre pin missing');
    assert.equal(gunturCentre.setbackStatus, 'fail', `Guntur_centre must fail setback, got ${gunturCentre.setbackStatus}`);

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
      const band = scoreBand(r.score, { blockStrong: r.blockStrong, bandCap: r.blockStrong ? 79 : null });
      assert.equal(r.verdict, band.verdict, `${r.id}: verdict ${r.verdict} vs band ${band.verdict} (score ${r.score})`);
    }

    const passing = rows.filter(r => !r.gateFail && Number.isFinite(r.score) && Number.isFinite(r.marginKg));
    assert.ok(passing.length >= 10, `need ≥10 gate-passing pins for Spearman, got ${passing.length}`);

    for (const r of passing) {
      assert.equal(r.gridLoaded, true, `${r.id}: gate-passing pin must have Napier gridLoaded`);
      assert.ok(Number.isFinite(r.signUpShare), `${r.id}: gate-passing pin must have signUpShare`);
      assert.ok(Number.isFinite(r.signUpShare10), `${r.id}: gate-passing pin must have 10 km signUpShare`);
      assert.ok(Number.isFinite(r.signUpShare25), `${r.id}: gate-passing pin must have 25 km signUpShare`);
      assert.ok(Number.isFinite(r.farmerEconRatio), `${r.id}: gate-passing pin must have farmer-economics ratio`);
    }

    // Item 3: 10 km ring must not collapse to the 25 km figure on every pin.
    const both = passing.filter(r => Number.isFinite(r.signUpShare10) && Number.isFinite(r.signUpShare25));
    const allEqual = both.length > 0 && both.every(r => Math.abs(r.signUpShare10 - r.signUpShare25) < 1e-12);
    assert.equal(allEqual, false, 'signUpShare10 must not equal signUpShare25 on every pin');

    const rho = spearman(passing.map(r => r.score), passing.map(r => r.marginKg));
    console.log(`GOLDEN_SPEARMAN\tn=${passing.length}\trho=${rho}`);
    assert.ok(rho != null && rho >= 0.6, `Spearman ${rho} < 0.6 over ${passing.length} gate-passing pins`);

    const top = passing.filter(r => r.score >= 60);
    if (top.length >= 2) {
      const rhoTop = spearman(top.map(r => r.score), top.map(r => r.marginKg));
      console.log(`GOLDEN_SPEARMAN_60+\tn=${top.length}\trho=${rhoTop}`);
      assert.ok(rhoTop != null && rhoTop >= 0.5, `Spearman among 60+ ${rhoTop} < 0.5 over ${top.length} pins`);
    }

    const strongN = passing.filter(r => /strong/i.test(r.verdict || '')).length;
    const strongPct = strongN / passing.length;
    console.log(`GOLDEN_STRONG\tn=${strongN}/${passing.length}\tpct=${(strongPct * 100).toFixed(1)}`);
    assert.ok(strongPct <= 0.4, `Strong on ${(strongPct * 100).toFixed(1)}% of gate-passing pins (max 40%)`);

    const pinA = rows.find(r => r.id === 'A');
    if (pinA?.flipsIf) {
      for (const f of pinA.flipsIf) {
        console.log(`FLIPS_IF\tA\tif=${f.if}\twins=${f.wins}\tflips=${f.flips}`);
      }
    }

    // Model 9.1 golden table: best route, then trunk-only and cascade-only score & margin.
    console.log('ROUTE_TABLE\tid\tbest\tbestScore\tbestMargin\ttrunkScore\ttrunkMargin\tcascadeScore\tcascadeMargin');
    for (const p of PINS) {
      const { A } = evalPin(p);
      const best = (A.routes || []).find(r => r.chosen) || null;
      const trunk = (A.routes || []).find(r => r.id === 'trunk') || null;
      const cas = (A.routes || []).find(r => r.id === 'cascade') || null;
      console.log(`ROUTE_TABLE\t${p.id}\t${best?.id || '—'}\t${best?.siteScore ?? '—'}\t${best?.margin?.toFixed?.(2) ?? '—'}\t${trunk?.siteScore ?? '—'}\t${trunk?.margin?.toFixed?.(2) ?? '—'}\t${cas?.siteScore ?? '—'}\t${cas?.margin?.toFixed?.(2) ?? '—'}`);
    }
    if (pinA) {
      const { A } = evalPin(PINS.find(p => p.id === 'A'));
      const best = A.routes?.find(r => r.chosen);
      const trunk = A.routes?.find(r => r.id === 'trunk');
      const cas = A.routes?.find(r => r.id === 'cascade');
      assert.equal(best?.id, 'blend-trunk-k9', `Pin A best route ${best?.id}`);
      assert.equal(best?.cascadeStations, 9);
      assert.ok(Math.abs((best?.siteScore ?? 0) - 88.2) / 88.2 <= 0.025, `Pin A best score ${best?.siteScore}`);
      assert.ok(Math.abs((trunk?.siteScore ?? 0) - 87.0) / 87.0 <= 0.025, `Pin A trunk score ${trunk?.siteScore}`);
      assert.ok(Math.abs((cas?.siteScore ?? 0) - 87.2) / 87.2 <= 0.025, `Pin A cascade score ${cas?.siteScore}`);
      assert.ok(Math.abs((trunk?.margin ?? 0) - 23.82) <= 0.2, `Pin A trunk margin ${trunk?.margin}`);
      assert.ok(Math.abs((cas?.margin ?? 0) - 25.7) <= 0.25, `Pin A cascade margin ${cas?.margin}`);
      console.log(`PIN_A_91\tbest=${best?.id}\tscore=${best?.siteScore}\ttrunk=${trunk?.siteScore}/${trunk?.margin?.toFixed(2)}\tcascade=${cas?.siteScore}/${cas?.margin?.toFixed(2)}`);
    }

    for (const id of ['Khammam', 'Suryapet', 'Adilabad', 'Shaligouraram', 'Korutla', 'Madhira', 'Shamshabad']) {
      const r = rows.find(x => x.id === id);
      if (r) console.log(`TG_POWER\t${id}\t${r.powerSource}`);
    }
  });
});
