/**
 * UI 9.2 PR2 — Money tornado and scenario margins from the model (selected route).
 * Each swing re-runs economics with one shock; values are not hardcoded.
 */
import { economics } from './engine.js';
import { PRICE_SCHEMES } from './config/model-config.js';

const fin = Number.isFinite;

function clone(I) {
  return structuredClone(I);
}

function marginOf(I) {
  return economics(I, { computeBreakEven: false }).marginKg;
}

function yearlyCr(marginKg, annualKg) {
  return fin(marginKg) && fin(annualKg) ? marginKg * annualKg / 1e7 : null;
}

/** Zero GAIL delivery / compression credit while keeping delivery cost. */
function withoutGailPay(I0) {
  const I = clone(I0);
  I.deliveryCreditKg = 0;
  I.cascadeTransportPayKg = 0;
  I.manualOverrides = { ...(I.manualOverrides || {}), deliveryCreditKg: true };
  if (I.routeCost && fin(I.routeCost.gailPayKg)) {
    const pay = I.routeCost.gailPayKg;
    I.routeCost = {
      ...I.routeCost,
      gailPayKg: 0,
      // Net delivery without GAIL pay = previous net + former pay (pay was a credit).
      deliveryNetKg: fin(I.routeCost.deliveryNetKg) ? I.routeCost.deliveryNetKg + pay : I.routeCost.deliveryGrossKg,
    };
  }
  return I;
}

function withoutApIncentive(I0) {
  const I = clone(I0);
  I.stateIncentiveOn = false;
  I.capitalAid = { ...(I.capitalAid || {}), stateIncentiveOn: false };
  return I;
}

/**
 * Tornado: ±10% on gas price, output, Napier price, gas per tonne Napier,
 * build cost, power tariff; plus GAIL pay off and AP incentive off.
 * Sorted by largest swing.
 */
export function marginTornado(A) {
  const I0 = A?.basisInputs || A?.inputs;
  const base = A?.basisEconomics?.marginKg ?? A?.economics?.marginKg;
  if (!I0 || !fin(base)) return { base: null, rows: [], note: 'Margin unavailable.' };

  const rows = [];
  const push = (id, label, marginLow, marginHigh, note) => {
    const lo = Math.min(marginLow, marginHigh), hi = Math.max(marginLow, marginHigh);
    rows.push({
      id, label, note,
      marginLow: lo, marginHigh: hi,
      deltaLow: lo - base, deltaHigh: hi - base,
      swing: hi - lo,
    });
  };

  // Gas price ±10%
  {
    const lo = marginOf({ ...clone(I0), priceMmbtu: I0.priceMmbtu * 0.9 });
    const hi = marginOf({ ...clone(I0), priceMmbtu: I0.priceMmbtu * 1.1 });
    push('gasPrice', 'Gas price ±10%', lo, hi, 'Scheme/contract ₹/MMBtu');
  }
  // Output ±10% (utilisation)
  {
    const u = I0.utilisationPct || 90;
    const lo = marginOf({ ...clone(I0), utilisationPct: Math.max(1, u * 0.9) });
    const hi = marginOf({ ...clone(I0), utilisationPct: Math.min(100, u * 1.1) });
    push('output', 'Output ±10%', lo, hi, 'Plant utilisation % of capacity');
  }
  // Napier farm-gate / delivered price ±10% (scale locked procurement cost when present)
  {
    const scaleNapier = (factor) => {
      const I = clone(I0);
      if (I.feedstockRates?.napier && fin(I.feedstockRates.napier.price)) {
        I.feedstockRates = { ...I.feedstockRates, napier: { ...I.feedstockRates.napier, price: I.feedstockRates.napier.price * factor } };
      }
      if (I.procurementSummary) {
        I.procurementSummary = { ...I.procurementSummary };
        if (fin(I.procurementSummary.deliveredPerT)) I.procurementSummary.deliveredPerT *= factor;
        if (fin(I.procurementSummary.annualNapierCost)) I.procurementSummary.annualNapierCost *= factor;
        if (fin(I.procurementSummary.farmGatePerT)) I.procurementSummary.farmGatePerT *= factor;
      }
      return I;
    };
    push('napierPrice', 'Napier price ±10%', marginOf(scaleNapier(0.9)), marginOf(scaleNapier(1.1)), 'Farm-gate / delivered ₹/t');
  }
  // Gas yield ±10% via napierRatio (Napier t / t CBG). Uneven: more grass per kg scales tonnes and cost.
  {
    const r = I0.napierRatio;
    if (fin(r) && r > 0) {
      const scaleRatio = (factor) => {
        const I = clone(I0);
        I.napierRatio = r * factor;
        if (I.procurementSummary && fin(I.procurementSummary.annualNapierCost)) {
          I.procurementSummary = { ...I.procurementSummary, annualNapierCost: I.procurementSummary.annualNapierCost * factor };
        }
        if (I.procurementSummary && fin(I.procurementSummary.tYr)) {
          I.procurementSummary.tYr = I.procurementSummary.tYr * factor;
        }
        return I;
      };
      // Low yield (+ratio) hurts margin; high yield (−ratio) helps — swings are uneven.
      push('gasYield', 'Gas yield ±10%', marginOf(scaleRatio(1.1)), marginOf(scaleRatio(0.9)), 'Napier t per t CBG (inverse of gas yield)');
    }
  }
  // Build cost ±10%
  {
    const c = I0.plantCapexCr;
    if (fin(c)) {
      const lo = marginOf({ ...clone(I0), plantCapexCr: c * 0.9 });
      const hi = marginOf({ ...clone(I0), plantCapexCr: c * 1.1 });
      push('buildCost', 'Build cost ±10%', lo, hi, 'Plant EPC ₹ cr');
    }
  }
  // Power tariff ±10%
  {
    const t = I0.tariff;
    if (fin(t)) {
      const lo = marginOf({ ...clone(I0), tariff: t * 0.9 });
      const hi = marginOf({ ...clone(I0), tariff: t * 1.1 });
      push('powerTariff', 'Power tariff ±10%', lo, hi, '₹/kWh');
    }
  }
  // GAIL pay not given (one-sided)
  {
    const m = marginOf(withoutGailPay(I0));
    push('gailPayOff', 'GAIL pay not given', m, base, 'Delivery credit / compression pay = 0');
  }
  // AP incentive not given
  {
    const m = marginOf(withoutApIncentive(I0));
    push('apIncentiveOff', 'AP incentive not given', m, base, 'State capital incentive off');
  }

  rows.sort((a, b) => b.swing - a.swing);
  return {
    base,
    rows,
    note: 'Each lever is moved alone; all other inputs stay at the selected-route base case.',
  };
}

/**
 * Scenarios for Money table: base, bad year, no AP incentive, GAIL scheme price.
 * Returns ₹/kg margin and ₹ cr/yr surplus.
 */
export function moneyScenarios(A) {
  const C = A?.basisEconomics || A?.economics;
  const I0 = A?.basisInputs || A?.inputs;
  const annualKg = C?.annualKg;
  if (!C || !I0 || !fin(C.marginKg)) return [];

  const bad = C.downside || {};
  const badMargin = C.downsideMargin ?? bad.marginKg;
  const badAnnual = fin(bad.utilisationPctAbs || bad.outputAbsUtil)
    ? (I0.tpd || 15) * 1000 * (I0.days || 330) * (bad.utilisationPctAbs || bad.outputAbsUtil)
    : annualKg;

  const noAp = economics(withoutApIncentive(I0), { computeBreakEven: false });
  const sync = PRICE_SCHEMES.sync_gail;
  const gail = economics({
    ...clone(I0),
    priceScheme: 'sync_gail',
    priceMmbtu: sync.inrPerMmbtu,
    energyMmbtuKg: sync.mmbtuPerKg,
  }, { computeBreakEven: false });

  return [
    { id: 'base', label: 'Base', marginKg: C.marginKg, surplusCr: yearlyCr(C.marginKg, annualKg) },
    { id: 'badYear', label: 'Bad year', marginKg: badMargin, surplusCr: yearlyCr(badMargin, badAnnual ?? annualKg) },
    { id: 'noAp', label: 'No AP incentive', marginKg: noAp.marginKg, surplusCr: yearlyCr(noAp.marginKg, annualKg) },
    {
      id: 'gailScheme',
      label: 'GAIL scheme price (policy risk)',
      marginKg: gail.marginKg,
      surplusCr: yearlyCr(gail.marginKg, annualKg),
      note: `${sync.label}: ₹${sync.inrPerMmbtu}/MMBtu · policy risk, not base case`,
      policyRisk: true,
    },
  ];
}

/** Build-and-fund lines that sum EPC + works = total build. */
export function buildAndFund(A) {
  const C = A?.basisEconomics || A?.economics;
  const I = A?.basisInputs || A?.inputs || {};
  const route = (A?.routes || []).find(r => r.chosen);
  const epcCr = I.plantCapexCr ?? null;
  const totalBuild = route?.totalBuild ?? C?.upfrontCr ?? null;
  const worksCr = fin(totalBuild) && fin(epcCr) ? totalBuild - epcCr : null;
  const loanCr = C?.debtCr ?? null;
  const idcCr = C?.idcCr ?? null;
  const grantCr = C?.aidCr ?? null;
  const grantDelay = C?.aidSchedule?.at?.(-1)?.monthFromCod
    ?? A?.investment?.scenarios?.base?.grantDelayMonths
    ?? null;
  const peakEquityCr = A?.investment?.scenarios?.base?.peakEquityCr ?? C?.peakEquityCr ?? null;
  const fundingEquityCr = fin(totalBuild) && fin(loanCr) && fin(grantCr)
    ? totalBuild - loanCr - grantCr
    : C?.peakEquityCr ?? null;

  return {
    epcCr,
    worksCr,
    totalBuild,
    loanCr,
    idcCr,
    grantCr,
    grantDelay,
    peakEquityCr,
    fundingEquityCr,
    sumsToTotal: fin(epcCr) && fin(worksCr) && fin(totalBuild)
      && Math.abs(epcCr + worksCr - totalBuild) < 0.05,
  };
}
