/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Monthly project and equity cash flow (screening). Pre-tax IRR labelled; post-tax at corporateTaxPct.
import { normaliseInputs, economics, delivery, supplyPlan, digestateBalance, capitalAid } from './engine.js';
import { CASHFLOW, BANK_GUARANTEE, DOWNSIDE, DISPOSAL_INR_T, UPSIDE_SCENARIO, OPERATING_BASE, OPEX } from './config/model-config.js';
import { fomNetInrPerKg } from './marga-finmodel.js';

const CF = CASHFLOW;
const UPSIDE = UPSIDE_SCENARIO || { utilisationPct: 100, napierRatio: 28.6 };
const BAD = DOWNSIDE.badYear || { price: -0.05, feed: 0.15, outputAbsUtil: 0.8 };
const BAD_UTIL = BAD.outputAbsUtil ?? (BAD.output != null ? 1 + BAD.output : 0.8);
/** Monthly solver floor −9.99%/mo → ≈ −71.7%/yr; never publish that as an IRR. */
const IRR_FLOOR_ANNUAL = (1 - 0.0999) ** 12 - 1;
const IRR_FLOOR_EPS = 0.02;

export const SCENARIOS = {
  base: { label: 'Base' },
  upside: { label: `Upside (100% utilisation, Napier ${UPSIDE.napierRatio ?? 28.6} t/t)`, utilisationPct: UPSIDE.utilisationPct, napierRatio: UPSIDE.napierRatio },
  // Model 8.7 review: cash-flow 'downside' = bad year only (same definition as engine tornado bad-year line).
  downside: {
    label: 'Downside (bad year: price −5%, Napier +15%, util 80%)',
    price: BAD.price ?? -0.05,
    feed: BAD.feed ?? 0.15,
    outputAbsUtil: BAD_UTIL,
  },
  acpOff: { label: 'ACP not active (sync price)', priceScheme: 'sync_gail' },
  subsidyDelay: { label: `Subsidy delayed ${CF.subsidyDelayScenarioMonths} months`, aidDelayMonths: CF.subsidyDelayScenarioMonths },
  fomZero: { label: 'No FOM sales, all digestate disposed', fomZero: true },
};
// Stress = bad year + subsidy delay + no FOM (never stack full tornado shocks).
const stressKeys = CF.stress || CF.p90 || ['downside', 'subsidyDelay', 'fomZero'];
SCENARIOS.stress = { label: 'Combined stress (bad year + subsidy delay + no FOM)', ...Object.assign({}, ...stressKeys.map(k => SCENARIOS[k])), label: 'Combined stress (bad year + subsidy delay + no FOM)' };
/** @deprecated Alias for saved assessments that still key on p90. */
SCENARIOS.p90 = SCENARIOS.stress;

export function irr(flows) {
  // Horner form: one multiply per month. The same value as Σ v/(1+r)^i, without a power call per month.
  const npv = r => {
    const f = 1 / (1 + r);
    let s = 0;
    for (let i = flows.length - 1; i >= 0; i--) s = s * f + flows[i];
    return s;
  };
  // Prefer a non-negative monthly root when multiple IRRs exist (construction draw + ops).
  for (const [lo0, hi0] of [[0, 0.25], [-0.0999, 0.25], [-0.0999, 0]]) {
    let lo = lo0, hi = hi0;
    let nLo = npv(lo);
    const nHi = npv(hi);
    if (!(Number.isFinite(nLo) && Number.isFinite(nHi)) || nLo * nHi > 0) continue;
    for (let n = 0; n < 40; n++) {
      const mid = (lo + hi) / 2;
      const nMid = npv(mid);
      if (nLo * nMid <= 0) hi = mid; else { lo = mid; nLo = nMid; }
    }
    const annual = (1 + (lo + hi) / 2) ** 12 - 1;
    // Reject solver-floor artifacts (≈ −70%); treat as no recoverable equity IRR.
    if (annual <= IRR_FLOOR_ANNUAL + IRR_FLOOR_EPS) return null;
    return annual;
  }
  return null;
}

/** Display label for equity/project IRR; never blank and never the −70% floor. */
export function formatIrr(x) {
  if (x == null || !Number.isFinite(x) || x <= IRR_FLOOR_ANNUAL + IRR_FLOOR_EPS) {
    return 'Negative (equity not recovered)';
  }
  return `${(x * 100).toFixed(1)}%`;
}

const npvAt = (flows, annualPct) => flows.reduce((s, v, i) => s + v / (1 + annualPct / 100) ** (i / 12), 0);

/** Round cover to 2 decimals for bankable checks (1.2999 counts as 1.30). */
export function roundCover(x) {
  if (x == null || !Number.isFinite(x)) return null;
  return Math.round(x * 100) / 100;
}

/** True when rounded cover meets the rounded minimum. */
export function coverMeets(x, min) {
  const a = roundCover(x), b = roundCover(min);
  return a != null && b != null && a >= b;
}

/**
 * Model 9.3.1 — sculpt principal once from BASE CFADS at financial close.
 * Principal in each amortisation month is proportional to base CFADS
 * (weights ≡ CFADS / targetCover, same proportions). Scaled so the loan is
 * fully repaid exactly on the tenor's final month — no faster, no balloon.
 * Returns ops-month → principal ₹ map (months after moratorium through loanMonths).
 */
export function buildSculptedPrincipalSchedule({
  cfadsByOpsMonth = {},
  debt0 = 0,
  monthlyRate = 0, // reserved (interest follows the fixed principal path)
  moratoriumMonths = 0,
  loanMonths = 0,
  targetCover = 1.3,
} = {}) {
  const debtStart = Math.max(0, debt0);
  const amortStart = Math.max(1, Math.floor(moratoriumMonths) + 1);
  const amortEnd = Math.max(amortStart, Math.floor(loanMonths));
  if (debtStart <= 0) return {};

  const cover = targetCover > 0 ? targetCover : 1.3;
  const weights = {};
  let sumW = 0;
  for (let k = amortStart; k <= amortEnd; k++) {
    const cfads = Math.max(0, Number(cfadsByOpsMonth[k]) || 0);
    // Weight by CFADS/targetCover (proportional to CFADS; cover is the design input).
    const w = cfads / cover;
    weights[k] = w;
    sumW += w;
  }
  const schedule = {};
  if (sumW <= 1e-9) {
    const n = Math.max(1, amortEnd - amortStart + 1);
    const eq = debtStart / n;
    for (let k = amortStart; k <= amortEnd; k++) schedule[k] = eq;
  } else {
    let paid = 0;
    for (let k = amortStart; k < amortEnd; k++) {
      schedule[k] = debtStart * (weights[k] / sumW);
      paid += schedule[k];
    }
    schedule[amortEnd] = Math.max(0, debtStart - paid);
  }
  return schedule;
}

const ESC = CF.escalation || {};
const escAt = (pct, opYear) => Math.pow(1 + (pct ?? 0) / 100, Math.max(0, opYear - 1));

/** Calendar year/month for ops month k (k=1 = COD month). COD defaults to Apr 2028. */
function opsCalendar(k) {
  const cod = CF.codAssumed || '2028-04-01';
  const [cy, cm] = cod.split('-').map(Number);
  const total = (cy * 12 + (cm - 1)) + (k - 1);
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/** Flat ACP through acpFixedUntil, then +priceEscalationAfterAcpPct per year from the next month. */
function gasPriceKg(baseKg, k) {
  const until = CF.acpFixedUntil || '2036-03-31';
  const [uy, um] = until.split('-').map(Number);
  const { year, month } = opsCalendar(k);
  if (year < uy || (year === uy && month <= um)) return baseKg;
  const escPct = (CF.priceEscalationAfterAcpPct ?? 3) / 100;
  // First escalated year starts the month after acpFixedUntil (Apr 2036 when until is 31 Mar 2036).
  const escStart = uy * 12 + um; // month index of first escalated month
  const cur = year * 12 + (month - 1);
  const years = Math.floor((cur - escStart) / 12) + 1;
  return baseKg * Math.pow(1 + escPct, Math.max(1, years));
}

// Everything that does not change inside a scenario: economics, per-kg costs and aid terms.
function prepare(raw, sc) {
  const patch = {};
  if (sc.priceScheme) patch.priceScheme = sc.priceScheme;
  if (sc.utilisationPct != null) patch.utilisationPct = sc.utilisationPct;
  if (sc.napierRatio != null) patch.napierRatio = sc.napierRatio;
  const I = normaliseInputs(Object.keys(patch).length ? { ...raw, ...patch } : raw);
  const C = economics(I, { computeBreakEven: false });
  if (C.marginKg == null) return null;
  const D = delivery(I), F = supplyPlan(I), u = I.utilisationPct / 100, cash = C.breakdown.cash;
  const fullKg = C.annualKg / u, purchasedT = F.feeds.reduce((s, f) => s + (f.purchaseT || 0), 0);
  const grossGap = D.cascade != null && D.pipeline != null ? Math.max(0, (D.cascade + D.credit.cascade) - (D.pipeline + D.credit.pipeline)) : 0;
  const DG1 = digestateBalance(I, F, 1);
  const fomKg = fomNetInrPerKg();
  return { I, C, D, u, fullKg, cash, purchasedT, grossGap, digestateT: DG1.digestateT, fomNetAnnual: (fomKg || 0) * (C.annualKg / u), potentialFomT: DG1.potentialFomT || 0 };
}

/** Runs one scenario. knobs: feedMult and steadyUtil override for break-even searches. */
export function cashflow(raw, sc = SCENARIOS.base, knobs = {}, P = prepare(raw, sc)) {
  if (!P) return { ok: false, reason: 'Economics incomplete' };
  const { I, C, D, u, fullKg, cash, grossGap } = P;
  // Ops horizon covers plant life and loan tenor so sculpt/equal can clear debt at tenor end.
  const plantYears = Math.max(1, I.years || 15);
  const loanYearsN = Math.max(1, I.loanYears || 10);
  const M = CF.constructionMonths, ops = Math.max(plantYears, loanYearsN) * 12, T = M + ops, r = I.interestPct / 1200, rb = (I.interestPct + CF.bridgeSpreadPct) / 1200;
  // Absolute utilisation (bad year / Output 80%) overrides relative output shocks.
  const absUtil = sc.outputAbsUtil != null ? sc.outputAbsUtil : null;
  const outShock = absUtil != null ? 0 : (sc.output != null ? sc.output : (sc.yield || 0));
  const y = 1 + outShock;
  const steady = knobs.steadyUtil ?? (absUtil != null ? absUtil : u);
  const feedMult = (1 + (sc.feed || 0)) * (knobs.feedMult ?? 1), powerMult = 1 + (sc.power || 0);
  // Model 8.7: base already includes sales 3% + credit 1%; downside applies bad-year shocks on that net.
  const priceKg0 = C.priceKg * (1 + (sc.price || 0));
  const taxPct = (CF.corporateTaxPct || 0) / 100;
  // Model 8.7.1: line-item monthly bases (₹/mo at nameplate annual kg); escalated per cashflow.escalation{}.
  const labourMonth0 = (cash.labour || 0) * C.annualKg / 12;
  const repairsMonth0 = (cash.maintenance || 0) * C.annualKg / 12;
  const powerDemandMonth0 = (cash.powerDemand || 0) * powerMult * C.annualKg / 12;
  const otherMonth0 = (cash.other || 0) * C.annualKg / 12;
  const chemKg = OPEX?.chemicalsInrPerKg ?? 1.8;
  const chemMonth0 = Math.min(otherMonth0, chemKg * C.annualKg / 12);
  const adminInsMonth0 = Math.max(0, otherMonth0 - chemMonth0);
  const powerEnergyKg = (cash.powerEnergy || 0) * powerMult;
  const waterKg = cash.water || 0;
  const creditKg = (cash.creditAllowance || 0) + (sc.noDeliveryPay ? (C.downside?.lostCreditKg || 0) : 0);
  const blendedDelKg = cash.delivery || 0;
  const deliveryKgFor = () => blendedDelKg;
  const feedFullMonth = (cash.feedstock || 0) * C.annualKg / u / 12;
  const disposalFullMonth = sc.fomZero
    ? (P.potentialFomT || P.digestateT) * DISPOSAL_INR_T / 12
    : (cash.digestateDisposal || 0) * C.annualKg / u / 12;
  // FOM sales: modelled net income (or manual manureNetLakhYr); fomZero zeroes it and disposes all product.
  const manureFullMonth = sc.fomZero ? 0
    : (I.manualOverrides?.manureNetLakhYr ? I.manureNetLakhYr * 1e5 : (P.fomNetAnnual || 0)) / 12;
  const stateMonth = sc.noState ? 0 : C.capitalAid.stateAnnual * 1e7 / 12, stateMonths = C.capitalAid.stateYears * 12;

  const capex = C.fundedCapitalCr * 1e7, debtFacility = C.debtCr * 1e7, aidPlanned = C.aidCr * 1e7;
  // Straight-line depreciation on net-of-aid capex over 15 years (taxable = CFADS − interest − dep).
  const DEP_YEARS = 15;
  const depMonth = Math.max(0, capex) / (DEP_YEARS * 12);
  // Model 8.7: year-1 70%, year-2 85%, then steady (90% base / 80% bad-year).
  const y1Util = (OPERATING_BASE?.year1 ?? 70) / 100;
  const y2Util = (OPERATING_BASE?.year2 ?? 85) / 100;
  const ramp = k => {
    const yr = Math.ceil(k / 12);
    const target = yr <= 1 ? y1Util : yr === 2 ? y2Util : steady;
    return Math.min(steady, target);
  };
  let y1 = 0; for (let k = 1; k <= 12; k++) y1 += ramp(k) / 12;
  // The final tranche scales with the first-year plant load factor actually achieved.
  const userGrant = C.aidSource === 'entered grant';
  const A = capitalAid(I, null, y1), cap = A.central > 0 ? Math.min(1, C.fundedCapitalCr / A.central) : 0;
  const tranches = userGrant ? C.aidSchedule : A.tranches.map(t => ({ monthFromCod: t.monthFromCod, cr: t.cr * cap }));
  const delay = sc.aidDelayMonths || 0, receipts = new Array(T + 1).fill(0);
  for (const t of tranches) receipts[Math.min(T, Math.max(0, M + t.monthFromCod + delay))] += t.cr * 1e7;
  const releaseMonth = Math.min(T, M + Math.max(...tranches.map(t => t.monthFromCod)) + delay);

  // Model 9.3 / 9.3.1: structure-tester overrides (defaults = library cashflow priors).
  const moratorium = Number.isFinite(+I.moratoriumMonthsFromCod)
    ? Math.max(0, Math.round(+I.moratoriumMonthsFromCod))
    : (CF.moratoriumMonthsFromCod ?? CF.moratoriumMonths ?? 6);
  const dsraMonths = Number.isFinite(+I.dsraMonths)
    ? Math.max(0, +I.dsraMonths)
    : (CF.dsraMonths ?? 0);
  const sculpted = I.repaymentMode === 'sculpted';
  const targetCover = Number.isFinite(+I.targetCover) && +I.targetCover > 0
    ? +I.targetCover
    : (CF.minDscr ?? 1.3);
  const loanMonths = Math.max(1, Math.round((I.loanYears || 10) * 12));
  // 9.3.1: sculpt schedule is fixed from BASE CFADS (or knobs.fixedPrincipalSchedule).
  // Probe pass (_probeCfads) records CFADS with zero principal for schedule design.
  const probeCfads = !!knobs._probeCfads;
  let fixedPrincipalSchedule = knobs.fixedPrincipalSchedule || null;
  if (sculpted && !fixedPrincipalSchedule && !probeCfads && !knobs._buildingSculpt) {
    const baseP = prepare(raw, SCENARIOS.base);
    const probe = cashflow(raw, SCENARIOS.base, { ...knobs, _probeCfads: true, _buildingSculpt: true }, baseP);
    if (probe?.ok && probe.cfadsByOpsMonth) {
      fixedPrincipalSchedule = buildSculptedPrincipalSchedule({
        cfadsByOpsMonth: probe.cfadsByOpsMonth,
        debt0: probe.debtAtCod || 0,
        monthlyRate: r,
        moratoriumMonths: moratorium,
        loanMonths,
        targetCover,
      });
    }
  }
  const project = new Array(T).fill(0), equity = new Array(T).fill(0), equityPostTax = new Array(T).fill(0), years = [];
  let debt = 0, bridge = 0, aidCash = 0, bg = 0, rec = 0, inv = 0, pay = 0, principal = 0, dsra = 0, dsraFunded = 0, taxLossCarry = 0;
  let debtAtCod = 0;
  const cfadsByOpsMonth = {};
  for (let m = 0; m < T; m++) {
    let p = 0, e = 0, taxPaid = 0;
    // Construction draws, debt pro rata with capitalised interest, aid share bridged until received.
    if (m < M) {
      const draw = capex * CF.drawByQuarter[Math.floor(m / 3)] / 3, debtDraw = capex > 0 ? draw * debtFacility / capex : 0, aidPart = capex > 0 ? draw * aidPlanned / capex : 0;
      debt += debtDraw + debt * r;
      const fromAid = Math.min(aidCash, aidPart), bridgeDraw = aidPart - fromAid;
      aidCash -= fromAid; bridge += bridgeDraw;
      p -= draw; e += -draw + debtDraw + bridgeDraw + fromAid;
    }
    if (m === M && aidCash) { e += aidCash; aidCash = 0; }
    if (m === M) debtAtCod = debt;
    // DSRA funded at COD from equity (months of post-moratorium debt service).
    if (m === M && dsraMonths > 0 && debt > 0) {
      const amortMonths = Math.max(1, loanMonths - moratorium);
      const monthlyPrincipal = debt / amortMonths;
      const monthlyService = debt * r + monthlyPrincipal;
      dsraFunded = monthlyService * dsraMonths;
      dsra = dsraFunded;
      e -= dsraFunded;
    }
    const receipt = receipts[m];
    if (receipt) {
      const repay = Math.min(bridge, receipt); bridge -= repay; p += receipt; e += receipt - repay;
      if (m < M) { aidCash += receipt - repay; e -= receipt - repay; }
      if (m < releaseMonth) { bg += receipt; e -= receipt * BANK_GUARANTEE.cashMarginShare; }
    }
    if (m === releaseMonth && bg) { e += bg * BANK_GUARANTEE.cashMarginShare; bg = 0; if (bridge) { e -= bridge; bridge = 0; } }
    e -= bridge * rb + bg * BANK_GUARANTEE.feePctYr / 1200;
    if (m >= M) {
      const k = m - M + 1, util = ramp(k), kg = fullKg / 12 * util * y;
      const opYear = Math.ceil(k / 12);
      const eLab = escAt(ESC.labour ?? 5, opYear);
      const eAdmin = escAt(ESC.admin ?? 5, opYear);
      const eNapier = escAt(ESC.napier ?? 3, opYear);
      const ePower = escAt(ESC.power ?? 3, opYear);
      const eChem = escAt(ESC.chemicals ?? 3, opYear);
      const eRep = escAt(ESC.repairs ?? 3, opYear);
      const eWater = escAt(ESC.water ?? 3, opYear);
      const fixedMonth = labourMonth0 * eLab + repairsMonth0 * eRep + powerDemandMonth0 * ePower
        + chemMonth0 * eChem + adminInsMonth0 * eAdmin;
      const priceKg = gasPriceKg(priceKg0, k);
      const revenue = kg * priceKg + manureFullMonth * util;
      const opex = fixedMonth
        + kg * (powerEnergyKg * ePower + waterKg * eWater + creditKg + deliveryKgFor(k))
        + feedFullMonth * feedMult * util * eNapier
        + disposalFullMonth * util * eChem;
      const state = k <= stateMonths ? stateMonth : 0;
      const feedMonth = feedFullMonth * feedMult * util;
      const nRec = revenue * I.buyerPaymentDays / 30, nInv = feedMonth * I.seasonalBufferDays / 30, nPay = feedMonth * I.farmerPaymentDays / 30;
      let dWc = (nRec - rec) + (nInv - inv) - (nPay - pay); rec = nRec; inv = nInv; pay = nPay;
      if (m === T - 1) dWc -= rec + inv - pay;
      const cfo = revenue - opex + state - dWc; // CFADS pre-tax for DSCR (DSRA never inside cover)
      cfadsByOpsMonth[k] = cfo;
      // Moratorium from COD: interest is serviced; principal starts after moratoriumMonthsFromCod.
      // Equal: fixed monthly principal. Sculpted (9.3.1): FIXED schedule from base CFADS — never re-sculpt per scenario.
      if (k === 1 && !sculpted) principal = debt / Math.max(1, loanMonths - moratorium);
      const interest = debt * r;
      let amort = 0;
      if (!probeCfads && k > moratorium && debt > 0 && k <= loanMonths) {
        if (sculpted && fixedPrincipalSchedule) {
          amort = Math.max(0, Math.min(debt, fixedPrincipalSchedule[k] || 0));
        } else if (!sculpted) {
          amort = Math.min(debt, principal);
        }
      }
      // Last amortisation month clears any residual so balance is exactly 0 at tenor end.
      if (!probeCfads && sculpted && k === loanMonths && debt > 0) {
        amort = debt;
      }
      const service = interest + amort;
      debt -= amort; if (debt < 1) debt = 0;
      // Year-1 (and any) CFADS shortfall draws the DSRA before equity (liquidity only).
      let shortfall = 0, fromDsra = 0;
      if (cfo < service) {
        shortfall = service - cfo;
        fromDsra = Math.min(dsra, shortfall);
        dsra -= fromDsra;
      }
      p += cfo; e += cfo - service + fromDsra;
      // Terminal DSRA release to equity on last ops month.
      if (m === T - 1 && dsra > 0) { e += dsra; dsra = 0; }
      // Screening post-tax: taxable = CFADS − interest − straight-line dep (15 yr, net-of-aid), with loss carry-forward.
      let taxableIncome = cfo - interest - depMonth;
      if (taxableIncome < 0) { taxLossCarry += -taxableIncome; taxableIncome = 0; }
      else if (taxLossCarry > 0) {
        const used = Math.min(taxLossCarry, taxableIncome);
        taxableIncome -= used; taxLossCarry -= used;
      }
      const taxDue = taxPct > 0 ? Math.max(0, taxableIncome) * taxPct : 0;
      taxPaid = Math.max(0, Math.min(Math.max(0, e), taxDue));
      const yi = Math.floor((k - 1) / 12);
      years[yi] ??= { cfads: 0, service: 0, kg: 0, interest: 0, principal: 0, debtEnd: 0 };
      years[yi].cfads += cfo; years[yi].service += service; years[yi].kg += kg;
      years[yi].interest += interest; years[yi].principal += amort; years[yi].debtEnd = debt;
    }
    // Every equity flow (aid, bridge, DSRA, terminal, ops) is mirrored; tax deducted only from post-tax series.
    project[m] = p;
    equity[m] = e;
    equityPostTax[m] = e - taxPaid;
  }
  let cum = 0, peak = 0, payback = null;
  equity.forEach((v, m) => { cum += v; peak = Math.max(peak, -cum); if (payback == null && cum >= 0 && m >= M) payback = (m + 1) / 12; });
  const dscrRows = years.map((x, i) => ({ year: i + 1, dscr: x.service > 1000 ? x.cfads / x.service : null, cfads: x.cfads, service: x.service })).filter(x => x.dscr != null);
  const dscrs = dscrRows.map(x => x.dscr);
  const postRampRows = dscrRows.filter(x => x.year > 1);
  const postRampDscrs = postRampRows.map(x => x.dscr);
  const minIdx = dscrs.length ? dscrs.indexOf(Math.min(...dscrs)) : -1;
  const minPostIdx = postRampDscrs.length ? postRampDscrs.indexOf(Math.min(...postRampDscrs)) : -1;
  const year1 = years[0], y1Shortfall = year1 && year1.service > year1.cfads ? year1.service - year1.cfads : 0;
  const year3 = years[2];
  return {
    ok: true, label: sc.label, months: T, project, equity, equityPostTax, years,
    projectIrr: irr(project), equityIrr: irr(equity), equityIrrPostTax: irr(equityPostTax),
    irrLabel: CF.labelIrr || 'pre-tax screening', corporateTaxPct: CF.corporateTaxPct || 25.17,
    projectNpvCr: npvAt(project, CF.discountRatePct) / 1e7, equityNpvCr: npvAt(equity, CF.discountRatePct) / 1e7,
    minDscr: dscrs.length ? Math.min(...dscrs) : null,
    minDscrPostRamp: postRampDscrs.length ? Math.min(...postRampDscrs) : null,
    minDscrYear: minIdx >= 0 ? dscrRows[minIdx].year : null,
    minDscrPostRampYear: minPostIdx >= 0 ? postRampRows[minPostIdx].year : null,
    avgDscr: dscrs.length ? dscrs.reduce((a, b) => a + b, 0) / dscrs.length : null,
    dsraCr: dsraFunded / 1e7, dsraRemainingCr: dsra / 1e7, year1ShortfallCr: y1Shortfall / 1e7,
    year3CfadsCr: year3 ? year3.cfads / 1e7 : null,
    year3DebtServiceCr: year3 ? year3.service / 1e7 : null,
    peakEquityCr: peak / 1e7, paybackYears: payback, firstYearPlf: y1, aidReceivedCr: receipts.reduce((a, b) => a + b, 0) / 1e7,
    moratoriumMonthsFromCod: moratorium, depMonth, outputAbsUtil: absUtil,
    debtAtCod, cfadsByOpsMonth,
    principalSchedule: fixedPrincipalSchedule,
    repaymentMode: sculpted ? 'sculpted' : 'equal',
    targetCover, loanMonths,
  };
}

function solve(f, lo, hi) {
  const flo = f(lo), fhi = f(hi);
  if (flo == null || fhi == null || flo * fhi > 0) return null;
  for (let n = 0; n < 24; n++) { const mid = (lo + hi) / 2, fm = f(mid); if (flo * fm <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

/** Bad-year post-ramp debt cover for a patched input set (no investmentCase memo). */
function badYearCoverOf(raw, patch = {}) {
  const next = {
    ...raw,
    ...patch,
    manualOverrides: {
      ...(raw.manualOverrides || {}),
      ...Object.fromEntries(Object.keys(patch).map(k => [k, true])),
    },
  };
  const R = cashflow(next, SCENARIOS.downside);
  return R?.ok ? roundCover(R.minDscrPostRamp ?? R.minDscr) : null;
}

/**
 * Model 9.1.1 — one lever at a time to close a bad-year cover gap.
 * Each fix is independent (not stacked). Empty when bad-year cover already passes.
 */
export function bankabilityFixes(raw, {
  badCover,
  minBad = CF.minDscrBadYear ?? 1.0,
  badYearRun = null,
  baseEconomics = null,
} = {}) {
  if (badCover == null || !Number.isFinite(badCover) || coverMeets(badCover, minBad)) return [];
  const I0 = normaliseInputs(raw);
  const C0 = baseEconomics || economics(I0, { computeBreakEven: false });
  const BY = badYearRun || cashflow(raw, SCENARIOS.downside);
  const fixes = [];

  // 1) Extra equity (₹ cr) — minimum debt replaced with equity so bad-year cover ≥ minBad.
  {
    const debt0 = C0.debtCr;
    const coverOk = (share, cover) => {
      // Zero debt has no DSCR — treat as cleared for this lever.
      if (share < 1e-9) return true;
      return coverMeets(cover, minBad);
    };
    // Highest debtSharePct that still clears (least equity injected).
    let lo = 0, hi = I0.debtSharePct, best = null;
    for (let n = 0; n < 24; n++) {
      const mid = (lo + hi) / 2;
      const cover = badYearCoverOf(raw, { debtSharePct: mid });
      if (coverOk(mid, cover)) { best = mid; lo = mid; }
      else hi = mid;
    }
    if (best != null) {
      const C1 = economics({
        ...I0, debtSharePct: best,
        manualOverrides: { ...I0.manualOverrides, debtSharePct: true },
      }, { computeBreakEven: false });
      const extra = Math.max(0, debt0 - C1.debtCr);
      if (extra > 1e-6) {
        fixes.push({
          id: 'extra_equity',
          label: 'Extra equity',
          unit: 'Rs cr',
          value: +extra.toFixed(3),
          closes: 'bad_year_cover',
        });
      }
    }
  }

  // 2) Loan tenor (years) — lengthen amortisation alone.
  {
    const start = Math.max(1, Math.ceil(I0.loanYears));
    let found = null;
    for (let y = start + 1; y <= 30; y++) {
      const cover = badYearCoverOf(raw, { loanYears: y });
      if (coverMeets(cover, minBad)) { found = y; break; }
    }
    if (found != null) {
      fixes.push({
        id: 'loan_tenor',
        label: 'Loan tenor',
        unit: 'years',
        value: found,
        closes: 'bad_year_cover',
      });
    }
  }

  // 3) Debt-service reserve (months) — months of service equal to the worst post-ramp CFADS gap.
  {
    const rows = (BY?.years || [])
      .map((y, i) => ({ year: i + 1, ...y }))
      .filter(y => y.year > 1 && y.service > 1000);
    let months = null;
    if (rows.length) {
      const worst = rows.reduce((a, b) => {
        const da = a.service > 0 ? a.cfads / a.service : Infinity;
        const db = b.service > 0 ? b.cfads / b.service : Infinity;
        return da <= db ? a : b;
      });
      const gap = Math.max(0, worst.service * minBad - worst.cfads);
      const monthly = worst.service / 12;
      if (monthly > 0 && gap > 0) months = Math.ceil(gap / monthly * 10) / 10;
    } else if (Number.isFinite(badCover) && badCover > 0) {
      months = Math.ceil((minBad - badCover) * 12 * 10) / 10;
    }
    if (months != null && months > 0) {
      fixes.push({
        id: 'debt_service_reserve',
        label: 'Debt-service reserve',
        unit: 'months',
        value: months,
        closes: 'bad_year_cover',
      });
    }
  }

  // 4) Bad-year margin needed (₹/kg) — absolute margin that would clear minBad cover.
  {
    const rows = (BY?.years || [])
      .map((y, i) => ({ year: i + 1, ...y }))
      .filter(y => y.year > 1 && y.service > 1000 && y.kg > 0);
    const badMargin = C0.downside?.badYear?.marginKg ?? C0.downsideMargin;
    let needed = null;
    if (rows.length && Number.isFinite(badMargin)) {
      const worst = rows.reduce((a, b) => {
        const da = a.service > 0 ? a.cfads / a.service : Infinity;
        const db = b.service > 0 ? b.cfads / b.service : Infinity;
        return da <= db ? a : b;
      });
      const gap = Math.max(0, worst.service * minBad - worst.cfads);
      needed = badMargin + gap / worst.kg;
    } else if (Number.isFinite(badMargin) && Number.isFinite(badCover) && badCover > 0 && C0.debtService > 0 && C0.annualKg > 0) {
      const gap = Math.max(0, C0.debtService * minBad - C0.debtService * badCover);
      needed = badMargin + gap / C0.annualKg;
    }
    if (needed != null && Number.isFinite(needed)) {
      fixes.push({
        id: 'bad_year_margin',
        label: 'Bad-year margin needed',
        unit: 'Rs/kg',
        value: +needed.toFixed(2),
        closes: 'bad_year_cover',
      });
    }
  }

  return fixes;
}

/** All scenarios, break-evens at equity NPV = 0 (base) and the screening bankability decision. */
const memo = new Map();
export function investmentCase(raw) {
  const key = JSON.stringify(raw);
  if (memo.has(key)) return memo.get(key);
  const out = computeCase(raw);
  memo.set(key, out); if (memo.size > 24) memo.delete(memo.keys().next().value);
  return out;
}
function computeCase(raw) {
  // Build unique scenario keys so stress/p90 alias is not double-run.
  const keys = [...new Set(['base', 'upside', 'downside', 'acpOff', 'subsidyDelay', 'fomZero', 'stress'])];
  // 9.3.1: build sculpt schedule once on base, reuse for every scenario.
  const baseFirst = cashflow(raw, SCENARIOS.base);
  const sharedKnobs = baseFirst?.principalSchedule
    ? { fixedPrincipalSchedule: baseFirst.principalSchedule }
    : {};
  const runs = Object.fromEntries(keys.map(k => [
    k,
    k === 'base' ? baseFirst : cashflow(raw, SCENARIOS[k], sharedKnobs),
  ]));
  runs.p90 = runs.stress; // export alias for saved assessments
  const B = runs.base;
  if (!B.ok) return { ok: false, reason: B.reason, scenarios: runs, fixes: [], bankability: { fixes: [] } };
  const P = prepare(raw, SCENARIOS.base), I = P.I;
  const npv = knobs => cashflow(raw, SCENARIOS.base, { ...sharedKnobs, ...knobs }, P).equityNpvCr;
  const feedMult = solve(m => npv({ feedMult: m }), 0, 5);
  const avgFeedPrice = P.purchasedT > 0 ? P.C.annualFeedstockCost / (P.purchasedT * P.u) : null;
  const breakEvenUtil = solve(x => npv({ steadyUtil: x }), 0.05, 1);
  const available = I.availableEquityCr;
  // Model 9.0: bankability = base debt cover ≥ 1.3 AND bad-year cover ≥ 1.0.
  // Combined stress is shown for information only (not a pass/fail test).
  // Model 9.3.1: compare covers after rounding to 2 decimals.
  const equityEntered = I.manualOverrides?.availableEquityCr === true;
  const baseCover = B.ok ? roundCover(B.minDscrPostRamp ?? B.minDscr) : null;
  const badYear = runs.downside;
  const badCover = badYear?.ok ? roundCover(badYear.minDscrPostRamp ?? badYear.minDscr) : null;
  const minBase = CF.minDscr ?? 1.3;
  const minBad = CF.minDscrBadYear ?? 1.0;
  const baseOk = coverMeets(baseCover, minBase);
  const badOk = coverMeets(badCover, minBad);
  const dscrOk = baseOk && badOk;
  const stress = runs.stress;
  const y1Gap = B.ok ? (B.year1ShortfallCr || 0) : 0;
  const equityCushion = equityEntered ? Math.max(0, available - B.peakEquityCr) : 0;
  const y1Ok = y1Gap <= (B.dsraCr || 0) + equityCushion + 1e-9;
  const equityOk = !equityEntered || B.peakEquityCr <= available;
  const reasons = [
    !baseOk && `Base debt cover ${baseCover == null ? 'not computed' : baseCover.toFixed(2)} < ${minBase}`,
    baseOk && !badOk && `Bad-year debt cover ${badCover == null ? 'not computed' : badCover.toFixed(2)} < ${minBad}`,
    dscrOk && !y1Ok && `Year-1 cash shortfall ₹${y1Gap.toFixed(2)} Cr not covered by DSRA/equity`,
    !equityOk && `peak equity ₹${B.peakEquityCr.toFixed(1)} Cr > available ₹${available.toFixed(1)} Cr`,
  ].filter(Boolean);
  const bankable = dscrOk && y1Ok && equityOk;
  const decision = bankable ? 'Bankable on screening' : 'Not bankable on screening';
  // Model 9.1.1: independent fix-it lines when bad-year cover fails.
  const fixes = bankabilityFixes(raw, {
    badCover, minBad, badYearRun: badYear, baseEconomics: P.C,
  });
  const bankability = {
    bankable, decision, reasons,
    baseDebtCover: baseCover, badYearDebtCover: badCover,
    minDscrRequired: minBase, minDscrBadYear: minBad,
    fixes,
  };
  return {
    ok: true, scenarios: runs, availableEquityCr: available, equityEntered, equityRequiredCr: B.peakEquityCr,
    minDscrRequired: minBase, minDscrBadYear: minBad, discountRatePct: CF.discountRatePct,
    baseDebtCover: baseCover, badYearDebtCover: badCover,
    stressDebtCover: stress?.ok ? (stress.minDscrPostRamp ?? stress.minDscr) : null,
    stressInformational: true,
    breakEven: { feedMultiplier: feedMult, feedPriceInrT: feedMult != null && avgFeedPrice != null ? feedMult * avgFeedPrice : null, avgFeedPriceInrT: avgFeedPrice, utilisationPct: breakEvenUtil == null ? null : breakEvenUtil * 100 },
    bankable, decision, reasons, fixes, bankability,
  };
}

/** Compact figures kept with a saved site. */
export const investmentSummary = V => V?.ok ? {
  equityNpvCr: V.scenarios.base.equityNpvCr, equityIrr: V.scenarios.base.equityIrr, projectIrr: V.scenarios.base.projectIrr,
  minDscrP90: V.scenarios.stress?.minDscrPostRamp ?? V.scenarios.p90?.minDscrPostRamp ?? V.scenarios.stress?.minDscr,
  minDscrPostRampStress: V.scenarios.stress?.minDscrPostRamp ?? null,
  peakEquityCr: V.scenarios.base.peakEquityCr, decision: V.decision, bankable: V.bankable,
} : null;
