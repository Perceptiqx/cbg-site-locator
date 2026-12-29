/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Pure HTML/Markdown builders for the decision summary, cost breakdown, power plan, water factors,
// sensitivity and the readable feasibility brief. Every number comes from evaluateSite(); nothing here recalculates.
import { SITE_WEIGHTS, ROUTE_NAMES, ECONOMICS_SCALE, economicsFactors, dryDepth } from './sitescore.js';
import { PRICE_SCHEMES, DOWNSIDE_TEXT, CASHFLOW, BANK_GUARANTEE, OPERATING_BASE } from './config/model-config.js';
import { formatIrr } from './cashflow.js';
import { sourceFailureNote } from './lib/source-trust.js';
const ACP = PRICE_SCHEMES.acp_gobardhan, SYNC = PRICE_SCHEMES.sync_gail;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fin = v => Number.isFinite(v);
const n = (v, d = 0) => fin(v) ? v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
const rs = (v, d = 2) => fin(v) ? `${v < 0 ? '−' : ''}₹${n(Math.abs(v), d)}` : '–';
const bound = (r, v) => r.path === 'napierDelivered' ? `×${n(v, 2)}` : r.path === 'priceScheme' ? `₹${n(v, 1)}/kg` : n(v, Math.abs(v) < 10 ? 2 : 0);
const PART = { economics: ['Location cost', 'economics'], offtake: ['Gas offtake', 'offtake'], feedstock: ['Feedstock & land', 'feed'], water: ['Plant water', 'water'], power: ['Power access', 'power'] };

export const COST_LABELS = {
  cash: { feedstock: 'Feedstock (purchase, haul, own farming)', powerEnergy: 'Electricity energy', powerDemand: 'Electricity demand charges', delivery: 'Delivery operating cost', water: 'Water operating cost', labour: 'Labour', maintenance: 'Maintenance', other: 'Other operating cost', creditAllowance: 'Buyer credit-loss allowance', digestateDisposal: 'Digestate disposal (beyond local FOM demand)', fomSales: 'FOM sales (net of MDA and processing)' },
  financing: { procurementWorkingCapital: 'Seasonal procurement working capital' },
  capital: { plantAndPower: 'Plant, land and power connection', waterWorks: 'Water works', pipelineAndInjection: 'Pipeline and injection' },
};

/** Ordered next actions: unresolved inputs with the largest score or margin effect first. */
export function nextActions(A, limit = 5) {
  const D = A.decision, S = A.score, sens = A.sensitivity, out = [];
  const effect = {};
  for (const u of sens?.unresolved || []) effect[u.part] = (effect[u.part] || 0) + u.points * 4;
  for (const r of sens?.rows || []) {
    const k = /price|utilisation|road|pipeline|plantCapex|interest|labour/i.test(r.path) ? 'economics' : /napier/i.test(r.path) ? 'feedstock' : /kwh|tariff|connection/i.test(r.path) ? 'power' : null;
    if (k) effect[k] = (effect[k] || 0) + r.swing;
  }
  for (const c of D.constraints || []) out.push({ weight: 1000, text: c.kind === 'economics' ? 'Rework price, feedstock cost or delivery route; the base or downside margin is negative.' : c.text, go: c.kind === 'supply' ? 'feed' : 'economics' });
  for (const v of D.verify.filter(v => v.bad)) out.push({ weight: (effect[v.k] || 0) + (S.parts[v.k]?.status === 'unknown' ? 50 : 0) + ((S.weights || SITE_WEIGHTS)[v.k] || 2), text: v.text, go: PART[v.k]?.[1] || 'checks' });
  return out.sort((a, b) => b.weight - a.weight).slice(0, limit);
}

/** Same names as Cost & margin / offtake (ROUTE_NAMES); interim keeps a short chip form. */
const PATH_LABEL = {
  interim: 'Interim cascade then pipeline',
  cascade: 'Cascade',
  cgd: 'CGD network (DC unit)',
  trunk: 'Trunk pipeline',
  blend: 'Pipeline + cascade blend',
  portfolio: 'Route portfolio',
};

const routeLabel = mode => PATH_LABEL[mode] || ROUTE_NAMES[mode] || mode || null;

/**
 * Delivery path chip mode: score-basis route only (basisRoute / bestRoute).
 * Never sticky deliveryMode / selectedRoute. Interim resolves to the eventual
 * injection target (trunk/CGD) so the chip matches GAIL preference, not the
 * temporary cascade window.
 */
export function deliveryPathMode(A) {
  const S = A?.score, I = A?.inputs || {};
  const basis = A?.basisRoute || S?.strategy?.bestRoute || null;
  if (!basis) return null;
  if (basis === 'interim') return I.pipelineTarget === 'cgd' ? 'cgd' : 'trunk';
  return basis;
}

export function deliveryPathLabel(A) {
  return routeLabel(deliveryPathMode(A)) || 'Delivery path pending';
}

/**
 * Progressive decision brief: strip → why bars/actions → caller keeps full detail collapsed.
 * Uses only evaluateSite() numbers; no new scores.
 */
function keyNumbersHTML(K) {
  if (!K) return '';
  const cell = (label, value) => `<div class="key-num"><span>${esc(label)}</span><b>${value}</b></div>`;
  const money = (v, d = 0) => fin(v) ? `₹${n(Math.abs(v), d)}${v < 0 ? ' loss' : ''}` : '–';
  const payCash = fin(K.paybackYears) ? `${n(K.paybackYears, 1)} yr` : '–';
  return `<div class="key-numbers" aria-label="Key numbers">
    ${cell('Investment', fin(K.investmentCr) ? `₹${n(K.investmentCr, 1)} cr` : '–')}
    ${cell('Profit / kg', `${money(K.profitBase, 0)} / ${money(K.profitDown, 0)}`)}
    ${cell('Yearly cash', fin(K.yearlyCashCr) ? `₹${n(K.yearlyCashCr, 1)} cr` : (fin(K.yearlyProfitCr) ? `₹${n(K.yearlyProfitCr, 1)} cr` : '–'))}
    ${cell('Payback (cash)', payCash)}
    ${cell('Injection', fin(K.injectionKm) ? `${n(K.injectionKm, 1)} km` : '–')}
    ${cell('Napier', fin(K.napierCoverage) ? `${n(K.napierCoverage, 1)}×` : '–')}
    ${cell('Water depth', fin(K.waterDepthM) ? `${n(K.waterDepthM, 1)} m` : '–')}
    ${cell('Substation', fin(K.substationKm) ? `${n(K.substationKm, 1)} km` : '–')}
  </div>`;
}

/** Why this site — every part/factor with value + source step. */
export function whyThisSiteHTML(A) {
  const S = A?.score; if (!S?.parts) return '';
  const blocks = Object.entries(S.parts).map(([k, p]) => {
    const factors = (p.factors || []).map(f => {
      const step = f.step || (f.known === false ? 'estimate' : 'modelled');
      return `<li><b>${esc(f.label)}</b> ${Math.round((f.value ?? 0) * 100)}/100 · <span class="src-step">${esc(step)}</span><small>${esc(f.basis || '')}</small></li>`;
    }).join('');
    return `<article class="why-part"><h5>${esc(PART[k]?.[0] || k)} · ${Math.round((p.v || 0) * 100)}/100</h5><ul>${factors || `<li>${esc(p.short || p.note || '')}</li>`}</ul></article>`;
  }).join('');
  return `<div class="why-this-site" aria-label="Why this site"><h4>Why this site</h4>${blocks}</div>`;
}

/** What changed vs a previous evaluateSite result (pin drag / TPD change). */
export function whatChangedHTML(A, prev = null) {
  if (!prev?.score || !A?.score) return '';
  const lines = [];
  if (fin(prev.score.score) && fin(A.score.score) && prev.score.score !== A.score.score) {
    lines.push(`Score ${prev.score.score} → ${A.score.score}`);
  }
  for (const k of Object.keys(A.score.parts || {})) {
    const a = A.score.parts[k], b = prev.score.parts?.[k];
    if (!a || !b || !fin(a.v) || !fin(b.v)) continue;
    const d = Math.round((a.v - b.v) * 100);
    if (Math.abs(d) >= 2) lines.push(`${PART[k]?.[0] || k} ${d > 0 ? '+' : ''}${d}`);
  }
  const injA = A.decision?.feasibility?.keyNumbers?.injectionKm, injB = prev.decision?.feasibility?.keyNumbers?.injectionKm;
  if (fin(injA) && fin(injB) && Math.abs(injA - injB) >= 0.05) lines.push(`Injection ${injB.toFixed(1)} → ${injA.toFixed(1)} km`);
  if (!lines.length) return '';
  return `<div class="what-changed" aria-label="What changed"><h4>What changed</h4><ul>${lines.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
}

export function decisionBriefHTML(A, { pending = false } = {}) {
  const S = A.score, D = A.decision, plan = A.economics, W = S.weights || SITE_WEIGHTS;
  const C = A.basisEconomics || plan;
  const FV = D.feasibility;
  const basisRoute = A.basisRoute || S.strategy?.bestRoute || null;
  const planRoute = S.strategy?.selectedRoute || A.inputs?.deliveryMode;
  const pathLabel = deliveryPathLabel(A);
  // Hide "Your plan" when it equals the score-basis route (interim chip remaps to trunk/CGD for display only).
  const planDiffers = planRoute && basisRoute && planRoute !== basisRoute;
  const planLabel = routeLabel(planRoute) || planRoute;
  const score = S.score;
  const rangeW = Array.isArray(S.range) && S.range.length === 2 ? S.range[1] - S.range[0] : null;
  const crowded = Number.isFinite(score) && score >= 75 && (rangeW == null || rangeW <= 12);
  const parts = Object.keys(W).map(k => {
    const p = S.parts[k];
    const v = p ? Math.round(p.v * 100) : null;
    const sentence = p?.status === 'unknown'
      ? `Unresolved · planning ${Math.round((p.low || 0) * 100)}–${Math.round((p.high || 1) * 100)}`
      : (p?.short || p?.note || 'Loading');
    return `<button type="button" class="why-bar ${p?.status === 'unknown' ? 'unresolved' : ''}" data-breakdown="${k}" style="--c:${p ? (p.v >= 0.7 ? '#188038' : p.v >= 0.5 ? '#7cb342' : p.v >= 0.35 ? '#f9ab00' : '#e8710a') : '#bdc1c6'}">
      <span class="why-bar__head"><span>${PART[k][0]}</span><small>${W[k]}%</small><b>${p?.status === 'unknown' ? '—' : (v ?? '…')}<span>/100</span></b></span>
      <span class="why-bar__track"><i style="width:${v ?? 0}%"></i></span>
      <span class="why-bar__note">${esc(sentence)}</span>
    </button>`;
  }).join('');

  const whyList = (FV?.why || []).slice(0, 5).map(t => `<li>${esc(t)}</li>`).join('');
  const watchList = (FV?.watchOuts || []).slice(0, 5).map(t => `<li>${esc(t)}</li>`).join('');
  const condList = (FV?.conditions || []).slice(0, 5).map(t => `<li>${esc(t)}</li>`).join('');
  const checkList = (FV?.nextChecks || []).slice(0, 5).map(t => `<li>${esc(t)}</li>`).join('');

  return `<section class="decision-brief" aria-label="Decision brief">
    <div class="decision-strip ${pending ? 'grey' : esc(D.tone)}">
      <div class="decision-strip__score"><b>${S.score ?? '–'}</b><small>/100</small><span class="decision-strip__rank">rank score</span></div>
      <div class="decision-strip__body">
        <span class="decision-strip__k">${pending ? 'Provisional verdict' : 'Feasibility'}</span>
        <strong>${pending ? 'Source checks still running' : esc(FV?.headline || D.title)}</strong>
        <p>${pending ? 'Score and cost range update as evidence arrives.' : esc(FV?.summary || D.summary)}</p>
      </div>
    </div>
    ${pending ? '' : `<div class="feasibility-plain">
      ${whyList ? `<article><h4>Why</h4><ul>${whyList}</ul></article>` : ''}
      ${watchList ? `<article><h4>Watch-outs</h4><ul>${watchList}</ul></article>` : ''}
      ${condList ? `<article><h4>Conditions to close</h4><ul>${condList}</ul></article>` : ''}
      ${checkList ? `<article><h4>Next checks</h4><ul>${checkList}</ul></article>` : ''}
      ${keyNumbersHTML(FV?.keyNumbers)}
    </div>
    ${whyThisSiteHTML(A)}
    ${whatChangedHTML(A, A.previousAssessment || null)}`}
    <div class="why-site">
      <div class="why-site__head"><h3>Full detail</h3><span>Score parts · click a bar for the calculation</span></div>
      <div class="why-bars">${parts}</div>
      <div class="margin-chips" aria-label="Commercial snapshot">
        <button type="button" class="margin-chip" data-goto="economics"><span>Base margin</span><b class="${C.marginKg < 0 ? 'neg' : ''}">${rs(C.marginKg)}/kg</b></button>
        <button type="button" class="margin-chip" data-goto="economics"><span>Downside</span><b class="${C.downsideMargin < 0 ? 'neg' : ''}">${rs(C.downsideMargin)}/kg</b></button>
        <button type="button" class="margin-chip" data-goto="delivery"><span>Delivery path</span><b>${esc(pathLabel)}</b></button>
      </div>
      ${firstScreenMetricsHTML(A)}
      ${planDiffers ? `<p class="hint plan-route-secondary">Your plan: ${esc(planLabel)} · base ${rs(plan.marginKg)} / downside ${rs(plan.downsideMargin)}</p>` : ''}
      ${crowded ? `<p class="score-crowd-note">Score is high and the planning band is narrow. Rank this pin by <b>base margin</b>, offtake path and next checks — not by a 2–3 point score gap versus other corridor sites.</p>` : ''}
    </div>
  </section>`;
}

/** Model 8.4 first-screen site-varying metrics (gates already on the strip). */
export function firstScreenMetricsHTML(A) {
  const S = A.score, C = A.basisEconomics || A.economics, P = A.estimate?.procurement?.selected, An = A.analysis || A.scoreInputs?.analysis || {};
  const tap = An.tapoff?.d, cgs = An.cgs?.d;
  const injKm = fin(tap) && fin(cgs) ? Math.min(tap, cgs) : fin(tap) ? tap : cgs;
  const plan = A.inputs?.cascadePlan || A.estimate?.inputs?.cascadePlan;
  const cascadeKm = plan?.weightedKm;
  // Nearest fresh (recent) monitoring well dry-season depth — not the blended catchment estimate.
  const nearest = A.scoreInputs?.gw;
  const depth = nearest ? dryDepth(nearest) : (A.estimate?.groundwater?.summer ?? A.estimate?.groundwater?.depth);
  const subKm = A.estimate?.power?.lead?.d;
  const gates = (S.gates || []).map(g => `${g.kind || 'gate'}:${g.status || (g.ok === false ? 'fail' : g.ok ? 'pass' : 'review')}`).join(' · ') || '—';
  const cells = [
    ['Gates', gates, 'checks'],
    ['Injection', fin(injKm) ? `${injKm.toFixed(1)} km · on` : '—', 'offtake'],
    ['Cascade km', fin(cascadeKm) ? `${cascadeKm.toFixed(1)} km` : '—', 'delivery'],
    ['Napier ×', P ? `${P.coverage.toFixed(1)}×` : '—', 'feed'],
    ['Delivered ₹/t', P ? `₹${Math.round(P.deliveredPerT).toLocaleString('en-IN')}` : '—', 'feed'],
    ['Water depth', fin(depth) ? `${Number(depth).toFixed(1)} m` : '—', 'water'],
    ['Substation', fin(subKm) ? `${subKm.toFixed(1)} km` : '—', 'power'],
  ];
  return `<div class="first-screen-metrics" aria-label="Site-varying metrics">${cells.map(([k, v, go]) => `<button type="button" class="first-metric" data-goto="${go}"><span>${esc(k)}</span><b>${esc(v)}</b></button>`).join('')}</div>`;
}

export function decisionSummaryHTML(A, { pending = false } = {}) {
  const S = A.score, D = A.decision, plan = A.economics, X = A.estimate, P = X.procurement?.selected, F = X.feedstock, W = S.weights || SITE_WEIGHTS;
  const C = A.basisEconomics || plan;
  const basisRoute = A.basisRoute || S.strategy?.bestRoute;
  const pathMode = deliveryPathMode(A) || basisRoute;
  const planRoute = S.strategy?.selectedRoute || A.inputs?.deliveryMode;
  const planDiffers = planRoute && basisRoute && planRoute !== basisRoute;
  const strengths = Object.entries(S.parts).filter(([, p]) => p.status !== 'unknown' && p.v >= 0.65).sort((a, b) => b[1].v * W[b[0]] - a[1].v * W[a[0]]);
  const weak = Object.entries(S.parts).filter(([, p]) => p.status !== 'unknown' && p.v < 0.5);
  const unresolved = Object.entries(S.parts).filter(([, p]) => p.status === 'unknown' || (p.unresolvedWeight || 0) >= 30);
  const part = ([k, p]) => `<li><button class="text-action" data-breakdown="${k}">${PART[k][0]} <b>${Math.round(p.v * 100)}/100</b></button> ${esc(p.short || '')}</li>`;
  const accepted = A.scoreInputs.offtakeCoverage;
  const actions = nextActions(A);
  return `<section class="decision-summary" aria-label="Decision summary">
    <div class="ds-answer ${D.tone}"><span>Worth investigating?</span><b>${pending ? 'Provisional: source checks running' : esc(D.investigate)}</b></div>
    <div class="ds-grid">
      <article><h4>Main advantages</h4>${strengths.length || (D.strengthNotes || []).length ? `<ul>${strengths.map(part).join('')}${(D.strengthNotes || []).map(n => `<li class="strength-note">${esc(n.text)}</li>`).join('')}</ul>` : '<p class="hint">No part scores 65 or more on current evidence.</p>'}</article>
      <article><h4>Main constraints</h4><ul>${(D.constraints || []).map(c => `<li class="${c.severity}"><b>${c.severity === 'critical' ? 'Critical' : 'Material'}:</b> ${esc(c.text)}</li>`).join('')}${weak.map(part).join('')}</ul>${!(D.constraints || []).length && !weak.length ? '<p class="hint">No critical or material constraint found in the modelled inputs.</p>' : ''}</article>
      <article><h4>Delivered cost and margin</h4><dl class="ds-dl">
        <div><dt><button class="text-action" data-goto="economics">Full cost</button></dt><dd>${rs(C.costKg)}/kg</dd></div>
        <div><dt>Gas price (base, full)</dt><dd>${rs(C.priceKg)}/kg</dd></div>
        <div><dt><button class="text-action" data-goto="economics">Base margin</button></dt><dd class="${C.marginKg < 0 ? 'neg' : ''}">${rs(C.marginKg)}/kg</dd></div>
        <div><dt><button class="text-action" data-goto="economics">Downside margin</button></dt><dd class="${C.downsideMargin < 0 ? 'neg' : ''}">${rs(C.downsideMargin)}/kg</dd></div>
        ${planDiffers ? `<div><dt>Your plan (${esc(routeLabel(planRoute) || planRoute)})</dt><dd>base ${rs(plan.marginKg)} / downside ${rs(plan.downsideMargin)}</dd></div>` : ''}
        ${S.strategy?.portfolio ? `<div><dt>Score basis: route portfolio, base</dt><dd class="${S.strategy.portfolio.baseMarginKg < 0 ? 'neg' : ''}">${rs(S.strategy.portfolio.baseMarginKg)}/kg</dd></div><div><dt>Score basis: route portfolio, downside</dt><dd class="${S.strategy.portfolio.downsideMarginKg < 0 ? 'neg' : ''}">${rs(S.strategy.portfolio.downsideMarginKg)}/kg</dd></div>` : ''}
      </dl><p class="hint">Cash operating ${rs(C.cashOperatingKg ?? plan.cashOperatingKg)} + financing ${rs(C.financingKg ?? plan.financingKg)} + annualised capital ${rs(C.capitalKg ?? plan.capitalKg)} per kg. Downside: ${DOWNSIDE_TEXT}.${S.strategy?.portfolio ? ' The score uses the route portfolio (Model 8.2), which is the weighted mean of the feasible routes.' : planDiffers ? ` Headline margins use the score-basis route (${esc(routeLabel(basisRoute) || basisRoute)}). Delivery path shows the preferred injection route when the score basis is the phased interim path.` : ''}</p></article>
      <article><h4>Dependable supply and buyers</h4><dl class="ds-dl">
        <div><dt><button class="text-action" data-goto="feed">Napier inside ${P?.radius ?? '–'} km</button></dt><dd>${P && P.requiredT > 0 ? n(100 * Math.min(1, P.sourcedT / P.requiredT)) + '% of need' : '–'}</dd></div>
        <div><dt>Unquantified recipe share</dt><dd>${F ? n((F.unresolvedShare || 0) * 100) + '%' : '–'}</dd></div>
        <div><dt><button class="text-action" data-goto="offtake">GAIL offtake</button></dt><dd>${accepted == null ? (S.parts.offtake?.gail ? `GAIL, ${esc(ROUTE_NAMES[S.parts.offtake.gail.mode] || S.parts.offtake.gail.mode)} ${S.parts.offtake.gail.credit == null ? 'GA capacity unknown' : n(S.parts.offtake.gail.credit * 100) + '%'}` : 'Unresolved') : n(accepted * 100) + '%'}</dd></div>
      </dl><p class="hint">Screened land and mapped buyers are leads, not contracts. Unquantified shares stay unresolved and widen the score range instead of counting as zero or full.</p></article>
    </div>
    <article class="ds-unresolved"><h4>Unresolved facts (${unresolved.length + D.verify.filter(v => v.bad).length})</h4>
      ${unresolved.length ? `<p>Score effect: unresolved inputs alone could move the score between <b>${S.unresolvedRange?.join(' and ') ?? '–'}</b>${S.tierChangePossible ? ', which crosses a decision tier' : ''}.</p>` : ''}
      <ul>${unresolved.map(([k, p]) => `<li><button class="text-action" data-breakdown="${k}">${PART[k][0]}</button>: ${p.unresolvedWeight || 100}% of this part has no observed value; planning band ${Math.round((p.ulow ?? p.low ?? 0) * 100)}–${Math.round((p.uhigh ?? p.high ?? 1) * 100)}.</li>`).join('')}${D.verify.filter(v => v.bad).map(v => `<li>${esc(v.text)}</li>`).join('')}</ul></article>
    ${(D.flags || []).length ? `<article class="ds-info"><h4>Information</h4><ul>${D.flags.map(f => `<li>${esc(f.text)}</li>`).join('')}</ul><p class="hint">Context only: not part of the score, gates or verdict.</p></article>` : ''}
    <article class="ds-actions"><h4>Next actions</h4><ol>${actions.map(a => `<li><button class="text-action" data-goto="${a.go}">${esc(a.text)}</button></li>`).join('')}</ol></article>
    <p class="hint">Evidence confidence <b>${D.evidence ? `${D.evidence.value}/100 (${D.evidence.label})` : esc(D.confidence)}</b>, scored separately from site attractiveness. Model version <b>${esc(S.modelVersion || X.version)}</b>.</p>
  </section>`;
}

/** Each route's own full cost elements and the Cost & margin score it would earn; the best one sets the score. */
export function strategyHTML(S) {
  const T = S.strategy, part = S.parts.economics;
  if (!T?.routes?.length || !part) return '<p class="hint">Route economics are calculated once the feedstock recipe is valid.</p>';
  const value = r => economicsFactors({ priceKg: T.priceKg, scoringModel: S.modelVersion }, { best: r }).reduce((s, f) => s + f.weight * f.value, 0);
  const forever = T.routes.filter(r => r.mode !== 'interim' && fin(r.deliveryGrossKg));
  const bestGross = forever.reduce((b, r) => !b || r.deliveryGrossKg < b.deliveryGrossKg ? r : b, null);
  const bestMargin = forever.reduce((b, r) => !b || r.marginKg > b.marginKg ? r : b, null);
  const rankingFlag = bestGross && bestMargin && bestGross.mode !== bestMargin.mode;
  const grossScale = ECONOMICS_SCALE.deliveryGross || ECONOMICS_SCALE.delivery;
  return `<div class="tbl-wrap"><table class="cmp mini strategy-table"><thead><tr><th>Route</th><th>Distance</th><th>Gross cost</th><th>GAIL payments</th><th>Net delivery</th><th>Feedstock</th><th>Electricity</th><th>Plant capital</th><th>Full cost</th><th>Base / downside margin</th><th>Lead</th><th>Cost & margin score</th></tr></thead><tbody>${[...T.routes, ...(T.portfolio ? [T.portfolio.route] : [])].map(r => `<tr class="${r.mode === T.bestRoute ? 'selected-row' : ''}"><th>${ROUTE_NAMES[r.mode] || r.mode}${r.mode === T.bestRoute ? ' <small>score basis</small>' : ''}${r.mode === T.selectedRoute ? ' <small>your plan</small>' : ''}</th><td>${r.mode === 'portfolio' ? esc(r.members.map(m => `${(ROUTE_NAMES[m.mode] || m.mode).split(' ')[0]} ${Math.round(m.weight * 100)}%`).join(' · ')) : `${n(r.distanceKm, 1)} km`}${r.worksCr ? `<small>₹${n(r.worksCr, 2)} cr works${r.mode === 'portfolio' ? ' (weighted)' : ''}</small>` : ''}</td><td>${rs(r.deliveryGrossKg)}</td><td>${r.creditKg > 0 ? `+${rs(r.creditKg)}` : '–'}${r.mode === 'trunk' && r.creditKg > 0 ? '<small>trunk ₹2 inferred — verify</small>' : r.creditKg > 0 ? '<small>unverified under ACP</small>' : ''}</td><td>${rs(r.deliveryKg)}</td><td>${rs(r.feedKg)}</td><td>${rs(r.powerKg)}</td><td>${rs(r.capitalKg)}</td><td>${rs(r.costKg)}</td><td>${rs(r.marginKg)} / ${rs(r.downsideMargin)}</td><td>${r.leadMonths ? `${n(r.leadMonths)} months` : 'with plant'}</td><td><b>${n(value(r))}</b>/100</td></tr>`).join('')}</tbody></table></div>
    <div class="factor-subrows">${part.factors.map(f => `<p><span>${esc(f.label)}</span>: ${f.dropped ? '<b>dropped</b> (p10 = p90)' : f.known === false ? '<b>unresolved</b>' : `<b>${Math.round(f.value * 100)}/100</b>`}${f.dropped ? '' : ` × ${f.weight}%`} · ${esc(f.basis)}</p>`).join('')}</div>${part.factors._dropped?.length ? `<p class="hint">Location-cost factors dropped from scoring (flat calibration p10 = p90): ${esc(part.factors._dropped.join(', '))}. Remaining weights are renormalised.</p>` : ''}
    ${rankingFlag ? `<p class="hint warn">Route ranking depends on unverified payment: lowest gross cost is ${esc(ROUTE_NAMES[bestGross.mode] || bestGross.mode)} (${rs(bestGross.deliveryGrossKg)}/kg) but highest margin is ${esc(ROUTE_NAMES[bestMargin.mode] || bestMargin.mode)} (${rs(bestMargin.marginKg)}/kg). Trunk compression pay (₹2/kg) is inferred from the CGD tie-in row and stays status verify.</p>` : ''}
    ${T.portfolio ? `<p class="hint">Model 8.2 route portfolio: the score uses the weighted mean of the feasible routes (${rs(T.portfolio.spread[0])} to ${rs(T.portfolio.spread[1])}/kg base margin across them) with the downside margin of the worst one (${rs(T.portfolio.downsideMarginKg)}/kg). Route weights are editable in Settings; no assignment probability is published. Cascade keeps its ₹8/kg compression payment, which is unverified under ACP.</p>` : ''}
    ${!T.portfolio && T.highestMarginRoute && T.highestMarginRoute !== T.bestRoute ? `<p class="hint">${esc(ROUTE_NAMES[T.highestMarginRoute] || T.highestMarginRoute)} shows the highest base margin (${rs(T.highestMarginKg)}/kg) but is not the scored route: GAIL takes the gas by trunk, then CGD, then cascade. Cascade also earns the largest compression and transport payments, which are unverified under ACP.</p>` : ''}
    <p class="hint">Basis: ${esc(T.basis)}. ₹/kg CBG at the same capacity, price and recipe. Benchmarks: margin ${ECONOMICS_SCALE.margin.map(x => Math.round(x * 100) + '%').join(' → ')} of net price, delivery gross ₹${grossScale.join(' → ₹')}, feedstock ₹${ECONOMICS_SCALE.feedstock.join(' → ₹')}, electricity ₹${ECONOMICS_SCALE.power.join(' → ₹')}, plant capital ₹${ECONOMICS_SCALE.capital.join(' → ₹')} per kg (100 → 0). Pipeline routes still need operator acceptance; the score rewards the cost advantage, while timing and acceptance stay in Gas offtake.</p>`;
}

export function investmentHTML(V) {
  if (!V?.ok) return `<p class="hint">Investment case not available: ${esc(V?.reason || 'economics incomplete')}.</p>`;
  const pc = formatIrr, cr = x => x == null ? '–' : `${x < 0 ? '−' : ''}₹${Math.abs(x).toFixed(1)} Cr`, r2 = x => x == null ? '–' : x.toFixed(2);
  const B = V.breakEven;
  const baseRun = V.scenarios.base;
  const mora = CASHFLOW.moratoriumMonthsFromCod ?? CASHFLOW.moratoriumMonths;
  const stressKeys = CASHFLOW.stress || CASHFLOW.p90 || [];
  const E = CASHFLOW.escalation || {};
  const rows = Object.entries(V.scenarios).filter(([k]) => k !== 'p90');
  const y3 = baseRun?.year3CfadsCr != null
    ? `Year-3 CFADS ₹${baseRun.year3CfadsCr.toFixed(1)} cr vs debt service ₹${(baseRun.year3DebtServiceCr ?? 0).toFixed(1)} cr`
    : '';
  return `<div class="tbl-wrap"><table class="fields investment-case"><thead><tr><th>Scenario</th><th>Project IRR (pre-tax screening)</th><th>Equity IRR (pre-tax)</th><th>Equity IRR (post-tax ${V.scenarios.base?.corporateTaxPct ?? 25.17}%)</th><th>Equity NPV @${V.discountRatePct}%</th><th>Min / post-ramp / avg DSCR</th><th>Peak equity</th><th>Payback from build start</th></tr></thead>
    <tbody>${rows.map(([k, r]) => `<tr class="${k === 'stress' ? 'emph' : k === 'upside' ? 'upside-row' : ''}"><th>${esc(r.label || k)}</th>${r.ok ? `<td>${pc(r.projectIrr)}</td><td>${pc(r.equityIrr)}</td><td>${pc(r.equityIrrPostTax)}</td><td class="${r.equityNpvCr < 0 ? 'neg' : ''}">${cr(r.equityNpvCr)}</td><td class="${(r.minDscrPostRamp ?? r.minDscr) != null && (r.minDscrPostRamp ?? r.minDscr) < V.minDscrRequired ? 'neg' : ''}">${r2(r.minDscr)} / ${r2(r.minDscrPostRamp)} / ${r2(r.avgDscr)}</td><td>${cr(r.peakEquityCr)}</td><td>${r.paybackYears == null ? 'beyond term' : r.paybackYears.toFixed(1) + ' yr'}</td>` : `<td colspan="7">${esc(r.reason)}</td>`}</tr>`).join('')}</tbody></table></div>
    ${y3 ? `<p>${esc(y3)}</p>` : ''}
    <p><b class="${V.bankable ? 'pos' : 'neg'}">${esc(V.decision)}</b>${V.reasons.length ? `: ${esc(V.reasons.join('; '))}` : ''}. Test: base debt cover ≥ ${V.minDscrRequired ?? 1.3} and bad-year cover ≥ ${V.minDscrBadYear ?? 1.0}; year-1 shortfall covered by DSRA${V.equityEntered ? ` and base peak equity ≤ your available equity ${cr(V.availableEquityCr)}` : `. Promoter equity not entered, so it is not tested: the base case needs ${cr(V.equityRequiredCr)} of equity`}. Combined stress is informational only.</p>
    <p>Base break-even at equity NPV 0: feedstock ${B.feedPriceInrT == null ? 'not found' : `₹${Math.round(B.feedPriceInrT).toLocaleString('en-IN')}/t delivered (now ₹${Math.round(B.avgFeedPriceInrT).toLocaleString('en-IN')}/t)`}; utilisation ${B.utilisationPct == null ? 'not found in 5–100%' : B.utilisationPct.toFixed(0) + '%'}.</p>
    <p class="hint">Monthly, pre-tax screening IRR plus post-tax equity IRR (${CASHFLOW.corporateTaxPct || 25.17}%). ${CASHFLOW.constructionMonths}-month build drawn ${CASHFLOW.drawByQuarter.map(x => x * 100).join('/')}% by quarter with capitalised construction interest. Output ramp year-1 ${(OPERATING_BASE?.year1 ?? 70)}% / year-2 ${(OPERATING_BASE?.year2 ?? 85)}%, then planned utilisation; opex escalates by line (labour/admin ${E.labour ?? 5}%; Napier/power/chemicals/repairs/water ${E.napier ?? 3}%); gas price flat ACP to ${CASHFLOW.acpFixedUntil || '2036-03-31'} then +${CASHFLOW.priceEscalationAfterAcpPct ?? 3}%/yr (COD ${CASHFLOW.codAssumed || '2028-04-01'}). Receivables at buyer payment days; feed inventory and payables at buffer and farmer days. Central assistance deducted from capital and received at COD+12 (bridge interest shown); unreceived aid bridged at interest + ${CASHFLOW.bridgeSpreadPct}%; bank guarantee (${BANK_GUARANTEE.feePctYr}%/yr, ${BANK_GUARANTEE.cashMarginShare * 100}% cash margin, unverified). Debt: ${mora}-month moratorium from COD (interest serviced; principal after), equal principal; DSRA ${CASHFLOW.dsraMonths || 0} months funded at COD. Stress = ${stressKeys.map(k => esc(V.scenarios[k]?.label || k)).join(' + ')}.</p>`;
}

export function priceStackHTML(C) {
  const P = C?.priceStack; if (!P) return '';
  const t = P.transport, bands = t.bands.map(b => `${b.maxKm == null ? 'above' : 'up to'} ${b.maxKm ?? t.bands[t.bands.length - 2].maxKm} km: ₹${n(b.inrPerKg, 2)}/kg`).join('; ');
  return `<table class="cmp mini price-stack"><thead><tr><th>Gas price and delivery payments</th><th>₹/kg</th><th>Status</th></tr></thead><tbody>
    <tr><th>Administered price ₹${n(P.acp.inrPerMmbtu)}/MMBtu × ${P.acp.mmbtuPerKg} MMBtu/kg</th><td>${rs(P.acp.grossKg)}</td><td>Policy benchmark, about ₹${n(P.acp.refInrPerKg)}/kg at 95% methane; excludes taxes and compression. Each 1% of measured energy ≈ ₹${n(P.energyPerPct, 2)}/kg.</td></tr>
    <tr class="grp"><th>Base case gas price (top line, 100% successful project)</th><td><b>${rs(P.netKg)}</b></td><td>${esc(P.netBasis)}</td></tr>
    <tr><th>Downside price: benchmark less ${n(P.salesAllowancePct, 1)}% allowance, then price shock</th><td>${rs(P.downside.priceKg)}</td><td>${esc(P.downside.basis)} Buyer-credit allowance ${rs(P.downside.creditKg)}/kg is charged in the downside only.</td></tr></tbody>
    <tbody><tr class="grp"><th>Separate payments, if the agreement adopts them</th><td>Compression</td><td>Transport</td></tr>${P.routes.map(r => `<tr><th>${esc(r.label)}</th><td>+₹${n(r.compressionPay, 2)}</td><td>${r.mode === 'cascade' ? `+₹${n(r.transportPay, 2)} (${esc(t.bandLabel)}, ${n(t.oneWayRoadKm, 1)} km)` : 'none published'}<br><small>Policy arithmetic ₹${n(r.policyTotal, 2)}/kg before taxes and operating costs. ${esc(r.status)}.</small></td></tr>`).join('')}</tbody></table>
  <p class="hint">Transport slab (${esc(bands)}). ${esc(t.note)}</p><p class="hint">${esc(P.compression.note)} Your compression electricity is ₹${n(P.compression.cashCostKg, 2)}/kg.</p><ul class="hint">${P.caveats.map(c => `<li>${esc(c)}</li>`).join('')}</ul>`;
}
export function costBreakdownHTML(C) {
  if (!C?.breakdown) return '';
  const group = (k, title) => {
    const rows = Object.entries(C.breakdown[k]).filter(([, v]) => fin(v) && Math.abs(v) > 0.005);
    const total = rows.reduce((s, [, v]) => s + v, 0);
    return `<tbody><tr class="grp"><th>${title}</th><td><b>${rs(total)}</b></td><td>${C.costKg ? n(100 * total / C.costKg) + '%' : ''}</td></tr>${rows.map(([id, v]) => `<tr><th>${COST_LABELS[k][id] || id}</th><td>${rs(v)}</td><td>${C.costKg ? n(100 * v / C.costKg) + '%' : ''}</td></tr>`).join('')}</tbody>`;
  };
  return `<table class="cmp mini cost-breakdown"><thead><tr><th>Per kg CBG</th><th>₹/kg</th><th>Share</th></tr></thead>${group('cash', 'Cash operating cost')}${group('financing', 'Financing cost')}${group('capital', 'Annualised capital recovery')}<tfoot><tr><th>Full delivered cost</th><td><b>${rs(C.costKg)}</b></td><td></td></tr><tr><th>Gas price, base (top line)</th><td>${rs(C.priceKg)}</td><td></td></tr>${C.stateCreditKg > 0 ? `<tr><th>State capital incentive (${esc(C.capitalAid.state)}, annualised)</th><td>+${rs(C.stateCreditKg)}</td><td></td></tr>` : ''}<tr><th>Base margin / downside</th><td>${rs(C.marginKg)} / ${rs(C.downsideMargin)}</td><td></td></tr></tfoot></table>
  ${C.deliveryCreditKg > 0 ? `<p class="hint">Delivery cost is net of a ₹${n(C.deliveryCreditKg, 2)}/kg compression/transport payment from the GAIL table — <b>confirm in writing</b> until a signed offtake letter exists; the downside margin excludes it.</p>` : ''}${C.priceBasisCorrected ? `<p class="hint">Price basis corrected: this site was saved with the ACP price on the ${SYNC.mmbtuPerKg} MMBtu/kg synchronisation energy basis (₹${n(ACP.inrPerMmbtu * SYNC.mmbtuPerKg, 1)}/kg). The ACP is ₹${n(ACP.inrPerMmbtu * ACP.mmbtuPerKg, 1)}/kg at ${ACP.mmbtuPerKg} MMBtu/kg.</p>` : ''}<p class="hint">Money scenarios: base ACP ₹${n(ACP.refInrPerKg ?? ACP.inrPerMmbtu * ACP.mmbtuPerKg, 0)}/kg · GAIL scheme price ₹${n(SYNC.refInrPerKg ?? SYNC.inrPerMmbtu * SYNC.mmbtuPerKg, 0)}/kg (₹${n(SYNC.inrPerMmbtu)}/MMBtu).</p>
  <p class="hint">Cash operating cost is what the plant pays each year. Financing is the interest on seasonal feedstock stock and farmer payments made ahead of buyer receipts. Capital recovery spreads EPC, connection, water works and any pipeline over the loan term at the entered interest rate. Annual cash operating cost ₹${n(C.cashOpexAnnual / 1e7, 2)} cr; annualised capital ₹${n(C.capitalRecoveryAnnual / 1e7, 2)} cr.</p>`;
}

/** Load table. Pass costed {kwhKg, kva, kwhDay} from needs()/costing so the table matches Money. */
export function loadTableHTML(L, costed = null) {
  if (!L) return '';
  const kwhKg = fin(costed?.kwhKg) ? costed.kwhKg : L.kwhKg;
  const kva = fin(costed?.kva) ? costed.kva : L.kva;
  const kwhDay = fin(costed?.kwhDay) ? costed.kwhDay : L.kwhDay;
  const averageKw = fin(costed?.averageKw) ? costed.averageKw : L.averageKw;
  const peakKw = fin(costed?.peakKw) ? costed.peakKw : L.peakKw;
  const same = Math.abs((L.kwhKg || 0) - (kwhKg || 0)) < 0.0005 && Math.abs((L.kva || 0) - (kva || 0)) < 0.5;
  return `<table class="cmp mini load-table" data-feature="power-load-table"><thead><tr><th>Electrical load</th><th>kWh/day</th><th>kWh/kg</th><th>Basis</th></tr></thead><tbody>${L.components.map(c => `<tr><th>${esc(c.label)}</th><td>${n(c.kwhDay)}</td><td>${n(c.kwhKg, 3)}</td><td><small>${esc(c.basis)}</small></td></tr>`).join('')}</tbody>
    <tfoot><tr><th>Total used in costing${same ? '' : ' (costing basis)'}</th><td><b>${n(kwhDay)}</b></td><td><b>${n(kwhKg, 3)}</b></td><td><small>${same ? `Range ${n(L.lowKwhKg, 2)}–${n(L.highKwhKg, 2)} kWh/kg` : `Same ${n(kwhKg, 3)} kWh/kg and ${n(kva)} kVA used in the money model`}</small></td></tr></tfoot></table>
    <div class="power-facts"><div><span>Average load</span><b>${n(averageKw)} kW</b><small>kWh/day ÷ 24</small></div><div><span>Peak load</span><b>${n(peakKw)} kW</b><small>average ÷ ${n(L.loadFactor * 100)}% load factor</small></div><div><span>Contract demand</span><b>${n(kva)} kVA</b><small>same figure as costing</small></div><div><span>Consumer transformer</span><b>${n(L.transformerKva)} kVA</b><small>next standard size</small></div></div>
    <p class="hint">One kWh/kg and one contract kVA feed both this table and the electricity cost. Compression is counted once, for the selected delivery pressure only.</p>`;
}

export function connectionTableHTML(options, { selectedOnly = false } = {}) {
  if (!options?.rows?.length) return '<p class="hint">No eligible 11/33 kV candidate in the plant jurisdiction. Connection cost uses a labelled 5 km 11 kV planning scenario until the DISCOM confirms a route.</p>' + (options?.ruleExclusions?.length ? `<p class="hint">Excluded by the verified voltage rule: ${options.ruleExclusions.map(x => `${esc(x.name)} (${esc(x.reason)})`).join('; ')}.</p>` : '');
  const rows = selectedOnly ? options.rows.filter(r => r.selected) : options.rows;
  return `<table class="cmp mini conn-table"><thead><tr><th>Candidate</th><th>kV</th><th>Route</th><th>Capital, ₹ lakh</th><th>Lead</th><th>Evidence</th></tr></thead><tbody>${rows.map(r => `<tr class="${r.selected ? 'sel' : ''}"><th>${esc(r.name)}<small> ${esc(r.assetType || '')} · ${esc(r.jurisdiction || '')}</small><small>${esc(r.voltageBasis || '')}</small><small>${esc(r.why || '')}</small></th><td>${r.kv}</td><td>${n(r.routeKm, 1)} km ${r.method}<small>${n(r.straightKm, 1)} km straight × 1.35</small></td><td>${n(r.capitalLakh)}<small>${n(r.lowLakh)}–${n(r.highLakh)}</small></td><td>${r.leadMonths ? r.leadMonths.join('–') + ' months' : '–'}</td><td>${esc(r.evidence?.label || '')}${r.evidence?.ageYears != null ? `<small>${n(r.evidence.ageYears, 1)} years old</small>` : ''}${r.sourceUrl ? `<small><a href="${esc(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">source</a></small>` : ''}</td></tr>`).join('')}</tbody></table>
    ${options.rule ? `<p class="hint">Supply voltage set by verified rule: ${options.rule.kv} kV (<a href="${esc(options.rule.url)}" target="_blank" rel="noopener noreferrer">${esc(options.rule.source)}</a>).</p>` : '<p class="hint">The DISCOM supply-voltage threshold for this load is not verified in this app, so both offered voltages are compared and the choice stays open until the DISCOM feasibility letter.</p>'}
    ${options.ruleExclusions?.length ? `<p class="hint">Excluded by the voltage rule: ${options.ruleExclusions.map(x => `${esc(x.name)} (${esc(x.reason)})`).join('; ')}.</p>` : ''}`;
}

export function connectionCostDetailHTML(r) {
  if (!r) return '';
  const items = [[`${r.kv} kV ${r.method} line`, r.lineLakh, `${n(r.routeKm, 1)} km × ₹${n(r.lineLakhKm, 1)} lakh/km`], [r.assetType === 'substation' ? 'Substation bay / breaker' : 'Line tap and protection', r.terminalLakh, 'Utility-side termination allowance'], ['Consumer substation, transformer and metering', r.consumerLakh, 'Fixed allowance + per-kVA allowance'], ...(r.developmentLakh != null ? [['Development charges (non-refundable)', r.developmentLakh, r.chargesSource?.name || 'State regulation'], ['Initial security deposit (refundable)', r.securityDepositLakh, '₹500/kVA per shift × 3 shifts (shift count assumed)']] : [['Development charges and security deposit', r.depositLakh, 'Per-kVA planning allowance; plant state unresolved']]), [`Road/rail/canal crossings (${r.crossings})`, r.crossingLakh, '0.5 per route km assumed']];
  return `<details><summary>Selected scenario cost build-up</summary><table class="cmp mini"><tbody>${items.map(([label, lakh, basis]) => `<tr><th>${esc(label)}</th><td>₹${n(lakh, 1)} lakh</td><td><small>${esc(basis)}</small></td></tr>`).join('')}</tbody></table><p class="hint">Reinforcement up to ₹${n(r.reinforcementLakh?.[2] || 0)} lakh is included in the high case only; the DISCOM decides whether it applies. Feeder headroom, route rights and sanction are never inferred.</p></details>`;
}

export function waterFactorsHTML(W) {
  if (!W?.factors?.length) return '';
  return `<div class="factor-subrows water-factors">${W.factors.map(f => `<p><span>${esc(f.label)}</span>: ${f.known === false ? '<b>unresolved</b> (planning midpoint 50)' : `<b>${Math.round(f.value * 100)}/100</b>`} × ${f.weight}% · ${esc(f.basis)}</p>`).join('')}</div>`;
}

export function sensitivityHTML(sens, S) {
  if (!sens?.rows?.length) return '<p class="hint">Sensitivity is calculated once the economics are complete.</p>';
  const max = Math.max(...sens.rows.map(r => r.swing), 0.01);
  return `<table class="cmp mini sens-table"><thead><tr><th>Input (tested range)</th><th>Margin worst → best, ₹/kg</th><th>Swing</th></tr></thead><tbody>${sens.rows.slice(0, 10).map(r => `<tr class="${r.changesDecision ? 'flip' : ''}"><th>${esc(r.label)}<small>${bound(r, r.low)} → ${bound(r, r.high)} · ${esc(r.basis)}</small></th><td>${rs(r.marginLow)} → ${rs(r.marginHigh)}</td><td><span class="swing"><i style="width:${Math.round(100 * r.swing / max)}%"></i></span>${n(r.swing, 1)}${r.changesDecision ? ' <b>sign change</b>' : ''}</td></tr>`).join('')}</tbody></table>
    ${sens.unresolved?.length ? `<p>Unresolved score inputs: ${sens.unresolved.map(u => `${PART[u.part][0]} could move the score ${u.lowScore}–${u.highScore}${u.changesDecision ? ' (crosses a tier)' : ''}`).join('; ')}. Base score ${S.score ?? '–'}.</p>` : ''}
    <p class="hint">One input at a time, others held at the base case. "Sign change" means the margin turns negative or positive within the tested range.</p>`;
}

/** One readable source line; never dump raw JSON. */
export function formatSourceLine(key, v) {
  if (v == null || v === false) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return `- ${key}: ${v}`;
  if (Array.isArray(v)) {
    const lines = v.map((item, i) => formatSourceLine(v.length > 1 ? `${key} ${i + 1}` : key, item)).filter(Boolean);
    return lines.length ? lines.join('\n') : null;
  }
  if (typeof v !== 'object') return `- ${key}: ${String(v)}`;
  const name = v.title || v.name || v.label || v.provider || key;
  const status = v.status || v.state || null;
  const date = v.date || v.asOf || v.fetched || v.fetchedAt || v.year || null;
  const link = typeof (v.url || v.href || v.link) === 'string' ? (v.url || v.href || v.link) : null;
  const bits = [name];
  if (status) bits.push(`status ${status}`);
  if (date) bits.push(String(date).slice(0, 40));
  if (link) bits.push(link);
  return `- ${bits.join(' · ')}`;
}

/** Readable Markdown brief for export. */
export function briefMarkdown(A, { site = {}, sources = {}, generatedAt = new Date().toISOString(), live = {} } = {}) {
  const S = A.score, D = A.decision, plan = A.economics, C = A.basisEconomics || plan, I = A.inputs, X = A.estimate, L = X?.load, P = X?.power;
  const lines = [];
  const row = (...c) => lines.push(`| ${c.join(' | ')} |`);
  const modelVersion = S.modelVersion || X?.version;
  const modelLine = X?.version && X.version !== modelVersion
    ? `Generated: ${generatedAt} · modelVersion ${modelVersion} · estimationVersion ${X.version}`
    : `Generated: ${generatedAt} · modelVersion ${modelVersion}`;
  const basisMode = A.basisRoute || S.strategy?.bestRoute || I.deliveryMode;
  const planDiffers = A.basisRoute && I.deliveryMode && A.basisRoute !== I.deliveryMode;
  lines.push(`# CBG site feasibility brief`, '', `Location: ${site.label || ''} (${n(site.lat, 5)}, ${n(site.lon, 5)})`, modelLine, `Plant: ${I.tpd} TPD CBG, ${I.days} days, delivery ${basisMode}${planDiffers ? ` (your plan: ${I.deliveryMode})` : ''}`, '');
  const srcNote = sourceFailureNote(live);
  if (srcNote) lines.push(`**Source gaps:** ${srcNote}`, '');
  {
    const FV = D.feasibility;
    if (FV) {
      lines.push('## Decision', '', `**${FV.headline}.** ${FV.summary}`, '');
      if (FV.why?.length) lines.push('### Why', '', ...FV.why.map(t => `- ${t}`), '');
      if (FV.conditions?.length) lines.push('### Conditions to close', '', ...FV.conditions.map(t => `- ${t}`), '');
      if (FV.nextChecks?.length) lines.push('### Next checks', '', ...FV.nextChecks.map(t => `- ${t}`), '');
      const K = FV.keyNumbers || {};
      lines.push('### Key numbers', '',
        `- Investment: ${fin(K.investmentCr) ? `₹${n(K.investmentCr, 1)} cr` : '–'}`,
        `- Profit ₹/kg (base / downside): ${fin(K.profitBase) ? n(K.profitBase, 2) : '–'} / ${fin(K.profitDown) ? n(K.profitDown, 2) : '–'}`,
        `- Yearly profit: ${fin(K.yearlyProfitCr) ? `₹${n(K.yearlyProfitCr, 1)} cr` : '–'}`,
        `- Payback: ${fin(K.paybackYears) ? `${n(K.paybackYears, 1)} years` : '–'}`,
        `- Injection: ${fin(K.injectionKm) ? `${n(K.injectionKm, 1)} km` : '–'}`,
        `- Napier coverage: ${fin(K.napierCoverage) ? `${n(K.napierCoverage, 1)}×` : '–'}`,
        `- Water depth: ${fin(K.waterDepthM) ? `${n(K.waterDepthM, 1)} m` : '–'}`,
        `- Substation: ${fin(K.substationKm) ? `${n(K.substationKm, 1)} km` : '–'}`,
        '');
      lines.push(`Site score ${S.score ?? 'pending'}/100 (for ranking sites). Evidence confidence ${D.evidence ? `${D.evidence.value}/100 (${D.evidence.label})` : D.confidence}.`, '');
    } else {
      lines.push('## Decision', '', `**${D.investigate}.** ${D.title}. ${D.summary}`, '', `Site score ${S.score ?? 'pending'}/100 (planning range ${S.range?.join('–') ?? '–'}; unresolved inputs alone ${S.unresolvedRange?.join('–') ?? '–'}). Evidence confidence ${D.evidence ? `${D.evidence.value}/100 (${D.evidence.label})` : D.confidence}.`, '');
    }
  }
  lines.push('| Part | Weight | Score | Status | Basis |', '| --- | --- | --- | --- | --- |');
  for (const [k, p] of Object.entries(S.parts)) {
    const scoreTxt = p.status === 'unknown'
      ? `Unresolved (planning ${Math.round((p.low || 0) * 100)}–${Math.round((p.high || 1) * 100)})`
      : `${Math.round(p.v * 100)}`;
    row(PART[k][0], `${(S.weights || SITE_WEIGHTS)[k]}%`, scoreTxt, p.status || '', (p.short || '').replace(/\|/g, '/'));
  }
  if (S.strategy?.routes?.length) {
    lines.push('', `### Route economics (score basis: ${ROUTE_NAMES[S.strategy.bestRoute] || '–'}, ${S.strategy.basis})`, '', '| Route | Distance km | Delivery ₹/kg | Full cost ₹/kg | Margin ₹/kg | Downside ₹/kg | Lead months |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const r of S.strategy.routes) row(ROUTE_NAMES[r.mode] || r.mode, n(r.distanceKm, 1), n(r.deliveryKg, 2), n(r.costKg, 2), n(r.marginKg, 2), n(r.downsideMargin, 2), r.leadMonths ? n(r.leadMonths) : 'with plant');
  }
  if (D.constraints?.length) lines.push('', '### Constraints', '', ...D.constraints.map(c => `- **${c.severity}**: ${c.text}`));
  {
    const V = A.investment, stress = V?.scenarios?.stress || V?.scenarios?.p90, base = V?.scenarios?.base;
    lines.push('', '## Investment case', '');
    if (!V?.ok) lines.push(`Not available: ${V?.reason || 'economics incomplete'}.`);
    else {
      lines.push(`- Equity IRR (base): ${formatIrr(base?.equityIrr)}`);
      lines.push(`- Project IRR (base): ${formatIrr(base?.projectIrr)}`);
      lines.push(`- Stress min post-ramp DSCR: ${stress?.minDscrPostRamp == null ? '–' : stress.minDscrPostRamp.toFixed(2)}`);
      if (base?.year3CfadsCr != null) {
        lines.push(`- Year-3 CFADS ₹${base.year3CfadsCr.toFixed(1)} cr vs debt service ₹${(base.year3DebtServiceCr ?? 0).toFixed(1)} cr`);
      }
      lines.push(`- Bankable: ${V.bankable ? 'yes' : 'no'}${V.reasons?.length ? ` (${V.reasons.join('; ')})` : ''}`);
      lines.push(`- Decision: ${V.decision}`);
    }
  }
  {
    const gates = S.gates || [];
    lines.push('', '## Evidence that triggered gates', '');
    if (!gates.length) lines.push('- No gates evaluated.');
    else for (const g of gates) {
      const status = g.ok === false ? 'fail' : (g.status || (g.ok ? 'pass' : 'review'));
      const bits = [`**${status}**: ${g.text || g.kind || 'gate'}`];
      if (g.basis) bits.push(`basis ${g.basis}`);
      if (g.kind === 'flood' || /flood/i.test(g.text || '')) {
        const F = I.flood || A.estimate?.flood || {};
        if (F.basis || F.handBasis) bits.push(`flood evidence ${F.basis || F.handBasis}`);
        if (F.observedFlood?.hit) bits.push(`observed flood hit (${(F.observedFlood.events || []).join(', ') || 'extent'})`);
        if (Number.isFinite(F.hand ?? F.handM)) bits.push(`HAND ${F.hand ?? F.handM} m`);
        if (Number.isFinite(F.drainDistanceKm)) bits.push(`drain ${F.drainDistanceKm} km`);
      }
      if (g.kind === 'setback' || /habitation|setback|village/i.test(g.text || '')) {
        const H = I.habitation || {};
        if (H.basis || I.setbackBasis) bits.push(`setback basis ${H.basis || I.setbackBasis}`);
        if (Number.isFinite(H.km ?? I.villageKm)) bits.push(`${(H.km ?? I.villageKm).toFixed(2)} km`);
      }
      lines.push(`- ${bits.join(' · ')}`);
    }
  }
  lines.push('', '## Delivered cost (₹/kg CBG)', '', '| Item | ₹/kg |', '| --- | --- |');
  for (const [g, title] of [['cash', 'Cash operating'], ['financing', 'Financing'], ['capital', 'Annualised capital']]) {
    const items = Object.entries(C.breakdown?.[g] || {}).filter(([, v]) => fin(v) && Math.abs(v) > 0.005);
    row(`**${title}**`, `**${n(items.reduce((s, [, v]) => s + v, 0), 2)}**`);
    for (const [id, v] of items) row(COST_LABELS[g][id] || id, n(v, 2));
  }
  row('**Full delivered cost**', `**${n(C.costKg, 2)}**`); row('Gas price (base, after 3% sales + 1% credit)', n(C.priceKg, 2)); row('Base margin', n(C.marginKg, 2)); row(`Downside margin (${DOWNSIDE_TEXT})`, n(C.downsideMargin, 2)); if (C.stateCreditKg > 0) row(`State capital incentive (${C.capitalAid?.stateLabel || C.capitalAid?.state || 'AP'}), annualised`, n(C.stateCreditKg, 2)); if (C.deliveryCreditKg > 0) row('Compression/transport payment in delivery (unverified under ACP)', n(C.deliveryCreditKg, 2)); row('Central assistance deducted from capital, ₹ crore', n(C.aidCr, 2)); if (fin(C.bridgeInterestCr)) row('Bridge-loan interest on COD+12 aid, ₹ crore', n(C.bridgeInterestCr, 2));
  if (planDiffers && plan) {
    lines.push('', '### Your plan', '', `| Your plan (${I.deliveryMode}) | Full cost ${n(plan.costKg, 2)} | Base ${n(plan.marginKg, 2)} | Downside ${n(plan.downsideMargin, 2)} |`);
  }
  if (A.sensitivity?.rows?.length) {
    lines.push('', '## Sensitivity (margin, ₹/kg)', '', '| Input | Low → high | Margin | Swing |', '| --- | --- | --- | --- |');
    for (const r of A.sensitivity.rows.slice(0, 8)) row(r.label, `${bound(r, r.low)} → ${bound(r, r.high)}`, `${n(r.marginLow, 2)} → ${n(r.marginHigh, 2)}`, `${n(r.swing, 1)}${r.changesDecision ? ' (sign change)' : ''}`);
  }
  if (L) {
    const kva = A.basisNeeds?.kva ?? A.needs?.kva ?? L.kva;
    const kwhDay = A.basisNeeds?.kwhDay ?? L.kwhDay;
    // Costed workbook kWh/kg (I.kwhPerKg), not the component load-model total.
    const costedKwhKg = I.kwhPerKg ?? L.kwhKg;
    const powerPart = S.parts?.power;
    const powerScore = powerPart?.status === 'unknown'
      ? `Unresolved (planning ${Math.round((powerPart.low || 0) * 100)}–${Math.round((powerPart.high || 1) * 100)})`
      : `${Math.round((powerPart?.v ?? 0) * 100)}/100`;
    lines.push('', '## Power', '', `Power access score: ${powerScore}.`, '', `Costed ${n(costedKwhKg, 3)} kWh/kg (workbook basis) · ${n(kwhDay)} kWh/day at nameplate, average ${n(A.basisNeeds?.averageKw ?? L.averageKw)} kW, peak ${n(A.basisNeeds?.peakKw ?? L.peakKw)} kW, ${n(kva)} kVA, transformer ${n(L.transformerKva)} kVA.`, '');
    const sel = P?.options?.selected;
    lines.push('', sel ? `Selected planning connection: ${sel.name}, ${sel.kv} kV ${sel.method}, ${n(sel.routeKm, 1)} km route, ₹${n(sel.capitalLakh)} lakh (₹${n(sel.lowLakh)}–${n(sel.highLakh)} lakh), ${sel.leadMonths?.join('–')} months. ${sel.why}.` : 'No eligible connection candidate; a labelled 5 km 11 kV planning scenario is used.', `Tariff basis: ${X?.tariffVerified ? 'verified official order' : 'planning rate; official order not verified in this app'}.`);
  }
  lines.push('', '## Unresolved checks', '', ...D.verify.filter(v => v.bad).map(v => `- ${v.text}`), ...(D.gaps || []).map(g => `- ${g}`));
  lines.push('', '## Next actions', '', ...nextActions(A).map((a, i) => `${i + 1}. ${a.text}`));
  lines.push('', '## Sources and dates', '');
  const sourceLines = [];
  for (const [k, v] of Object.entries(sources || {})) {
    const line = formatSourceLine(k, v);
    if (line) sourceLines.push(line);
  }
  if (live.gw?.category) sourceLines.push(formatSourceLine('Groundwater category', { name: live.gw.category.category, status: live.gw.category.source || 'category', date: live.gw.category.year || null }));
  if (sourceLines.length) lines.push(...sourceLines);
  else lines.push('- No live source snapshot attached; library priors and mapped layers apply as labelled in Evidence.');
  lines.push('', '---', 'Screening assessment. Mapped assets, land cover and monitoring wells are leads, not approvals, entitlements or contracts. GA residual capacity (own and adjacent GAs) caps GAIL offtake only on the CGD and cascade routes, per GOBARdhan handbook cl. 5.3.1.');
  return lines.join('\n');
}
