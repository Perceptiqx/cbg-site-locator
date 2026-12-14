/**
 * Model 9.3.1 — loan structure tester (Money tab, under loan cover).
 * Editable debt / interest / tenor / moratorium / DSRA / equal vs sculpted.
 * Sculpt principal is fixed from base CFADS (cashflow.js); DSRA never inside cover.
 */
import { normaliseInputs, economics } from './engine.js';
import { investmentCase, cashflow, SCENARIOS, roundCover, coverMeets } from './cashflow.js';
import { CASHFLOW } from './config/model-config.js';

const fin = Number.isFinite;
const CF = CASHFLOW;

/** Defaults = current model priors. */
export function defaultLoanStructure(I = {}) {
  return {
    debtSharePct: fin(I.debtSharePct) ? I.debtSharePct : 70,
    interestPct: fin(I.interestPct) ? I.interestPct : 10,
    loanYears: fin(I.loanYears) ? I.loanYears : 10,
    moratoriumMonths: fin(I.moratoriumMonthsFromCod)
      ? I.moratoriumMonthsFromCod
      : (CF.moratoriumMonthsFromCod ?? CF.moratoriumMonths ?? 12),
    dsraMonths: fin(I.dsraMonths) ? I.dsraMonths : (CF.dsraMonths ?? 6),
    repayment: I.repaymentMode === 'sculpted' ? 'sculpted' : 'equal',
    targetCover: fin(I.targetCover) ? I.targetCover : (CF.minDscr ?? 1.3),
  };
}

/** Apply structure onto a clone of basis inputs (manualOverrides locked). */
export function inputsWithStructure(raw, structure = {}) {
  const s = { ...defaultLoanStructure(raw), ...structure };
  const base = typeof structuredClone === 'function' ? structuredClone(raw) : JSON.parse(JSON.stringify(raw));
  return normaliseInputs({
    ...base,
    debtSharePct: s.debtSharePct,
    interestPct: s.interestPct,
    loanYears: s.loanYears,
    moratoriumMonthsFromCod: s.moratoriumMonths,
    dsraMonths: s.dsraMonths,
    repaymentMode: s.repayment === 'sculpted' ? 'sculpted' : 'equal',
    targetCover: s.targetCover,
    manualOverrides: {
      ...(base.manualOverrides || {}),
      debtSharePct: true,
      interestPct: true,
      loanYears: true,
      moratoriumMonthsFromCod: true,
      dsraMonths: true,
      repaymentMode: true,
      targetCover: true,
    },
  });
}

/**
 * Re-run CF for a structure. Returns covers, equity, IRR, bankable, annual schedule.
 */
export function evaluateLoanStructure(raw, structure = {}) {
  const s = { ...defaultLoanStructure(raw), ...structure };
  const I = inputsWithStructure(raw, s);
  const V = investmentCase(I);
  const C = economics(I, { computeBreakEven: false });
  const base = V.scenarios?.base;
  const bad = V.scenarios?.downside;
  const schedule = annualLoanSchedule(I, base);
  const totalBuild = C.upfrontCr;
  const loanCr = C.debtCr;
  const grantCr = C.aidCr;
  const equityAtCloseCr = fin(totalBuild) && fin(loanCr) && fin(grantCr)
    ? totalBuild - loanCr - grantCr
    : null;
  const baseCover = roundCover(V.baseDebtCover ?? (base?.ok ? (base.minDscrPostRamp ?? base.minDscr) : null));
  const badYearCover = roundCover(V.badYearDebtCover ?? (bad?.ok ? (bad.minDscrPostRamp ?? bad.minDscr) : null));
  return {
    structure: s,
    ok: !!V.ok,
    bankable: !!V.bankable,
    decision: V.decision || null,
    reasons: V.reasons || [],
    baseCover,
    badYearCover,
    equityAtCloseCr,
    peakEquityCr: V.equityRequiredCr ?? base?.peakEquityCr ?? null,
    equityIrr: base?.equityIrrPostTax ?? null,
    projectIrr: base?.projectIrr ?? null,
    dsraCr: base?.dsraCr ?? null,
    schedule,
    principalSchedule: base?.principalSchedule || null,
    investment: V,
  };
}

/** Annual principal / interest / CFADS / cover / balance from a cashflow run. */
export function annualLoanSchedule(raw, baseRun = null) {
  const R = baseRun?.ok ? baseRun : cashflow(raw, SCENARIOS.base);
  if (!R?.ok || !Array.isArray(R.years)) return [];
  return R.years.map((y, i) => ({
    year: i + 1,
    cfadsCr: fin(y.cfads) ? y.cfads / 1e7 : null,
    interestCr: fin(y.interest) ? y.interest / 1e7 : null,
    principalCr: fin(y.principal) ? y.principal / 1e7 : null,
    serviceCr: fin(y.service) ? y.service / 1e7 : null,
    cover: fin(y.service) && y.service > 0 && fin(y.cfads) ? y.cfads / y.service : null,
    debtEndCr: fin(y.debtEnd) ? y.debtEnd / 1e7 : null,
  }));
}

/**
 * Search tenor 10–20y, moratorium 6–24m, debt 50–75%, equal vs sculpted —
 * singly then combined. Return up to 3 passers needing least extra equity
 * (vs default peak equity), or { none: true }.
 * Covers compared after rounding to 2 decimals.
 */
export function findPassingStructures(raw, {
  targetBase = CF.minDscr ?? 1.3,
  targetBad = CF.minDscrBadYear ?? 1.0,
  limit = 3,
} = {}) {
  const baseline = evaluateLoanStructure(raw, defaultLoanStructure(raw));
  const basePeak = baseline.peakEquityCr;
  const baseEquityAtClose = baseline.equityAtCloseCr;
  const tenors = [10, 12, 14, 15, 16, 18, 20];
  const moratoria = [6, 12, 18, 24];
  const debts = [50, 55, 60, 65, 70, 75];
  const modes = ['equal', 'sculpted'];

  const seen = new Set();
  const candidates = [];

  const push = (patch) => {
    const key = JSON.stringify(patch);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(patch);
  };

  const d0 = defaultLoanStructure(raw);
  for (const y of tenors) push({ ...d0, loanYears: y });
  for (const m of moratoria) push({ ...d0, moratoriumMonths: m });
  for (const debt of debts) push({ ...d0, debtSharePct: debt });
  for (const repayment of modes) push({ ...d0, repayment });

  for (const y of [12, 15, 18, 20]) {
    for (const m of [6, 12, 18, 24]) {
      for (const debt of [50, 60, 70, 75]) {
        for (const repayment of modes) {
          push({ ...d0, loanYears: y, moratoriumMonths: m, debtSharePct: debt, repayment });
        }
      }
    }
  }

  const passers = [];
  for (const patch of candidates) {
    const r = evaluateLoanStructure(raw, patch);
    const baseOk = coverMeets(r.baseCover, targetBase);
    const badOk = coverMeets(r.badYearCover, targetBad);
    if (!(r.bankable || (baseOk && badOk))) continue;
    const extraEquity = fin(r.peakEquityCr) && fin(basePeak)
      ? Math.max(0, r.peakEquityCr - basePeak)
      : (fin(r.peakEquityCr) ? r.peakEquityCr : 999);
    const extraEquityAtClose = fin(r.equityAtCloseCr) && fin(baseEquityAtClose)
      ? Math.max(0, r.equityAtCloseCr - baseEquityAtClose)
      : null;
    const equityNeed = fin(r.peakEquityCr) ? r.peakEquityCr : 999;
    passers.push({
      ...r,
      extraEquityCr: extraEquity,
      extraEquityAtCloseCr: extraEquityAtClose,
      equityNeed,
      label: structureLabel(r.structure),
    });
  }

  passers.sort((a, b) => {
    if (a.equityNeed !== b.equityNeed) return a.equityNeed - b.equityNeed;
    if (a.extraEquityCr !== b.extraEquityCr) return a.extraEquityCr - b.extraEquityCr;
    return (b.badYearCover || 0) - (a.badYearCover || 0);
  });

  const uniq = [];
  const ukey = new Set();
  for (const p of passers) {
    const k = `${p.structure.debtSharePct}|${p.structure.loanYears}|${p.structure.moratoriumMonths}|${p.structure.repayment}`;
    if (ukey.has(k)) continue;
    ukey.add(k);
    uniq.push(p);
    if (uniq.length >= limit) break;
  }

  if (!uniq.length) {
    return {
      none: true,
      message: 'None in range — no tenor/moratorium/debt/repayment mix in the search grid clears base ≥1.3× and bad-year ≥1.0×.',
      baseline,
      passers: [],
    };
  }
  return { none: false, message: null, baseline, passers: uniq };
}

export function structureLabel(s) {
  if (!s) return '—';
  const mode = s.repayment === 'sculpted' ? `sculpted to ${Number(s.targetCover || 1.3).toFixed(2)}×` : 'equal principal';
  return `${s.debtSharePct}% debt · ${s.interestPct}% · ${s.loanYears}y · mora ${s.moratoriumMonths}m · DSRA ${s.dsraMonths}m · ${mode}`;
}

export { defaultLoanStructure as loanDefaults, roundCover, coverMeets };
