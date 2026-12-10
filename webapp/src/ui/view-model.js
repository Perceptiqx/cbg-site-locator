/**
 * Model 8.8 view-model: maps evaluateSite() output → screen field objects.
 * Screens must not recompute economics; they read these fields.
 * No HTML / layout here — mockups are the source of truth for copy and structure.
 */
import { COST_LABELS } from '../summary-ui.js';
import { SITE_WEIGHTS } from '../sitescore.js';
import { moneyBand, scoreBand } from './score-band.js';

const fin = v => Number.isFinite(v);
const PART_KEYS = ['economics', 'offtake', 'feedstock', 'water', 'power'];
const PART_PLAIN = {
  economics: { label: 'Cost & margin', go: 'money' },
  offtake: { label: 'Selling the gas', go: 'site-gas' },
  feedstock: { label: 'Napier grass', go: 'site-napier' },
  water: { label: 'Water', go: 'site-water' },
  power: { label: 'Power', go: 'site-power' },
};

/**
 * Price-to-profit rows from basis economics.
 * Credits (FOM sales, state incentive, delivery payments) are signed positive;
 * costs negative; gas price positive. Sum of `valueKg` equals margin within rounding.
 */
export function priceToProfitRows(C) {
  if (!C || !fin(C.priceKg) || !fin(C.marginKg)) return { rows: [], marginKg: null, sumKg: null };
  const rows = [];
  const push = (id, label, valueKg, kind) => {
    if (!fin(valueKg) || Math.abs(valueKg) < 0.005) return;
    rows.push({ id, label, valueKg, kind });
  };

  push('gasPrice', 'Gas price', C.priceKg, 'price');

  const bd = C.breakdown || {};
  for (const [group, labels] of Object.entries(COST_LABELS)) {
    const block = bd[group] || {};
    for (const [id, label] of Object.entries(labels)) {
      const raw = block[id];
      if (!fin(raw) || Math.abs(raw) < 0.005) continue;
      // fomSales is stored as a negative cash line (income); expose as a credit.
      if (id === 'fomSales') {
        push(id, label, -raw, 'credit');
        continue;
      }
      push(id, label, -raw, 'cost');
    }
  }

  if (fin(C.stateCreditKg) && C.stateCreditKg > 0) {
    push('stateCredit', `State capital incentive (${C.capitalAid?.state || C.capitalAid?.stateLabel || 'state'})`, C.stateCreditKg, 'credit');
  }
  // Delivery payment already nets into delivery cost in breakdown; do not double-count.

  const sumKg = rows.reduce((s, r) => s + r.valueKg, 0);
  return { rows, marginKg: C.marginKg, sumKg };
}

/** Open to-do items from decision.verify + feasibility.nextChecks (no HTML). */
export function todoItems(A) {
  const D = A?.decision;
  if (!D) return [];
  const out = [];
  for (const v of D.verify || []) {
    if (!v.bad) continue;
    const type = /EPC|price|margin|quote|bank|equity|feedstock cost|Napier/i.test(v.text || '') ? 'MONEY'
      : /title|paper|confirm|writing|quote|agreement|letter/i.test(v.text || '') ? 'PAPER'
        : 'SITE';
    out.push({
      id: `verify:${v.k}`,
      what: v.text,
      type,
      go: v.k === 'economics' ? 'money' : (v.k === 'power' || v.k === 'water' || v.k === 'feedstock' || v.k === 'offtake' || v.k === 'site' ? 'site' : 'todo'),
      done: false,
      ask: null,
    });
  }
  return out;
}

/**
 * Full screen field map for the 8.8 shell.
 * Layout/copy stay unbound until design HTML arrives.
 */
export function analysisViewModel(A, { place = null, progress = null } = {}) {
  const S = A?.score || {};
  const D = A?.decision || {};
  const C = A?.basisEconomics || A?.economics || {};
  const K = D.feasibility?.keyNumbers || {};
  const W = S.weights || SITE_WEIGHTS;
  const score = S.score;
  const band = scoreBand(score);
  const margin = C.marginKg;
  const mBand = moneyBand(margin);
  const p2p = priceToProfitRows(C);
  const todos = todoItems(A);
  const openTodos = todos.filter(t => !t.done).length;

  const parts = PART_KEYS.map(k => {
    const p = S.parts?.[k];
    const v100 = p && fin(p.v) ? Math.round(p.v * 100) : null;
    return {
      id: k,
      ...PART_PLAIN[k],
      weightPct: W[k],
      score100: v100,
      band: scoreBand(v100),
      short: p?.short || p?.note || null,
      status: p?.status || null,
      factors: (p?.factors || []).map(f => ({
        label: f.label,
        score100: fin(f.value) ? Math.round(f.value * 100) : null,
        basis: f.basis || null,
        step: f.step || null,
      })),
    };
  });

  const gates = (S.gates || []).map(g => ({
    kind: g.kind,
    status: g.status,
    ok: g.ok,
    text: g.text,
    habitationKm: g.habitationKm ?? null,
    classCode: g.classCode ?? null,
    km: g.km ?? null,
  }));

  return {
    shell: {
      placeName: place?.name || place?.display_name || null,
      coords: A?.scoreInputs?.analysis?.pt || A?.inputs?.pt || null,
      district: place?.district || null,
      state: place?.state || null,
      gasArea: A?.scoreInputs?.analysis?.ga?.code || A?.scoreInputs?.ga?.code || null,
      tpd: A?.inputs?.tpd ?? null,
      plantSizeLabel: 'tonnes gas / day',
      openTodoCount: openTodos,
      sourceProgress: progress || null,
    },
    decision: {
      score,
      band,
      headline: D.title || D.feasibility?.headline || null,
      outcome: D.investigate || D.feasibility?.outcome || null,
      reason: D.summary || D.feasibility?.summary || null,
      planningRange: S.range || null,
      openCount: openTodos,
      keyNumbers: {
        investmentCr: K.investmentCr ?? null,
        profitBase: K.profitBase ?? C.marginKg ?? null,
        profitDown: K.profitDown ?? C.downsideMargin ?? null,
        yearlyCashCr: K.yearlyCashCr ?? null,
        paybackYears: K.paybackYears ?? null,
        injectionKm: K.injectionKm ?? null,
        napierCoverage: K.napierCoverage ?? null,
        waterDepthM: K.waterDepthM ?? null,
        substationKm: K.substationKm ?? null,
      },
      parts,
      why: D.feasibility?.why || [],
      watchOuts: D.feasibility?.watchOuts || [],
      conditions: D.feasibility?.conditions || [],
      strengths: D.strengths || [],
      strengthNotes: D.strengthNotes || [],
    },
    money: {
      marginKg: margin,
      downsideMarginKg: C.downsideMargin ?? null,
      yearlyProfitCr: fin(margin) && fin(C.annualKg) ? margin * C.annualKg / 1e7 : null,
      band: mBand,
      priceToProfit: p2p,
      investment: A?.investment || null,
      paybackYears: K.paybackYears ?? null,
      sensitivity: A?.sensitivity || null,
      costKg: C.costKg ?? null,
      priceKg: C.priceKg ?? null,
      cashOperatingKg: C.cashOperatingKg ?? null,
      capitalKg: C.capitalKg ?? null,
      financingKg: C.financingKg ?? null,
    },
    site: {
      parts,
      gates,
      radiusKm: A?.inputs?.radius ?? null,
    },
    todo: {
      items: todos,
      openCount: openTodos,
      bankable: A?.investment?.bankable ?? null,
      bankDecision: A?.investment?.decision ?? null,
    },
    workings: {
      modelVersion: S.modelVersion || null,
      scoreBuild: parts.map(p => ({
        id: p.id,
        label: p.label,
        weightPct: p.weightPct,
        score100: p.score100,
        adds: fin(p.score100) && fin(p.weightPct) ? (p.score100 / 100) * p.weightPct : null,
        factors: p.factors,
      })),
      scoreTotal: score,
      inputs: A?.inputs || null,
      confirmations: A?.inputs?.evidence || null,
      history: null,
    },
  };
}

/** Assert price-to-profit rows reconcile to margin (for tests). */
export function priceToProfitReconciles(C, eps = 0.01) {
  const { rows, marginKg, sumKg } = priceToProfitRows(C);
  if (!fin(marginKg) || !rows.length) return { ok: false, marginKg, sumKg, delta: null };
  const delta = Math.abs(sumKg - marginKg);
  return { ok: delta <= eps, marginKg, sumKg, delta };
}
