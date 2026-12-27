/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * Pure builders. Mount the shared bar, nav and ONE screen in a .m88-shell.
 * The owner delegates [data-m88-tab], [data-m88-jump] and [data-m88-action].
 * detailBags are trusted HTML from the existing feature builders, never source text.
 * Import ./model88.css from the browser entry (keep this module usable in Node).
 */
import { esc, gdir, gstreet } from '../app.js';
import { SOURCES } from '../estimation.js';
import { parseLatLon } from '../lib/geo.js';
import { moneyBand, scoreBand } from './score-band.js';

/** True when a title is only coordinates (or "Pinned site · lat, lon") — never show those twice. */
function titleLooksLikeCoords(t) {
  if (!t) return false;
  const s = String(t).trim();
  if (/^pinned site$/i.test(s)) return true;
  const stripped = s.replace(/^pinned site\s*[·•\-–—]\s*/i, '');
  return !!(parseLatLon(stripped) || parseLatLon(s));
}

const fin = Number.isFinite;
const num = (x, d = 0) => fin(x) ? x.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
const unit = (x, suffix, d = 0) => fin(x) ? `${num(x, d)}${suffix}` : '—';
const rs = (x, d = 1) => fin(x) ? `${x < 0 ? '−' : ''}₹${num(Math.abs(x), d)}` : '—';
/** Ledger Measured column: raw observation (string or number+unit), never the scaled score. */
const formatMeasured = (f, { decimals } = {}) => {
  if (f?.measuredText) return String(f.measuredText);
  if (typeof f?.measured === 'string' && f.measured) return f.measured;
  if (!fin(f?.measured)) return '—';
  const d = decimals != null ? decimals
    : (f.unit === '₹/kg' || f.unit === '×' || (f.measured < 10 && !f.unit) ? 2 : 1);
  return `${num(f.measured, d)}${f.unit ? ` ${f.unit}` : ''}`;
};
const cr = x => fin(x) ? `${rs(x)} cr` : '—';
const pct = r => fin(r) ? unit(r * 100, '%', 1) : '—';
const signed = (x, d = 0) => fin(x) ? `${x < 0 ? '−' : x > 0 ? '+' : ''}${num(Math.abs(x), d)}` : '—';
const many = (n, singular, plural = singular + 's') => `${num(n)} ${n === 1 ? singular : plural}`;
const theme = b => `--m88-color:${b.color};--m88-fg:${b.text};--m88-bg:${b.bg}`;
const bandWord = b => b.word || b.label;
const rated = (s, b) => `<span class="m88-rated" style="${theme(b)}">${esc(s)} <small>· ${esc(bandWord(b))}</small></span>`;
const chip = (label, band) => `<span class="m88-chip" style="${theme(band)}">${esc(label)}</span>`;
const button = (text, attrs, primary = false) => `<button type="button" class="m88-btn${primary ? ' m88-primary' : ''}" ${attrs}>${esc(text)}</button>`;
const hint = text => `<div class="m88-hint">${esc(text)}</div>`;
const section = (feature, inner, classes = '') => `<section id="m88-${feature}" class="m88-card m88-section ${classes}" data-feature="${feature}">${inner}</section>`;
const screen = (label, html) => `<section class="m88-screen" aria-label="${label}">${html}</section>`;
const heading = (title, aside = '', main = false) => `<div class="m88-heading"><h${main ? '1' : '2'}>${esc(title)}</h${main ? '1' : '2'}>${aside}</div>`;
const tr = (label, cells) => `<tr><th scope="row">${esc(label)}</th>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
/** Table + phone cards. `rowItems` optional: [{ title, cells, style?, bandGrid? }]. */
const table = (labels, rows, cls = '', foot = '', rowItems = null) => {
  const scroll = `<div class="m88-scroll"><table class="m88-table ${cls}"><thead><tr>${labels.map(l => `<th scope="col">${esc(l)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>${foot}</table><span class="m88-scroll-cue" hidden>Scroll →</span></div>`;
  if (!rowItems?.length) return scroll;
  const cards = rowItems.map(r => {
    const pairs = r.cells.map((c, i) => `<div class="m88-kv"><span class="m88-lbl">${esc(labels[i + 1] || '')}</span><div class="m88-kv-val">${c}</div></div>`).join('');
    const grid = r.bandGrid ? ' m88-kv-grid' : '';
    return `<article class="m88-data-card"${r.style ? ` style="${r.style}"` : ''}><h3>${esc(r.title)}</h3><div class="m88-kv-list${grid}">${pairs}</div></article>`;
  }).join('');
  return `${scroll}<div class="m88-table-cards" data-feature="table-cards">${cards}</div>`;
};
const tabLink = (tab, jump = '') => `href="#m88-${jump || tab}" data-m88-tab="${tab}"${jump ? ` data-m88-jump="${jump}"` : ''}`;
const coverBand = x => scoreBand(!fin(x) ? null : x >= 1.3 ? 100 : x >= 1 ? 50 : 0);
const returnBand = (r, target, calculated) => scoreBand(!calculated ? null : !fin(r) || r <= 0 ? 0 : r * 100 >= target ? 100 : 50);
const cover = (x, d = 2) => rated(unit(x, '×', d), coverBand(x));
const safePoint = p => Array.isArray(p) && p.length === 2 && p.every(fin);
const decisionBand = d => {
  if (d.gateFail || d.outcome === 'Not feasible' || d.outcome === 'NOT FEASIBLE') return scoreBand(0);
  if (d.outcome?.startsWith?.('Not yet verified')) {
    const b = scoreBand(d.score, { blockStrong: true, bandCap: 79 });
    return { ...b, label: d.outcome, word: d.outcome, verdict: d.outcome };
  }
  const cap = (d.pendingHard?.length) ? 79 : null;
  return scoreBand(d.score, { blockStrong: !!cap, bandCap: cap });
};

/** Peek chrome for phone/tablet sheet: score chip, verdict, profit/kg. */
export function peekSummaryHTML(vm) {
  const d = vm.decision, k = d.keyNumbers || {}, s = vm.shell || {}, b = decisionBand(d);
  const bank = d.bankable || {};
  const ev = d.evidence || {};
  const name = s.placeName || 'Pinned site';
  const failPeek = d.gateFail || d.outcome === 'Not feasible' || d.outcome === 'NOT FEASIBLE';
  const score = failPeek ? '—' : (fin(d.score) ? (Number.isInteger(d.score) ? num(d.score) : num(d.score, 1)) : '—');
  const evN = `${num(ev.attached ?? 0)}/${num(ev.total ?? 11)}`;
  // Board 10 peek: name, score, margin, bankable, evidence (Pin A → 0/11).
  // role=button: tap/Enter raises peek → half so tabs become reachable on phone.
  return `<div class="m88-peek" data-feature="shell-peek" role="button" tabindex="0" aria-label="Expand analysis sheet" style="${theme(b)}">
    <div class="m88-peek-copy">
      <div class="m88-peek-name">${esc(name)}</div>
      <div class="m88-peek-verdict">${esc(d.headline || bandWord(b))}</div>
      ${d.scoreSourceNote ? `<div class="m88-peek-hint muted">${esc(d.scoreSourceNote)}</div>` : ''}
      <div class="m88-peek-metrics">
        <span class="m88-peek-score m88-num" title="Site score">${score}<small>/100</small></span>
        <span class="m88-peek-margin m88-num m88-peek-profit" title="Base margin">${rs(k.profitBase)}<small>/kg</small></span>
        <span class="m88-peek-bank" title="Bankable">${esc(bank.label || (bank.ok ? 'Bankable' : '—'))}</span>
        <span class="m88-peek-evidence" data-evidence-ratio="${esc(evN)}" title="Proofs attached">Evidence ${esc(evN)}</span>
      </div>
    </div>
    ${chip(bandWord(b), b)}
  </div>`;
}

export function shellTopBarHTML(vm, opts = {}) {
  const { shell: s, decision: d } = vm, pt = opts.pt || s.coords, valid = safePoint(pt);
  // Place name if reverse-geocode (or a real saved name) resolves; else "Pinned site · lat, lon" once.
  const named = s.placeName || (opts.title && !titleLooksLikeCoords(opts.title) ? opts.title : null);
  const coords = valid ? `${num(pt[1], 4)}, ${num(pt[0], 4)}` : '';
  const placeLine = named ? (coords ? `${esc(named)} · ${coords}` : esc(named)) : (coords ? `Pinned site · ${coords}` : 'Pinned site');
  // Sticky mini-bar: name only (or "Pinned site") — coords stay once in the main place line.
  const placeShort = named ? esc(named) : 'Pinned site';
  const district = s.district && (/\bdistrict$/i.test(s.district) ? s.district : `${s.district} district`);
  const geo = [district, s.state].filter(Boolean).join(', ');
  const area = s.gasAreaName ? `${s.gasAreaName} gas area` : s.gasArea ? `Gas area ${s.gasArea}` : '';
  const b = decisionBand(d);
  const scoreChip = `<span class="m88-chip m88-top-score" style="${theme(b)}" title="${esc(bandWord(b))}">${fin(d.score) && !Number.isInteger(d.score) ? num(d.score, 1) : num(d.score)}</span>`;
  const mapLink = (label, href, action) => valid
    ? `<a class="m88-menu-item" data-m88-action="${action}" href="${esc(href(pt))}" target="_blank" rel="noopener">${label}</a>`
    : `<button type="button" class="m88-menu-item" disabled>${esc(label)}</button>`;
  const exportItems = opts.exportMenuHTML || `<button type="button" class="m88-menu-item" data-m88-action="export-report" data-export-report>Full site report</button>
    <button type="button" class="m88-menu-item" data-export-brief>Feasibility brief</button>`;
  const tpd = s.tpd ?? 15;
  const routes = s.routes || [];
  const routeVal = s.route || 'best';
  const best = routes.find(r => r.chosen) || routes[0];
  const bestLabel = best ? `Best · ${best.label}` : 'Best · auto';
  const routeOpts = [
    `<option value="best"${routeVal === 'best' ? ' selected' : ''}>${esc(bestLabel)}</option>`,
    ...routes.map(r => `<option value="${esc(r.id)}"${routeVal === r.id ? ' selected' : ''}>${esc(r.label)} · ${num(r.siteScore, 1)} · ${rs(r.margin)}</option>`),
  ].join('');
  const routeSelect = routes.length
    ? `<label class="m88-route" data-feature="shell-route"><span class="m88-lbl">Route</span>
        <select data-k="route" aria-label="Delivery route for score and money">${routeOpts}</select></label>`
    : '';
  return `<header class="m88-card m88-topbar" data-feature="shell-top-bar">
    <div class="m88-topbar-row m88-topbar-id">
      <div class="m88-place"${named ? ` title="${esc(named)}"` : ''}>${placeLine}</div>
      ${scoreChip}
      <span class="m88-mini-verdict" hidden>${esc(bandWord(b))}</span>
    </div>
    <div class="m88-topbar-meta">${hint([geo, area, 'drag the pin to compare nearby spots'].filter(Boolean).join(' · '))}</div>
    <div class="m88-topbar-row m88-actions">
      <div class="m88-size" role="group" aria-label="Plant size in tonnes of gas per day">
        <button type="button" class="m88-btn m88-step" data-m88-tpd-step="-1" aria-label="Decrease plant size">−</button>
        <input type="number" min="1" max="100" step="1" data-k="tpd" aria-label="Plant size in tonnes of gas per day" value="${esc(tpd)}">
        <button type="button" class="m88-btn m88-step" data-m88-tpd-step="1" aria-label="Increase plant size">+</button>
        <span class="m88-size-unit">tonnes gas / day</span>
      </div>
      ${routeSelect}
      ${button(opts.saved ? 'Save changes' : 'Save', 'data-m88-action="save"', true)}
      <details class="m88-export-menu m88-more-menu"><summary class="m88-btn" aria-label="More actions">More ⋯</summary>
        <div class="m88-menu" role="menu">
          ${mapLink('Directions', gdir, 'directions')}
          ${mapLink('Street View', gstreet, 'street-view')}
          <button type="button" class="m88-menu-item" data-m88-action="copy-link">Copy link</button>
          <div class="m88-menu-label">Export report</div>
          ${exportItems}
        </div>
      </details>
    </div>
    <div class="m88-mini-bar" hidden aria-hidden="true"><span class="m88-place-mini">${placeShort}</span>${scoreChip}<span class="m88-mini-verdict">${esc(bandWord(b))}</span></div>
  </header>`;
}

export function tabsHTML(active = 'decision', openTodoCount = 0) {
  // UI 9.4-S: To-do merges into Checks (one tab). `todo` requests redirect to checks.
  const tab = active === 'todo' ? 'checks' : active;
  const tabs = {
    decision: ['Decision', 'Decision'],
    ledger: ['Score ledger', 'Ledger'],
    money: ['Money', 'Money'],
    site: ['Delivery & site', 'Delivery'],
    supply: ['Napier supply', 'Supply'],
    insights: ['Insights', 'Insights'],
    checks: ['Checks & evidence', 'Checks'],
    compare: ['Compare', 'Compare'],
    workings: ['Show workings (analysts)', 'Workings'],
  };
  return `<nav class="m88-tabs" aria-label="Analysis sections" data-feature="shell-tabs">${Object.entries(tabs).map(([id, [full, short]]) =>
    `<button type="button" class="m88-tab" data-m88-tab="${id}"${tab === id ? ' aria-current="page"' : ''}><span class="m88-tab-full">${esc(full)}</span><span class="m88-tab-short">${esc(short)}</span>${id === 'checks' && openTodoCount ? ` <span class="m88-count">${num(openTodoCount)}</span>` : ''}</button>`).join('')}</nav>`;
}

/** Confirmed / Confirmed (policy) / Mapped / Estimate status chip. */
export function statusChipHTML(status) {
  const known = ['Confirmed', 'Confirmed (policy)', 'Mapped', 'Estimate'];
  const s = known.includes(status) ? status : 'Estimate';
  const cls = s === 'Confirmed' || s === 'Confirmed (policy)'
    ? 'm88-status-confirmed'
    : s === 'Mapped' ? 'm88-status-mapped' : 'm88-status-estimate';
  return `<span class="m88-status ${cls}">${esc(s)}</span>`;
}

function decisionTiles(vm) {
  const { money: m, decision: d } = vm, k = d.keyNumbers, b = m.base, bad = m.badYear;
  const muted = d.gateFail || d.outcome === 'NOT FEASIBLE';
  const muteNote = 'Not relevant until the site issue is fixed';
  const tile = (key, val, note, band, status = null) => muted
    ? `<div class="m88-card m88-tile m88-tile-muted"><div class="m88-lbl">${key}</div>
      <div class="m88-num m88-tile-value">${esc(val)}</div><div class="m88-hint">${esc(muteNote)}</div></div>`
    : `<div class="m88-card m88-tile"${band ? ` style="${theme(band)}"` : ''}><div class="m88-lbl">${key}${status ? ` ${statusChipHTML(status)}` : ''}</div>
    <div class="m88-num m88-tile-value">${esc(val)}</div><div class="m88-hint">${band ? `<b class="m88-word">${bandWord(band)}</b> · ` : ''}${esc(note)}</div></div>`;
  // F.4: Decision payback = investmentCase base (same figure Money table shows for Base case).
  const payback = m.paybackYears ?? k.paybackYears;
  const irr = k.equityIrr ?? b.equityIrrPostTax;
  return `<div class="m88-tiles m88-tiles-8" data-feature="decision-key-numbers">
    ${tile('Profit per kg', rs(k.profitBase, 2), 'after every cost and paying back the plant', moneyBand(k.profitBase), 'Estimate')}
    ${tile('Profit per year', cr(m.yearlyProfitCr), `at ${num(m.output)}% output, ${unit(fin(m.annualKg) ? m.annualKg / 1e6 : null, ' M kg gas', 2)}`, moneyBand(k.profitBase), 'Estimate')}
    ${tile('In a bad year', `${rs(bad.marginKg)} / kg`, `price ${signed(100 * bad.price)}%, grass ${signed(100 * bad.feed)}%, output ${pct0(bad.outputAbsUtil)}`, moneyBand(bad.marginKg), 'Estimate')}
    ${tile('Total investment', cr(k.investmentCr), `govt grant ${cr(m.grantCr)} · equity at close ${cr(m.equityAtCloseCr ?? m.fundingEquityCr)} · peak equity (until grant) ${cr(m.equityCr)}`, null, 'Estimate')}
    ${tile('Return on your money', b.ok && irr == null ? 'Loss' : pct(irr), `a year, after tax · ${paybackText(payback, b.ok)}`, returnBand(irr, m.investment?.discountRatePct, b.ok), 'Estimate')}
    ${tile('Bank comfort', unit(k.loanCover ?? b.minDscr, '×', 2), 'cash covers loan repayments; banks want 1.3×', coverBand(k.loanCover ?? b.minDscr), 'Estimate')}
    ${tile('Cash back', fin(payback) ? unit(payback, ' yrs', 1) : '—', 'years to recover your equity (base case)', null, 'Estimate')}
    ${tile('Napier cover', unit(k.napierCoverage, '×', 1), 'usable grass supply ÷ plant need in the catchment', scoreBand(fin(k.napierCoverage) ? Math.min(100, k.napierCoverage * 40) : null), 'Mapped')}</div>`;
}
const paybackText = (y, ok) => fin(y) ? `cash back in ${num(y, 1)} years` : ok ? 'cash not recovered within the term' : 'cash return not known';
const pct0 = r => fin(r) ? unit(r * 100, '%') : '—';

const countPhrase = (n, one, manyText) => n === 1 ? `1 ${one}` : `${num(n)} ${manyText}`;

function gaugeHTML(feature, label, valueHtml, pct, band, sub) {
  const p = Math.max(0, Math.min(100, fin(pct) ? pct : 0));
  return `<div class="m88-card m88-gauge" data-feature="${esc(feature)}" style="${theme(band || scoreBand(null))};--m88-score:${p}%">
    <div class="m88-ring m88-ring-sm"><div><strong class="m88-num">${valueHtml}</strong></div></div>
    <div class="m88-gauge-copy"><div class="m88-lbl">${esc(label)}</div>${sub ? `<div class="m88-hint">${sub}</div>` : ''}</div>
  </div>`;
}

export function decisionHTML(vm, A) {
  const { decision: d, shell: s, todo: t } = vm;
  const loading = d.sourcesIncomplete;
  // Never present source-check n/N as "Evidence" here — Evidence is proofsAttached/11 only.
  const checking = 'Checking live sources…';
  if (loading) {
    const sp = s.sourceProgress;
    const mandalWait = /could not be confirmed|Confirming location in Andhra Pradesh/i.test(d.headline || '');
    const title = mandalWait ? d.headline : checking;
    const srcHint = sp
      ? `Live sources ${num(sp.settled)} of ${num(sp.total)} finished${sp.gaps ? ` · ${many(sp.gaps, 'gap')}` : ''}. Evidence stays proofs attached / 11 (0 until you upload).`
      : 'Evidence is proofs attached / 11 — not the live-source counter.';
    const waitCopy = mandalWait
      ? `<p>${esc(d.reason || d.headline)}</p>`
      : '<p>Score, band and verdict appear when the score inputs are in.</p>';
    return screen('Decision', section('decision-verdict', `<div class="m88-hero-copy"><h1>${esc(title)}</h1>${waitCopy}${hint(srcHint)}</div>`, 'm88-hero'));
  }
  const fail = d.gateFail || d.outcome === 'Not feasible' || d.outcome === 'NOT FEASIBLE';
  const pendingV = d.outcome?.startsWith?.('Not yet verified') ? d.outcome : null;
  const b = fail ? scoreBand(0) : decisionBand(d);
  const n = t.openCount;
  const planning = d.planningRange ? `Score could move between ${num(d.planningRange[0])} and ${num(d.planningRange[1])} as quotes come in` : 'Score range not available yet';
  const bank = d.bankable || {};
  const conf = d.dataConfidence || {};
  const ev = d.evidence || {};
  const evAttached = ev.attached ?? 0;
  const evTotal = ev.total ?? 11;
  const confPct = conf.score ?? null;
  const chipBand = pendingV ? scoreBand(d.score, { blockStrong: true, bandCap: 79 }) : b;
  const siteChip = fail ? chip('Site · Not feasible', scoreBand(0)) : chip(`Site · ${d.siteVerdict?.label || b.label}`, chipBand);
  const bankChip = chip(`Bankable · ${bank.label || 'Not tested'}`, bank.band || scoreBand(null));
  const closeChip = chip(n ? `${many(n, 'thing')} to close` : 'Nothing open', scoreBand(n ? 50 : 100));
  const scoreDisplay = fail ? '—' : (fin(d.score) ? (Number.isInteger(d.score) ? num(d.score) : num(d.score, 1)) : '—');
  const gauges = `<div class="m88-gauges" data-feature="decision-gauges">
    <div data-feature="decision-score-ring">${gaugeHTML('decision-gauge-score', 'Site score', scoreDisplay, fail ? 0 : (fin(d.score) ? d.score : 0), b, 'out of 100')}</div>
    ${gaugeHTML('decision-gauge-bankable', 'Bankable', esc(bank.ok ? 'Yes' : (bank.label === 'Not tested' ? '—' : 'No')), bank.ok ? 100 : (fin(bank.baseCover) ? Math.min(100, (bank.baseCover / (bank.minBase || 1.3)) * 100) : 0), bank.band || scoreBand(null), esc(bank.reason || ''))}
    ${gaugeHTML('decision-gauge-confidence', 'Data confidence', fin(confPct) ? `${num(confPct, 0)}%` : '—', confPct, scoreBand(confPct), `Confirmed ${num(conf.confirmed, 0)}% · Mapped ${num(conf.mapped, 0)}% · Estimate ${num(conf.estimate, 0)}%`)}
    ${gaugeHTML('decision-gauge-evidence', 'Evidence', `<span data-evidence-ratio="${num(evAttached)}/${num(evTotal)}">${num(evAttached)}/${num(evTotal)}</span>`, evTotal ? 100 * evAttached / evTotal : 0, scoreBand(evTotal ? 100 * evAttached / evTotal : null), 'proofs attached')}
  </div>`;
  const hero = section('decision-verdict', `<div class="m88-hero-copy"><div class="m88-actions">${siteChip}${bankChip}${closeChip}
    ${d.moneyFinal === false
      ? `<button type="button" class="m88-btn" disabled data-feature="bank-pack-disabled">Bank pack (PDF)</button><button type="button" class="m88-btn" disabled>Bank pack (Excel)</button>`
      : `${button('Bank pack (PDF)', 'data-m88-action="export-bank-pack-pdf"')}${button('Bank pack (Excel)', 'data-m88-action="export-bank-pack-xlsx"')}`}</div>
    <h1>${esc(d.headline)}</h1><p>${esc(d.reason)}</p>${d.scoreSourceNote ? hint(d.scoreSourceNote) : ''}${d.provisional ? hint((d.stillLoading || []).join(', ') || 'Sources still loading') : ''}${hint(planning)}</div>`, 'm88-hero');
  const howRows = d.parts.map(p => {
    const earned = fin(p.earned) ? num(p.earned, 1) : '—';
    const lost = fin(p.lost) ? num(p.lost, 1) : '—';
    const status = p.factors?.some(f => f.status === 'Confirmed' || f.status === 'Confirmed (policy)')
      ? (p.factors.some(f => f.status === 'Confirmed') ? 'Confirmed' : 'Confirmed (policy)')
      : p.factors?.some(f => f.status === 'Mapped') || p.status === 'mapped' ? 'Mapped' : 'Estimate';
    return { title: p.label, cells: [unit(p.weightPct, '%'), rated(num(p.score100), p.band), earned, lost, statusChipHTML(status)], style: theme(p.band) };
  });
  const howTable = section('decision-how-score', heading('How the score is made', hint('Points per part · open Score ledger for factor detail'))
    + `<div data-feature="decision-score-parts">${table(['Part', 'Weight', 'Score', 'Earned', 'Lost', 'Status'], howRows.map(r => tr(r.title, r.cells)).join(''), 'm88-wide', '', howRows)}</div>`
    + `<a class="m88-text-link" ${tabLink('ledger')}>Open the Score ledger</a>`);
  const whySec = section('decision-why', heading('Why it works')
    + (d.positives.map(x => `<p class="m88-bullet"><i></i>${esc(x)}</p>`).join('') || hint('No clear advantages have been established.')));
  const topLost = (d.topLost || []).map(x => `<div class="m88-lost-row"><div><b class="m88-num">−${num(x.lost, 1)}</b> ${esc(x.label)} <small>${esc(x.partLabel)}</small> ${statusChipHTML(x.status)}</div><p>${esc(x.fix)}</p></div>`).join('');
  const topLostSec = section('decision-top-lost', heading('Top points left on the table') + (topLost || hint('No points lost on the current route.')));
  const strip = d.routeStrip || {};
  const stripCard = (key, row, title) => {
    if (!row) return `<div class="m88-card m88-route-card m88-tile-muted"><div class="m88-lbl">${esc(title)}</div><div class="m88-hint">Not available</div></div>`;
    return `<div class="m88-card m88-route-card"${key === 'best' ? ' data-best' : ''}><div class="m88-lbl">${esc(title)}</div>
      <div class="m88-num">${num(row.siteScore ?? row.score, 1)}</div>
      <div class="m88-hint">${rs(row.margin)} / kg · ${esc(row.label || row.id)}</div></div>`;
  };
  const routeStrip = section('decision-route-strip', heading('Route strip', hint('Best vs trunk-only vs cascade-only'))
    + `<div class="m88-route-strip">${stripCard('best', strip.best, 'Best')}${stripCard('trunk', strip.trunk, 'Trunk only')}${stripCard('cascade', strip.cascade, 'Cascade only')}</div>`);
  const blockers = (d.blockers || []).map(x => `<p class="m88-bullet"><span class="m88-tag" style="${theme(scoreBand(0))}">CAP</span>${esc(x)}</p>`).join('');
  const gateRows = (d.gates || []).map(g => {
    const ok = g.ok === true || g.status === 'pass';
    const bad = g.ok === false || g.status === 'fail';
    return { title: g.kind || 'gate', cells: [esc(g.status || (ok ? 'pass' : bad ? 'fail' : 'review')), esc(g.text || '')], style: theme(scoreBand(bad ? 0 : ok ? 100 : 50)) };
  });
  const gatesSec = section('decision-gates', heading('Gates') + (gateRows.length
    ? table(['Gate', 'Status', 'Detail'], gateRows.map(r => tr(r.title, r.cells)).join(''), '', '', gateRows)
    : hint('No plot gates evaluated yet.')));
  const blockersSec = section('decision-blockers', heading('Blockers') + (blockers || hint('No score caps are binding right now.')));
  const pt = s.coords;
  const mapSec = section('decision-map', heading('Map')
    + (safePoint(pt)
      ? `<p class="m88-hint">Pin ${num(pt[1], 4)}, ${num(pt[0], 4)}. Use the map to drag the pin or show the catchment radius.</p>
        <div class="m88-actions">${button('Show radius on map', 'data-fit-site')}${button('Map layers', 'data-m88-action="map-layers"')}</div>`
      : hint('Drop a pin on the map to locate this site.')));
  const next = t.items.filter(x => !x.done);
  const epc = next.some(x => x.id === 'verify:economics'), power = next.some(x => x.id === 'verify:power');
  const nextCounts = [
    countPhrase(t.counts.MONEY, 'changes the money', 'change the money'),
    countPhrase(t.counts.SITE, 'is a site check', 'are site checks'),
    countPhrase(t.counts.PAPER, 'is paperwork', 'are paperwork'),
  ].join(', ');
  const nextSec = `<a class="m88-card m88-next" data-feature="decision-next-step" ${tabLink('checks')}><div><b>Next step: ${epc && power ? 'get an EPC quote and a DISCOM letter' : esc(next[0]?.what || 'review the completed checks')}</b>
    ${hint(`${many(t.openCount, 'open item')} · ${nextCounts}`)}</div><span class="m88-btn m88-primary">Open the to-do list</span></a>`;
  return screen('Decision', `${hero}${gauges}${decisionTiles(vm)}${howTable}${topLostSec}${routeStrip}
    <div class="m88-pair">${whySec}${section('decision-risks', heading('What could go wrong') + (d.risks.map(r => `<p class="m88-bullet"><span class="m88-tag" style="${theme(scoreBand(r.stops ? 0 : 50))}">${esc(r.tag)}</span>${esc(r.text)}</p>`).join('') || hint('No specific risks flagged by the checks so far.')))}</div>
    <div class="m88-pair">${blockersSec}${gatesSec}</div>
    ${mapSec}
    ${nextSec}`);
}

export function ledgerHTML(vm, A, opts = {}) {
  const L = vm.ledger || {};
  const sort = opts.sort || L.sort || 'lost';
  const factors = [...(L.factors || [])].sort((a, b) => {
    if (sort === 'earned') return (b.earned || 0) - (a.earned || 0);
    if (sort === 'label') return String(a.label).localeCompare(String(b.label));
    if (sort === 'part') return String(a.partLabel).localeCompare(String(b.partLabel)) || (b.lost || 0) - (a.lost || 0);
    return (b.lost || 0) - (a.lost || 0);
  });
  const conf = L.dataConfidence || {};
  const sortBar = `<div class="m88-ledger-sort" data-feature="ledger-sort" role="group" aria-label="Sort factors">
    ${[['lost', 'Points lost'], ['earned', 'Points earned'], ['part', 'Part'], ['label', 'Name']].map(([id, label]) =>
      `<button type="button" class="m88-btn${sort === id ? ' m88-primary' : ''}" data-m88-ledger-sort="${id}">${esc(label)}</button>`).join('')}
  </div>`;
  const rows = factors.map(f => {
    return {
      id: f.id,
      title: f.label,
      cells: [
        esc(f.partLabel),
        esc(formatMeasured(f)),
        `<span class="m88-num">${num(f.earned, 1)}</span> / ${num(f.available, 1)}`,
        `<span class="m88-num">${num(f.lost, 1)}</span>`,
        statusChipHTML(f.status),
      ],
      factor: f,
    };
  });
  const body = rows.map(r => `<tr data-m88-ledger-row="${esc(r.id)}" tabindex="0"><th scope="row">${esc(r.title)}</th>${r.cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  const cards = rows.map(r => {
    const f = r.factor;
    return `<article class="m88-data-card m88-ledger-card" data-m88-ledger-row="${esc(r.id)}" tabindex="0">
      <h3>${esc(f.label)} ${statusChipHTML(f.status)}</h3>
      <div class="m88-kv-list">
        <div class="m88-kv"><span class="m88-lbl">Part</span><div class="m88-kv-val">${esc(f.partLabel)}</div></div>
        <div class="m88-kv"><span class="m88-lbl">Measured</span><div class="m88-kv-val">${esc(formatMeasured(f))}</div></div>
        <div class="m88-kv"><span class="m88-lbl">Earned / available</span><div class="m88-kv-val m88-num">${num(f.earned, 1)} / ${num(f.available, 1)}</div></div>
        <div class="m88-kv"><span class="m88-lbl">Lost</span><div class="m88-kv-val m88-num">${num(f.lost, 1)}</div></div>
      </div>
      <p class="m88-hint">${esc(f.rule || '')}</p>
    </article>`;
  }).join('');
  const detail = opts.detailId ? factors.find(f => f.id === opts.detailId) : null;
  const detailHtml = detail ? `<aside class="m88-card m88-ledger-detail" data-feature="ledger-detail" id="m88-ledger-detail">
    <div class="m88-heading"><h2>${esc(detail.label)}</h2>${statusChipHTML(detail.status)}</div>
    <p>${esc(detail.basis || detail.rule || '')}</p>
    <dl class="m88-ledger-dl">
      <div><dt>Measured</dt><dd class="m88-num">${esc(formatMeasured(detail))}</dd></div>
      <div><dt>Rule</dt><dd>${esc(detail.rule || '—')}</dd></div>
      <div><dt>Formula</dt><dd>${esc(detail.formula || '—')}</dd></div>
      <div><dt>Points</dt><dd class="m88-num">${num(detail.earned, 1)} earned of ${num(detail.available, 1)} · lost ${num(detail.lost, 1)}</dd></div>
      <div><dt>Source</dt><dd>${esc(detail.sourceName || '—')}${detail.sourceDate ? ` · ${esc(detail.sourceDate)}` : ''}</dd></div>
      <div><dt>Win points back</dt><dd>${esc(detail.winBack || '—')}</dd></div>
    </dl>
    <button type="button" class="m88-btn" data-m88-ledger-close>Close detail</button>
  </aside>` : hint('Tap a row to see inputs, formula, source and how to win points back.');
  const gateItems = (L.gates || []).map(g => ({
    title: g.kind || 'gate',
    cells: [esc(g.status || '—'), esc(g.text || '')],
    style: theme(scoreBand(g.ok === false || g.status === 'fail' ? 0 : g.ok === true || g.status === 'pass' ? 100 : 50)),
  }));
  const p = vm.shell?.sourceProgress;
  const sourceFoot = `<footer class="m88-ledger-footer" data-feature="ledger-source-footer" aria-live="polite">${
    p ? `Sources checked ${num(p.settled)}/${num(p.total)}${p.gaps ? ` · ${many(p.gaps, 'gap')}` : ''}${p.skipped ? ` · ${p.skipped} skipped` : ''}`
      : 'Source checks pending'
  }</footer>`;
  return screen('Score ledger', `${section('ledger-summary', heading('Score ledger', hint(`Data confidence: Confirmed ${num(conf.confirmed, 0)}% · Mapped ${num(conf.mapped, 0)}% · Estimate ${num(conf.estimate, 0)}%`), true) + sortBar)}
    ${section('ledger-factors', table(['Factor', 'Part', 'Measured', 'Earned / avail.', 'Lost', 'Status'], body, 'm88-wide m88-ledger-table')
      + `<div class="m88-table-cards" data-feature="table-cards">${cards}</div>`)}
    ${section('ledger-detail-panel', detailHtml)}
    ${section('ledger-gates', heading('Gates') + (gateItems.length
      ? table(['Gate', 'Status', 'Detail'], gateItems.map(r => tr(r.title, r.cells)).join(''), '', '', gateItems)
      : hint('No gates on this assessment.')))}
    ${sourceFoot}`);
}

function moneyHeadlineHTML(vm) {
  const m = vm.money, k = vm.decision.keyNumbers;
  const irr = m.equityIrr ?? k.equityIrr;
  const npv = m.equityNpvCr ?? m.base?.equityNpvCr;
  const payback = m.paybackYears ?? k.paybackYears;
  const tile = (label, val, note, band, status = 'Estimate') =>
    `<div class="m88-card m88-tile"${band ? ` style="${theme(band)}"` : ''} data-feature="money-headline">
      <div class="m88-lbl">${esc(label)} ${statusChipHTML(status)}</div>
      <div class="m88-num m88-tile-value">${val}</div>
      <div class="m88-hint">${esc(note)}</div></div>`;
  return `<div class="m88-tiles m88-tiles-6" data-feature="money-headlines">
    ${tile('Base margin', rs(m.marginKg), '₹/kg after every cost', moneyBand(m.marginKg))}
    ${tile('Bad-year margin', rs(m.downsideMarginKg ?? m.badYear?.marginKg), '₹/kg stressed case', moneyBand(m.downsideMarginKg ?? m.badYear?.marginKg))}
    ${tile('Annual surplus', cr(m.yearlyProfitCr), '₹ cr / year at base output', moneyBand(m.marginKg))}
    ${tile('Equity return', m.base?.ok && irr == null ? 'Loss' : pct(irr), 'after tax', returnBand(irr, m.investment?.discountRatePct, m.base?.ok))}
    ${tile('Value today @ 12%', cr(npv), 'equity value today', moneyBand(fin(npv) ? npv : null))}
    ${tile('Payback', fin(payback) ? unit(payback, ' yrs', 1) : '—', 'years to recover equity', null)}
  </div>`;
}

function priceToProfitHTML(vm, opts = {}) {
  const m = vm.money, p = m.priceToProfit, part = vm.decision.parts.find(x => x.id === 'economics');
  const detailId = opts.detailId || null;
  const routeName = vm.site?.headlines?.routeLabel
    || (vm.shell.routes || []).find(r => r.id === vm.shell.selectedRouteId)?.label
    || (vm.shell.routes || []).find(r => r.chosen)?.label
    || 'Selected route';
  const head = heading('Waterfall per kg', `<div class="m88-hint">${esc(routeName)} · running cost ${rated(num(part?.score100), part?.band)}</div>`, true);
  if (!p.rows.length) return section('money-price-to-profit', head + hint('A full price and cost breakdown is not available yet.'));
  let running = 0;
  const bars = p.rows.map(r => {
    const start = running;
    running += r.displayKg;
    return { ...r, start, end: running };
  });
  bars.push({ ...p.total, start: 0, end: p.marginKg, note: `${cr(m.yearlyProfitCr)} a year at ${num(m.output)}% output`, status: 'Estimate' });
  const lo = Math.min(0, ...bars.map(r => Math.min(r.start, r.end)));
  const hi = Math.max(10, Math.ceil(Math.max(...bars.map(r => Math.max(r.start, r.end))) / 10) * 10);
  const chart = bars.map(r => {
    const left = 100 * (Math.min(r.start, r.end) - lo) / (hi - lo), width = 100 * Math.abs(r.end - r.start) / (hi - lo);
    const total = r.kind === 'total', band = moneyBand(p.marginKg);
    const amount = total || r.kind === 'price' ? rs(r.valueKg, 2) : signed(r.displayKg, 2);
    const open = detailId === r.id ? ' aria-expanded="true"' : '';
    return `<button type="button" class="m88-flow-row m88-flow-${r.kind}${r.id === 'capital' ? ' m88-flow-capital' : ''}${detailId === r.id ? ' m88-flow-open' : ''}" data-feature="money-row-${r.id}" data-m88-money-row="${esc(r.id || '')}"${open}${total ? ` style="${theme(band)}"` : ''}>
      <div class="m88-flow-label">${esc(r.label)} ${r.status ? statusChipHTML(r.status) : ''}<small>${esc(r.note || '')}</small></div>
      <div class="m88-flow-track" aria-hidden="true"><i style="left:${left}%;width:${width}%"></i></div>
      <div class="m88-flow-amount m88-num">${esc(amount)}${total ? `<small>${band.word}</small>` : ''}</div></button>`;
  }).join('');
  const detail = detailId ? bars.find(r => r.id === detailId) : null;
  const detailHtml = detail ? `<aside class="m88-card m88-ledger-detail" data-feature="money-waterfall-detail">
    <div class="m88-heading"><h2>${esc(detail.label)}</h2>${statusChipHTML(detail.status || 'Estimate')}</div>
    <p>${esc(detail.note || '')}</p>
    <dl class="m88-ledger-dl">
      <div><dt>Amount</dt><dd class="m88-num">${esc(rs(detail.valueKg, 2))}/kg</dd></div>
      <div><dt>Formula</dt><dd>${esc(detail.note || 'From selected-route economics')}</dd></div>
      <div><dt>Source</dt><dd>Route economics model · Estimate</dd></div>
    </dl>
    <button type="button" class="m88-btn" data-m88-money-row-close>Close</button>
  </aside>` : hint('Tap a waterfall line for formula and source.');
  return section('money-price-to-profit', head + `<div class="m88-flow" data-feature="money-waterfall">${chart}</div>${detailHtml}`);
}

function loanCoverHTML(vm, loanState = {}) {
  if (vm.decision?.moneyFinal === false) {
    return section('money-loan-cover', heading('Loan cover', chip('Waiting for money inputs', scoreBand(null)))
      + hint('The loan tester stays closed until every money input is final.'));
  }
  const m = vm.money, V = m.investment || {};
  const base = loanState.baseCover ?? m.baseLoanCover ?? V.baseDebtCover;
  const bad = loanState.badYearCover ?? m.badYearLoanCover ?? m.loanCover;
  const minBase = m.minDscrRequired ?? V.minDscrRequired ?? 1.3;
  const minBad = m.minDscrBadYear ?? V.minDscrBadYear ?? 1.0;
  const bankable = loanState.bankable ?? V.bankable;
  const bar = (label, value, min) => {
    const pctFill = fin(value) ? Math.min(100, Math.max(0, (value / Math.max(min * 1.5, 2)) * 100)) : 0;
    const minPct = Math.min(100, (min / Math.max(min * 1.5, 2)) * 100);
    const ok = fin(value) && value >= min;
    return `<div class="m88-loan-bar" data-feature="money-loan-${label}">
      <div class="m88-loan-bar-head"><span>${esc(label)}</span><strong class="m88-num">${unit(value, '×', 2)}</strong>
        <span class="m88-hint">min ${unit(min, '×', 2)} ${ok ? '· met' : '· short'}</span></div>
      <div class="m88-loan-track"><i style="width:${pctFill}%"></i><b style="left:${minPct}%"></b></div>
    </div>`;
  };
  const fixes = (m.bankabilityFixes || []).map(f => {
    const note = f.id === 'debt_service_reserve' ? 'liquidity support, not cover' : (f.closes || '');
    return `<li><b>${esc(f.label)}</b>: ${esc(fin(f.value) ? String(f.value) : '—')}${f.unit ? ` ${esc(f.unit)}` : ''}${note ? ` <small>(${esc(note)})</small>` : ''}</li>`;
  }).join('');
  return section('money-loan-cover', heading('Loan cover', chip(V.ok || loanState.ok ? (bankable ? 'Bankable' : 'Not bankable') : 'Not tested', scoreBand((V.ok || loanState.ok) ? (bankable ? 100 : 50) : null)))
    + bar('Base', base, minBase) + bar('Bad year', bad, minBad)
    + (fixes ? `<div class="m88-fixes" data-feature="money-bankability-fixes"><h3>Bankability fixes</h3><ul>${fixes}</ul></div>` : hint('No bankability fixes listed.'))
    + loanStructureHTML(vm, loanState));
}

function loanStructureHTML(vm, loanState = {}) {
  const s = loanState.structure || loanState.defaults || {};
  const result = loanState.result || null;
  const passers = loanState.passers;
  const noneMsg = loanState.noneMessage;
  const field = (key, label, attrs) => `<label class="m88-loan-field">${esc(label)}<input type="number" data-m88-loan="${esc(key)}" value="${esc(s[key] ?? '')}" ${attrs}></label>`;
  const chips = result ? `<div class="m88-facts" data-feature="money-loan-structure-result">
      <div class="m88-fact"><b>${unit(result.baseCover, '×', 2)}</b><span>Base cover</span></div>
      <div class="m88-fact"><b>${unit(result.badYearCover, '×', 2)}</b><span>Bad-year cover</span></div>
      <div class="m88-fact"><b>${cr(result.equityAtCloseCr)}</b><span>Equity at close</span></div>
      <div class="m88-fact"><b>${cr(result.peakEquityCr)}</b><span>Peak equity</span></div>
      <div class="m88-fact"><b>${fin(result.equityIrr) ? pct(result.equityIrr) : '—'}</b><span>Equity IRR</span></div>
      <div class="m88-fact"><b>${result.bankable ? 'Yes' : 'No'}</b><span>Bankable</span></div>
    </div>` : hint('Change a lever to re-run covers. DSRA is liquidity only — never inside cover. Sculpted principal is fixed from the base case.');
  const tenorYears = Number(s.loanYears) || (result?.schedule || []).length || 15;
  const sched = (result?.schedule || []).filter(y => y.year <= Math.max(15, tenorYears));
  const scheduleHtml = sched.length
    ? `<div class="m88-loan-schedule" data-feature="money-loan-schedule">${hint('Fixed annual principal (sculpt from base CFADS, or equal). Balance must be ₹0 in the tenor’s final year only.')}
      ${table(['Year', 'CFADS', 'Interest', 'Principal', 'Balance', 'Cover'],
      sched.map(y => tr(String(y.year), [cr(y.cfadsCr), cr(y.interestCr), cr(y.principalCr), cr(y.debtEndCr), unit(y.cover, '×', 2)])).join(''),
      '', '', sched.map(y => ({ title: `Year ${y.year}`, cells: [cr(y.principalCr), cr(y.debtEndCr), unit(y.cover, '×', 2)] })))}</div>`
    : '';
  const passerHtml = Array.isArray(passers)
    ? (passers.length
      ? `<div class="m88-passers" data-feature="money-loan-passers"><h3>Structures that pass (least equity)</h3><ol>${passers.map((p, i) => {
        const st = p.structure || {};
        return `<li data-feature="money-loan-passer-${i}">
          <b>${esc(p.label)}</b>
          <ul class="m88-passer-meta">
            <li>Tenor ${num(st.loanYears)} y · debt ${num(st.debtSharePct)}% · mora ${num(st.moratoriumMonths)} m</li>
            <li>Base cover ${unit(p.baseCover, '×', 2)} · bad-year ${unit(p.badYearCover, '×', 2)}</li>
            <li>Equity at close ${cr(p.equityAtCloseCr)} · extra equity vs today ${cr(p.extraEquityCr)}</li>
          </ul>
          <button type="button" class="m88-btn" data-m88-loan-apply="${i}">Use this</button></li>`;
      }).join('')}</ol></div>`
      : hint(noneMsg || 'None in range.'))
    : '';
  return `<div class="m88-loan-structure" data-feature="money-loan-structure">
    <div class="m88-heading"><h3>Loan structure tester</h3>${hint('Defaults = current model · bad-year stress unchanged (−5% price, Napier +15%, output 80%) · sculpt fixed at close')}</div>
    <div class="m88-input-grid m88-loan-grid">
      ${field('debtSharePct', 'Debt share %', 'min="0" max="100" step="1"')}
      ${field('interestPct', 'Interest %', 'min="0" max="30" step="0.1"')}
      ${field('loanYears', 'Tenor years', 'min="1" max="30" step="1"')}
      ${field('moratoriumMonths', 'Moratorium months from COD', 'min="0" max="36" step="1"')}
      ${field('dsraMonths', 'DSRA months', 'min="0" max="24" step="0.5"')}
      ${field('targetCover', 'Sculpted target cover', 'min="1" max="2" step="0.05"')}
      <label class="m88-loan-field">Repayment
        <select data-m88-loan="repayment">
          <option value="equal"${s.repayment !== 'sculpted' ? ' selected' : ''}>Equal principal</option>
          <option value="sculpted"${s.repayment === 'sculpted' ? ' selected' : ''}>Sculpted to target cover</option>
        </select>
      </label>
    </div>
    <div class="m88-actions">
      ${button('Re-run structure', 'data-m88-loan-rerun', true)}
      ${button('Find a structure that passes', 'data-m88-loan-find')}
      ${button('Reset to model defaults', 'data-m88-loan-reset')}
    </div>
    ${chips}${scheduleHtml}${passerHtml}
  </div>`;
}

function buildFundHTML(vm) {
  const f = vm.money.buildFund || {};
  const rows = [
    ['EPC', cr(f.epcCr), 'Plant EPC'],
    ['Connections + other works', cr(f.worksCr), 'Route capex incl. cascade fleet'],
    ['Total build', cr(f.totalBuild), 'EPC + works'],
    ['Loan incl. build interest', cr(f.loanCr), fin(f.idcCr) ? `includes IDC ${cr(f.idcCr)}` : 'Debt facility'],
    [`Grant${fin(f.grantDelay) ? ` (paid month ${num(f.grantDelay)} from COD)` : ''}`, fin(f.grantCr) ? cr(-f.grantCr) : '—', 'Central GOBARdhan'],
    ['Equity at close', cr(f.fundingEquityCr ?? f.equityAtCloseCr), 'Build − loan − grant (at financial close)'],
    ['Peak equity (until grant)', cr(f.peakEquityCr), 'Promoter cash peak before grant lands'],
  ];
  const items = rows.map(([l, v, note]) => ({ title: l, cells: [v, esc(note)] }));
  return section('money-build-fund', heading('Build & fund', hint(f.sumsToTotal ? 'EPC + works = total build' : 'Check build lines'))
    + table(['Item', 'Amount', 'Note'], items.map(it => tr(it.title, it.cells)).join(''), '', '', items));
}

function tornadoHTML(vm) {
  const t = vm.money.tornado || { rows: [], base: null };
  if (!t.rows?.length) return section('money-tornado', heading('What moves the margin') + hint('Sensitivity not available yet.'));
  const maxSwing = Math.max(...t.rows.map(r => Math.max(Math.abs(r.deltaLow), Math.abs(r.deltaHigh), r.swing / 2)), 1);
  const bars = t.rows.map(r => {
    const leftW = 50 * Math.abs(Math.min(0, r.deltaLow)) / maxSwing;
    const rightW = 50 * Math.max(0, r.deltaHigh) / maxSwing;
    const leftNeg = r.deltaLow < 0;
    const rightPos = r.deltaHigh > 0;
    // For one-sided (e.g. incentive off): deltaLow negative, deltaHigh 0
    return `<div class="m88-tornado-row" data-feature="money-tornado-${esc(r.id)}">
      <div class="m88-tornado-label">${esc(r.label)}<small>${esc(r.note || '')}</small></div>
      <div class="m88-tornado-track">
        <span class="m88-tornado-neg" style="width:${leftNeg ? leftW : 0}%"></span>
        <span class="m88-tornado-zero"></span>
        <span class="m88-tornado-pos" style="width:${rightPos ? rightW : (r.deltaHigh < 0 ? 50 * Math.abs(r.deltaHigh) / maxSwing : 0)}%"></span>
      </div>
      <div class="m88-tornado-vals m88-num"><span>${signed(r.deltaLow, 1)}</span><span>${signed(r.deltaHigh, 1)}</span></div>
    </div>`;
  }).join('');
  return section('money-tornado', heading('What moves the margin', hint(`Base ${rs(t.base)}/kg · sorted by largest swing`))
    + `<div class="m88-tornado" data-feature="money-tornado">${bars}</div>`
    + hint(t.note || ''));
}

function moneyScenariosHTML(vm) {
  const rows = vm.money.moneyScenarios || [];
  if (!rows.length) return section('money-scenarios', heading('Scenarios') + hint('No scenarios available.'));
  const items = rows.map(r => ({
    title: r.policyRisk ? `${r.label}` : r.label,
    cells: [
      rs(r.marginKg),
      cr(r.surplusCr),
      r.policyRisk ? statusChipHTML('Estimate') + ' <small>policy risk</small>' : statusChipHTML('Estimate'),
    ],
    style: theme(moneyBand(r.marginKg)),
  }));
  return section('money-scenarios', heading('Scenarios', hint('₹/kg and ₹ cr/yr on the selected route · GAIL scheme price is a policy-risk row, not a base-case warning'))
    + table(['Scenario', '₹/kg', '₹ cr/yr', 'Status'], items.map(it => tr(it.title, it.cells)).join(''), '', '', items));
}

// The parent supplies engine results. Changing a control never runs a second profit formula here.
// state: {price,grass,power,out,inc, result:{marginKg,yearlyProfitCr,priceKg,grassPrice}}
export function whatIfHTML(vm, state) {
  const m = vm.money, values = { price: 0, grass: 0, power: 0, out: m.output, inc: m.incentiveOn, ...state };
  const changed = values.price !== 0 || values.grass !== 0 || values.power !== 0 || values.out !== m.output || values.inc !== m.incentiveOn;
  const result = state.result || (Object.hasOwn(state, 'marginKg') ? state : !changed ? m : {});
  const band = moneyBand(result.marginKg);
  const slider = (k, label, min, max, step, extra = '') => `<label class="m88-slider"><span class="m88-slider-value"><b>${label}</b><span>${k === 'out' ? num(values[k]) : signed(values[k])}%${esc(extra)}</span></span><input type="range" min="${min}" max="${max}" step="${step}" value="${esc(values[k])}" data-m88-whatif="${k}" aria-valuetext="${k === 'out' ? num(values[k]) : signed(values[k])} percent"></label>`;
  const verbs = { strong: 'Comfortable profit even before upside.', good: 'Profitable, but less room for surprises.', watch: 'One more bad turn and the plant loses money.', problem: 'Sales would not cover all costs.', unknown: 'Waiting for the new figures.' };
  return section('money-what-if', heading('What if things change?', `<div class="m88-actions">${button('Bad year', 'data-m88-preset="bad-year"')}${button('Gas price −10%', 'data-m88-preset="price-drop"')}${button('Back to base case', 'data-m88-preset="base"', true)}</div>`)
    + `<div class="m88-whatif-grid"><div class="m88-sliders">
    ${slider('price', 'Gas price', -20, 10, 1, fin(result.priceKg) ? ` · ${rs(result.priceKg)}/kg` : '')}
    ${slider('grass', 'Napier grass cost', -20, 40, 5, fin(result.grassPrice) ? ` · ${rs(result.grassPrice, 0)}/t` : '')}
    ${slider('power', 'Electricity cost', -10, 30, 5)}${slider('out', 'Plant output (share of capacity)', Math.min(60, m.output), 100, 1)}
    <label class="m88-check"><input type="checkbox" data-m88-whatif="inc" ${values.inc && m.isAP ? 'checked' : ''} ${m.isAP ? '' : 'disabled'}>Count the AP state incentive (${m.isAP ? 'not yet confirmed' : 'not applicable here'})</label></div>
    <div class="m88-result m88-result-sticky" data-feature="money-what-if-result" aria-live="polite" style="${theme(band)}"><div class="m88-lbl">Profit per kg</div><strong class="m88-num">${rs(result.marginKg)}</strong><b>${cr(result.yearlyProfitCr)} a year</b><p>${band.word === '—' ? '' : band.word + '. '}${verbs[band.id]}</p></div></div>
    ${hint(`Biggest movers, in order: ${m.movers.join(' · ') || 'not yet compared'}.`)}`);
}

function bankHTML(vm) {
  const m = vm.money, V = m.investment || {}, B = V.breakEven || {}, r = m.base;
  const headline = V.ok ? `${V.bankable ? 'Bankable' : 'Not yet bankable'}: worst case cover ${unit(m.loanCover, '×', 2)} after year one, banks want ${unit(V.minDscrRequired, '×', 1)}` : 'Loan cover not available';
  const labels = ['Situation', 'Your return, after tax', 'Whole-project return', 'Loan cover (lowest year)', `Value today at ${num(V.discountRatePct)}%`, 'Cash back in'];
  // Base case cash-back uses the shared F.4 payback (investmentCase base); other rows keep their own run.
  const items = m.scenarios.map(({ id, label, run }) => {
    if (!run.ok) return { title: label, cells: ['Not available', '—', '—', '—', '—'], style: '', bandGrid: true };
    const y = id === 'base' ? (m.paybackYears ?? run.paybackYears) : run.paybackYears;
    const retBand = returnBand(run.equityIrrPostTax, V.discountRatePct, true);
    const cells = [
      rated(fin(run.equityIrrPostTax) ? pct(run.equityIrrPostTax) : 'Loss', retBand),
      esc(fin(run.projectIrr) ? pct(run.projectIrr) : 'Loss'),
      cover(run.minDscr),
      esc(cr(run.equityNpvCr)),
      fin(y) ? unit(y, ' yrs', 1) : 'Not within term',
    ];
    // Phone cards: 2×2 of return after tax, loan cover, value today, cash back (project return kept as 5th).
    const cardCells = [cells[0], cells[2], cells[3], cells[4], cells[1]];
    const cardLabels = [labels[1], labels[3], labels[4], labels[5], labels[2]];
    return { title: label, cells, cardCells, cardLabels, style: theme(retBand), bandGrid: true };
  });
  const body = items.map(it => it.cells.every((c, i) => i > 0 && c === '—') && it.cells[0] === 'Not available'
    ? `<tr><th scope="row">${esc(it.title)}</th><td colspan="5">Not available</td></tr>`
    : tr(it.title, it.cells)).join('');
  const cardItems = items.map(it => ({
    title: it.title,
    style: it.style,
    bandGrid: true,
    cells: it.cardCells || it.cells,
  }));
  // Card labels for the 2×2 (+ project return): override via custom card render
  const cardLabels = ['Situation', 'Your return, after tax', 'Loan cover (lowest year)', `Value today at ${num(V.discountRatePct)}%`, 'Cash back in', 'Whole-project return'];
  const date = m.fixedUntil ? new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m.fixedUntil)) : null;
  return section('money-bank', heading('Will a bank lend? Return in each situation', chip(headline, scoreBand(V.ok ? (V.bankable ? 100 : 50) : null)))
    + table(labels, body, 'm88-wide', '', null)
    + `<div class="m88-table-cards m88-bank-cards" data-feature="table-cards">${cardItems.map(r => {
      const pairs = r.cells.map((c, i) => `<div class="m88-kv"><span class="m88-lbl">${esc(cardLabels[i + 1] || '')}</span><div class="m88-kv-val">${c}</div></div>`).join('');
      return `<article class="m88-data-card"${r.style ? ` style="${r.style}"` : ''}><h3>${esc(r.title)}</h3><div class="m88-kv-list m88-kv-grid">${pairs}</div></article>`;
    }).join('')}</div>`
    + hint(['Loan cover = cash left each year ÷ loan repayment.',
      fin(r.year3CfadsCr) && `In year 3 the plant earns ${cr(r.year3CfadsCr)} against ${cr(r.year3DebtServiceCr)} of repayments.`,
      fin(B.feedPriceInrT) && `Break-even grass price: ${rs(B.feedPriceInrT, 0)}/t (today ${rs(B.avgFeedPriceInrT, 0)}).`,
      fin(B.utilisationPct) && `Break-even output: ${num(B.utilisationPct)}% of capacity.`,
      date && `Costs rise ${num(m.escalation?.napier)}–${num(m.escalation?.labour)}% a year; the government gas price is fixed until ${date}, then +${num(m.afterFixedPct)}% a year.`,
    ].filter(Boolean).join(' ')));
}

export function bestSizeHTML(vm) {
  const best = vm.money.bestSize;
  // Loading and ready states share #m88-money-best-size so workbench refresh can replace the card.
  if (!vm.money.sizes) return section('money-best-size', hint('Comparing plant sizes for this route…'));
  if (!best?.tpd) return section('money-best-size', heading('Best size for this site')
    + `<p>${esc(best?.bindingLimit || 'No compared size clears the grass, power, water and bad-year checks together.')}</p>`);
  const yours = best.tpd === vm.shell.tpd;
  return section('money-best-size', heading('Best size for this site')
    + `<p class="m88-best-size"><span class="m88-num">${num(best.tpd)} t/day</span> · ${esc(best.bindingLimit)}</p>`
    + `<p class="m88-hint">Largest size with supply cover ≥ 2×, contract kVA that fits the mapped voltage, plant water ≤ 10% of spare groundwater, and bad-year profit ≥ ₹5/kg.</p>`
    + `<div class="m88-actions">${yours ? hint('This is already your plant size.') : button(`Use this size (${num(best.tpd)} t/day)`, `data-apply-scenario="${esc(best.scenarioId)}" data-m88-best-size`, true)}</div>`);
}

// May also be called after the asynchronous capacity workbench finishes.
export function sizesHTML(vm) {
  const m = vm.money, size = vm.shell.tpd, rows = m.sizes;
  if (!rows) return hint('Comparing plant sizes for this route…');
  const labels = ['Size', 'Profit /kg', 'Bad year /kg', 'To build', 'Supply cover'];
  const items = rows.map(r => {
    const title = `${num(r.tpd)} t/day${r.tpd === size ? ' (yours)' : ''}`;
    const cells = [
      rated(rs(r.marginKg), moneyBand(r.marginKg)), esc(rs(r.badYearMarginKg ?? r.downsideMargin)), esc(cr(r.upfrontCr)), unit(r.feedCoverage, '×', 1),
    ];
    return { title, cells, style: theme(moneyBand(r.marginKg)), bandGrid: true };
  });
  return table(labels, items.map(it => tr(it.title, it.cells)).join(''), '', '', items)
    + `<div class="m88-actions">${rows.filter(r => r.tpd !== size).map(r => button(`Use ${num(r.tpd)} t/day`, `data-apply-scenario="${esc(r.id)}"`)).join('')}${button('Download comparison (CSV)', 'data-export-scenarios')}</div>`;
}

const ASSUMPTIONS = [
  ['plantCapexCr', 'Plant EPC cost, ₹ cr', 0, 0.1], ['utilisationPct', 'Output, % of capacity', 1, 1, 100],
  ['interestPct', 'Interest rate, %', 0, 0.1, 50], ['debtSharePct', 'Loan share of cost, %', 0, 1, 100],
  ['loanYears', 'Loan years', 1, 1, 30], ['labourLakhYr', 'Staff, ₹ lakh a year', 0, 1],
  ['tariff', 'Power tariff, ₹ per unit', 0, 0.01], ['grantsCr', 'Approved grant, ₹ cr (if you have the letter)', 0, 0.1],
];
export function moneyHTML(vm, A, whatIfState = {}, detailBags = {}) {
  const I = vm.workings.inputs || {};
  const m = vm.money;
  const loanState = whatIfState?.loanState || detailBags.loanState || {};
  return screen('Money', `${moneyHeadlineHTML(vm)}
    ${cascadeStationListHTML(vm)}
    <div class="m88-actions" data-feature="money-bank-pack">${vm.decision?.moneyFinal === false
      ? `<button type="button" class="m88-btn m88-primary" disabled>Bank pack (PDF)</button><button type="button" class="m88-btn" disabled>Bank pack (Excel)</button>`
      : `${button('Bank pack (PDF)', 'data-m88-action="export-bank-pack-pdf"', true)}${button('Bank pack (Excel)', 'data-m88-action="export-bank-pack-xlsx"')}`}</div>
    ${priceToProfitHTML(vm, { detailId: whatIfState?.waterfallDetailId })}
    ${loanCoverHTML(vm, loanState)}
    ${buildFundHTML(vm)}
    ${tornadoHTML(vm)}
    ${moneyScenariosHTML(vm)}
    ${whatIfHTML(vm, whatIfState || {})}
    ${bankHTML(vm)}
    ${bestSizeHTML(vm)}
    <div class="m88-pair">${section('money-plant-size', heading('Which plant size?') + `<div data-m88-sizes>${sizesHTML(vm)}</div>` + (detailBags.workbench || ''))}
    <details class="m88-card m88-disclosure" data-feature="money-assumptions"><summary>Change an assumption (EPC quote, interest, loan years, staff, power tariff…)</summary>
    <div class="m88-input-grid">${ASSUMPTIONS.map(([key, label, min, step, max]) => `<label>${label}<input type="number" min="${min}" ${max ? `max="${max}"` : ''} step="${step}" data-k="${key}" value="${esc(key === 'grantsCr' && !I.manualOverrides?.grantsCr && !I[key] ? '' : I[key])}"${key === 'grantsCr' ? ` placeholder="${esc(cr(m.grantCr))}"` : ''}></label>`).join('')}</div>
    <a class="m88-text-link" ${tabLink('workings')}>All inputs, ranges and sources live in Show workings.</a></details></div>`);
}

const DETAILS = {
  gas: 'buyers, routes, competition', grass: 'buy vs lease, seasons, other feeds, industries',
  water: 'wells, rain, flood, soil', power: 'load, substations, connection cost',
  plot: 'land cover, groundwater, surface water, soil, ownership',
};
/** Mini TOC from subsection anchors inside an "Everything we checked" bag. */
function detailToc(bag) {
  if (!bag) return '';
  const items = [];
  const re = /id="(m88-detail-[^"]+)"[^>]*>\s*<summary[^>]*>\s*(?:<span class="sec-t">)?([^<]+)/gi;
  let m;
  while ((m = re.exec(bag))) items.push({ id: m[1], label: m[2].trim() });
  if (!items.length) return '';
  return `<nav class="m88-toc" aria-label="Sections we checked">${items.map(i =>
    `<a href="#${esc(i.id)}">${esc(i.label)}</a>`).join('')}</nav>`;
}

function siteCard(card, bag) {
  const { id, band: b, facts, score100: v } = card;
  const title = `${card.label} · ${b.label}${id === 'plot' && v ? ` · ${many(v, 'thing')} to check on the ground` : ''}`;
  const factorBars = card.factorBars?.length ? `<div class="m88-factors" data-feature="site-grass-factors">${card.factorBars.map(f => {
    const b = scoreBand(f.score100);
    return `<div style="${theme(b)}"><i></i><span>${esc(f.label)}</span>${rated(num(f.score100), b)}</div>`;
  }).join('')}</div>` : '';
  const coverNote = id === 'grass' && card.coverDefinition
    ? `<p class="m88-hint m88-cover-def" data-feature="site-grass-cover-def">${esc(card.coverDefinition)}${fin(card.landHeadroom) ? ` · Land headroom (procurable ÷ need) ${num(card.landHeadroom, 1)}×` : ''}</p>`
    : '';
  return `<section id="m88-site-${id}" class="m88-card m88-section m88-site-card" data-feature="site-${id}">
    <div class="m88-site-head"><span class="m88-num m88-score-chip" style="${theme(b)}">${num(v)}</span><div><h2>${esc(title)}</h2><p>${esc(card.note)}</p></div></div>
    <div class="m88-facts${id === 'plot' ? ' m88-plot-facts' : ''}${id === 'grass' ? ' m88-grass-facts' : ''}">${facts.map(f => {
      const tone = f.band || (f.warn ? scoreBand(50) : null);
      return `<div class="m88-fact${f.warn ? ' m88-warn' : ''}"${tone ? ` style="${theme(tone)}"` : ''}><b>${esc(f.value)}</b><span>${tone ? `<strong>${tone.label}</strong> · ` : ''}${esc(f.label)}</span></div>`;
    }).join('')}</div>${coverNote}${factorBars}
    <details class="m88-more m88-subsheet" data-feature="site-${id}-detail"><summary>${id === 'plot' ? 'Land checklist' : 'Everything we checked'} (${DETAILS[id]})</summary>
    <div class="m88-subsheet-bar"><button type="button" class="m88-btn m88-subsheet-back" data-m88-subsheet-back aria-label="Back">← Back</button><span>${id === 'plot' ? 'Land checklist' : 'Everything we checked'}</span></div>
    <div class="m88-detail-body">${detailToc(bag)}${bag || hint('No detailed checks available yet.')}</div></details></section>`;
}
function deliveryHeadlinesHTML(vm) {
  const h = vm.site.headlines || {};
  const c = vm.site.cascade || {};
  const gailNote = c.gailPayNote || (c.gailPayRenews ? `renews ${c.gailPayRenews}` : '');
  const tile = (label, val, note, status = 'Estimate') =>
    `<div class="m88-card m88-tile"><div class="m88-lbl">${esc(label)} ${statusChipHTML(status)}</div>
      <div class="m88-num m88-tile-value">${val}</div><div class="m88-hint">${esc(note)}</div></div>`;
  return `<div class="m88-tiles m88-tiles-6" data-feature="delivery-headlines">
    ${tile('Selected route', esc((h.routeLabel || '—').slice(0, 42)), 'Delivery path for score and money', 'Estimate')}
    ${tile('Delivery net', rs(h.deliveryNetKg), `GAIL pay ${rs(h.deliveryCreditKg)}/kg${gailNote ? ` · ${gailNote}` : ''}`, c.gailPayStatus || 'Estimate')}
    ${tile('Offtake certainty', fin(h.certainty) ? num(h.certainty, 2) : '—', 'pipe × 1.0 + cascade × 0.8', 'Estimate')}
    ${tile('Tap-off', unit(h.tapoffKm, ' km', 1), 'to nearest listed IP/SV', 'Mapped')}
    ${tile('33 kV', unit(h.kv33Km, ' km', 1), 'road to ≥33 kV bay', 'Mapped')}
    ${tile('Water make-up', fin(h.waterMakeupM3Day) ? `${num(h.waterMakeupM3Day, 0)} m³/day` : '—', 'fresh plant demand', 'Estimate')}
  </div>`;
}

function routesTableHTML(vm) {
  const routes = vm.site.routes || [];
  const selected = vm.site.selectedRouteId || vm.shell.selectedRouteId;
  const items = routes.map(r => {
    const best = !!r.chosen;
    const showing = r.id === selected || (selected === 'best' && best);
    const title = `${r.label}${best ? ' · Best' : ''}${showing ? ' · Showing' : ''}`;
    const cells = [
      `${num(r.kgDayPipeline || 0)} / ${num(r.kgDayCascade || 0)}`,
      num(r.siteScore, 1),
      `${num(r.costPts, 1)} · ${num(r.gasPts, 1)}`,
      rs(r.margin),
      rs(r.badYearMargin),
      cr(r.surplus),
      cr(r.totalBuild),
      fin(r.certainty) ? num(r.certainty, 2) : '—',
      button('Show', `data-m88-route-show="${esc(r.id)}" data-k-route="${esc(r.id)}"${showing ? ' disabled' : ''}`, showing),
    ];
    return { title, cells, style: best ? theme(scoreBand(r.siteScore)) : '', id: r.id };
  });
  const body = items.map(it => `<tr data-route-id="${esc(it.id)}"${it.style ? ` style="${it.style}"` : ''}><th scope="row">${esc(it.title)}</th>${it.cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  const flips = (vm.site.flipsIf || []).map(f =>
    `<p class="m88-hint">Flips if ${esc(f.if)} → ${esc(f.wins)} (${rs(f.marginKg)}/kg)</p>`).join('');
  return section('delivery-routes', heading('Routes', hint('From model routes[] · Show switches the whole app'))
    + table(['Route', 'kg/day pipe / cascade', 'Site score', 'Cost · gas pts', 'Margin', 'Bad year', 'Surplus', 'Total build', 'Certainty', ''], body, 'm88-wide m88-routes-table', '', items.map(it => ({ title: it.title, cells: it.cells.slice(0, 4) })))
    + `<div data-feature="delivery-flips">${flips || hint('No flips-if conditions on this pin.')}</div>`);
}

function routeCompareHTML(vm, opts = {}) {
  const routes = vm.site.routes || [];
  if (routes.length < 2) return section('delivery-compare', heading('Side-by-side compare') + hint('Need at least two routes.'));
  const leftId = opts.compareLeft || routes.find(r => r.chosen)?.id || routes[0].id;
  const rightId = opts.compareRight || routes.find(r => r.id !== leftId)?.id || routes[1]?.id;
  const L = routes.find(r => r.id === leftId) || routes[0];
  const R = routes.find(r => r.id === rightId) || routes[1];
  const pick = (side, id) => `<label class="m88-compare-pick">${esc(side)}
    <select data-m88-compare="${esc(side)}" aria-label="${esc(side)} route">${routes.map(r =>
      `<option value="${esc(r.id)}"${r.id === id ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>`;
  const line = (label, a, b) => `<tr><th scope="row">${esc(label)}</th><td>${a}</td><td>${b}</td></tr>`;
  const costFormula = r => fin(r.costPts) ? `cost pts ${num(r.costPts, 1)} (running-cost part × 30)` : '—';
  const body = [
    line('Gas by mode (pipe / cascade kg/day)', `${num(L.kgDayPipeline || 0)} / ${num(L.kgDayCascade || 0)}`, `${num(R.kgDayPipeline || 0)} / ${num(R.kgDayCascade || 0)}`),
    line('Delivery cost ₹/kg', rs(L.deliveryGrossKg ?? null), rs(R.deliveryGrossKg ?? null)),
    line('GAIL pay ₹/kg', rs(L.gailPayKg ?? null), rs(R.gailPayKg ?? null)),
    line('Net delivery ₹/kg', rs(L.deliveryNetKg ?? null), rs(R.deliveryNetKg ?? null)),
    line('All-in cost / margin ₹/kg', rs(L.margin), rs(R.margin)),
    line('Cost points', costFormula(L), costFormula(R)),
    line('Gas points', num(L.gasPts, 1), num(R.gasPts, 1)),
    line('Site score', num(L.siteScore, 1), num(R.siteScore, 1)),
    line('Margin / surplus', `${rs(L.margin)} · ${cr(L.surplus)}`, `${rs(R.margin)} · ${cr(R.surplus)}`),
    line('Total build (+ connection capex)', cr(L.totalBuild), cr(R.totalBuild)),
    line('Risk (bad-year margin)', rs(L.badYearMargin), rs(R.badYearMargin)),
  ].join('');
  return section('delivery-compare', heading('Side-by-side compare')
    + `<div class="m88-compare-picks" data-feature="delivery-compare-picks">${pick('left', leftId)}${pick('right', rightId)}</div>`
    + table(['Line', esc(L.label), esc(R.label)], body, 'm88-wide'));
}

function cascadeFleetCardHTML(vm) {
  const c = vm.site.cascade || {};
  const facts = [
    ['Stations', num(c.stations)],
    ['Trips / day', fin(c.trips) ? num(c.trips, 1) : '—'],
    ['Trucks', num(c.trucks)],
    ['Cascades', num(c.cascades)],
    ['GAIL pay', rs(c.gailPayKg)],
  ];
  return section('delivery-cascade', heading('Cascade fleet', statusChipHTML(c.gailPayStatus || 'Estimate'))
    + `<div class="m88-facts">${facts.map(([l, v]) => `<div class="m88-fact"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>`);
}

/** Numbered cascade list — same order/labels as map ov-site-stations (routes[]). */
function cascadeStationListHTML(vm) {
  const list = vm.site?.cascade?.stationList || [];
  if (!list.length) {
    return section('delivery-cascade-stations', heading('Cascade stations', hint('From routes[] · numbers match the map'))
      + hint('Waiting for assessment, or this route has no cascade stations.'));
  }
  const rows = list.map(s => `<li data-station-n="${s.n}" data-sel-key="site-station:${esc(String(s.n))}">
    <b class="m88-station-n">${s.n}</b>
    <span class="m88-station-name">${esc(s.name)}</span>
    <span class="m88-station-meta">${fin(s.km) ? `${num(s.km, 1)} km` : ''}${fin(s.kgDay) ? ` · ${num(s.kgDay, 0)} kg/day` : ''}</span>
  </li>`).join('');
  return section('delivery-cascade-stations', heading('Cascade stations', hint('From routes[] · numbers match the map'))
    + `<ol class="m88-cascade-stations" data-feature="delivery-cascade-stations">${rows}</ol>`);
}

function powerWaterCardHTML(vm) {
  const p = vm.site.powerWater || {};
  const facts = [
    ['Supply', fin(p.supplyKv) ? `${num(p.supplyKv)} kV · ${num(p.kva)} kVA` : '—'],
    ['Substation', p.substation ? `${esc(p.substation)} · ${unit(p.substationKm, ' km', 1)}` : '—'],
    ['Tariff', fin(p.tariff) ? `${rs(p.tariff)}/kWh` : '—'],
    ['Groundwater', esc(p.gwCategory || '—')],
    ['Trend', esc(p.gwTrend || '—')],
    ['Make-up', fin(p.waterMakeupM3Day) ? `${num(p.waterMakeupM3Day, 0)} m³/day` : '—'],
  ];
  return section('delivery-power-water', heading('Power & water', `${statusChipHTML(p.substationStatus || 'Estimate')} ${statusChipHTML(p.gwStatus || 'Estimate')}`)
    + `<div class="m88-facts">${facts.map(([l, v]) => `<div class="m88-fact"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>`
    + hint(`Line cost: ${p.lineCostStatus || 'Estimate'}`));
}

function deliveryMapHTML(vm) {
  const pt = vm.shell.coords;
  return section('delivery-map', heading('Site map', hint('Quiet defaults · pin, tap-off, trunk, substation, canal, homes + 300 m, CNG'))
    + (Array.isArray(pt) && pt.length >= 2
      ? `<div class="m88-actions">${button('Fit site on map', 'data-fit-site data-m88-action="fit-site"')} ${button('Map layers', 'data-m88-action="map-layers" data-feature="site-map-layers')}</div>
         <p class="m88-hint">Map follows the main basemap (pin · tap-off · trunk · 33 kV · canal · 300 m homes ring · CNG). Napier grid stays off by default.</p>`
      : hint('Pin a site to show the map.')));
}

export function siteHTML(vm, A, detailBags = {}, opts = {}) {
  const { radiusKm: km, cards } = vm.site;
  const radii = [10, 15, 20, 25, 30, 40, 50], custom = fin(km) && !radii.includes(km);
  return screen('Delivery & site', `${deliveryHeadlinesHTML(vm)}
    ${routesTableHTML(vm)}
    ${cascadeStationListHTML(vm)}
    ${routeCompareHTML(vm, opts)}
    <div class="m88-pair">${cascadeFleetCardHTML(vm)}${powerWaterCardHTML(vm)}</div>
    ${deliveryMapHTML(vm)}
    <div class="m88-card m88-radius" data-feature="site-radius"><label>Catchment
    <select data-m88-radius aria-label="Catchment radius">${radii.map(r => `<option value="${r}"${r === km ? ' selected' : ''}>${r} km</option>`).join('')}<option value="custom"${custom ? ' selected' : ''}>Custom</option></select></label>
    <label class="m88-custom"${custom ? '' : ' hidden'}>Custom radius (km) <input data-rad-custom type="number" min="5" max="75" step="1" value="${esc(km)}"></label></div>
    <nav class="m88-jumps" aria-label="Jump to a site check">${(cards || []).map(c => `<a href="#m88-site-${c.id}" data-m88-jump="site-${c.id}" style="${theme(c.band)}"><i></i>${esc(c.jump)} ${num(c.score100)}${c.id === 'plot' ? ' to check' : ''} · ${c.band.label}</a>`).join('')}</nav>
    ${(cards || []).map(c => siteCard(c, detailBags[c.id])).join('')}`);
}

const typeChip = type => `<span class="m88-tag m88-tag-${type.toLowerCase()}">${type}</span>`;
export function todoHTML(vm, A) {
  const { todo: t, money: m, shell: s } = vm;
  const proofCell = x => `<label class="m88-btn m88-upload">${esc(x.proof)}<input type="file" data-m88-proof="${esc(x.id)}" aria-label="${esc(`${x.proof}: ${x.what}`)}"></label>${x.proofName ? button(x.proofName, `data-m88-download-proof="${esc(x.id)}" title="Download the local proof file"`) : ''}`;
  const rows = t.items.map(x => `<tr><td><label class="m88-check m88-tick"><input type="checkbox" aria-label="${esc(x.what)} done" data-m88-todo="${esc(x.id)}" data-evidence-key="${esc(x.evidenceKey)}"${x.done ? ' checked' : ''}></label></td>
    <th scope="row">${esc(x.what)}</th><td>${typeChip(x.type)}</td><td>${esc(x.reason)}</td><td class="m88-ask">${esc(x.ask)}</td>
    <td>${proofCell(x)}</td></tr>`).join('');
  const cards = t.items.map(x => `<article class="m88-todo-card"${x.done ? ' data-done' : ''}>
    <div class="m88-todo-card-head"><label class="m88-check m88-tick"><input type="checkbox" aria-label="${esc(x.what)} done" data-m88-todo="${esc(x.id)}" data-evidence-key="${esc(x.evidenceKey)}"${x.done ? ' checked' : ''}></label>
    <h3>${esc(x.what)}</h3>${typeChip(x.type)}</div>
    <p class="m88-hint">${esc(x.reason)}</p>
    <p class="m88-ask"><b>Ask</b> ${esc(x.ask)}</p>
    <div class="m88-actions">${proofCell(x)}</div></article>`).join('');
  const legend = `<div class="m88-type-key"><span>${typeChip('MONEY')} changes profit</span><span>${typeChip('SITE')} could stop this plot</span><span>${typeChip('PAPER')} approval</span></div>`;
  const V = m.investment;
  const bank = !V?.ok ? 'There is not enough information to check loan repayments yet.'
    : `In the worst case after year one, cash covers loan repayments ${unit(m.loanCover, '×', 2)}. Banks want ${unit(V.minDscrRequired, '×', 1)} and a reserve for year one. ${V.bankable ? 'This plan meets those checks.' : 'Consider a repayment reserve, a longer loan or more equity.'}${V.equityEntered ? '' : ' Promoter equity hasn’t been entered yet.'}`;
  return screen('To-do', `${section('todo-table', heading(`${many(t.openCount, 'thing')} to close before you commit`, legend, true)
    + table(['Done', 'What to do', 'Type', 'Why it matters', 'Ask', 'Proof'], rows, 'm88-wide m88-todos')
    + `<div class="m88-todo-cards" data-feature="todo-cards">${cards}</div>`)}
    <div class="m88-pair">${section('todo-bankable', heading('To make it bankable') + `<p>${esc(bank)}</p><a class="m88-text-link" ${tabLink('money', 'money-bank')}>See the situations table</a>`)}
    ${section('todo-later', heading('Later, before financial close') + `<p>Groundwater permission and a test bore · Soil test on the plot${m.isAP ? ' · Confirm AP state incentive terms' : ''} · Pollution board consent for the plant</p>`)}</div>
    ${section('todo-ai', `<div><h2>AI desk research</h2><p>Looks up recent Napier prices, nearby approvals and local news for this mandal, and adds what it finds with sources. Findings show in Show workings.</p></div>${button(`Run AI field research for ${num(s.tpd)} t/day`, 'data-ai data-m88-action="research"', true)}`, 'm88-research')}`);
}

function sourceLink(key) {
  const src = SOURCES[key], url = src?.url || key, text = src?.title || key || 'Not supplied';
  return typeof url === 'string' && (/^https?:\/\//i.test(url) || (src && url.startsWith('docs/')))
    ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
}
function inputTable(records) {
  const labels = ['Input', 'Value', 'Range', 'Basis', 'Source'];
  const items = records.map(r => ({
    title: r.field,
    cells: [
      `${esc(fin(r.value) ? String(r.value) : r.value ?? '—')} ${esc(r.unit)}`,
      r.low === r.high && r.low != null ? 'Fixed' : `${esc(r.low ?? '—')}–${esc(r.high ?? '—')}`,
      `${r.manual ? 'Entered' : esc(r.confidence || '—')}<br>${esc(r.method)}`,
      sourceLink(r.source) + (r.dataDate ? `<br>${esc(r.dataDate)}` : ''),
    ],
  }));
  return table(labels, items.map(it => tr(it.title, it.cells)).join(''), 'm88-wide', '', items);
}
/** Workings slots: inputs, assumptions, monitoring, confirmations, ai, sources.
 * The owner can also pass pricing and strategy (nested with calculated assumptions).
 * A slot is body HTML only, not a second copy of this screen or its summary.
 */
export function workingsHTML(vm, A, detailBags = {}) {
  const w = vm.workings, p = vm.shell.sourceProgress, b = detailBags, range = vm.decision.planningRange;
  const detail = (id, label, body, open = false) => `<details class="m88-card m88-disclosure" data-feature="workings-${id}"${open ? ' open' : ''}><summary>${esc(label)}</summary><div class="m88-detail-body">${body}</div></details>`;
  const progress = `<div class="m88-hint m88-progress" data-feature="workings-source-progress" aria-live="polite">Screening estimate${w.modelVersion ? ` · model ${esc(w.modelVersion)}` : ''} · ${p ? `${num(p.settled)} of ${num(p.total)} sources checked${p.gaps ? `, ${many(p.gaps, 'source')} with gaps` : ''}${p.skipped ? `, ${p.skipped} skipped` : ''}` : 'source checks pending'}</div>`;
  const factorList = factors => factors.length
    ? `<ul class="m88-factor-list">${factors.map(f => {
      const plain = f.basis || f.label || 'Factor';
      const scale = [fin(f.score100) ? `score ${num(f.score100)}` : null, fin(f.weight) ? `weight ${num(f.weight)}%` : null].filter(Boolean).join(' · ');
      return `<li><span class="m88-factor-plain">${esc(plain)}</span>${scale ? `<span class="m88-scale">${esc(scale)}</span>` : ''}</li>`;
    }).join('')}</ul>`
    : '—';
  const scoreLabels = ['Part', 'Weight', 'Score', 'Adds', 'Factors'];
  const scoreItems = w.scoreBuild.map(r => ({
    title: r.label,
    cells: [unit(r.weightPct, '%'), rated(num(r.score100), scoreBand(r.score100)), num(r.adds, 1), factorList(r.factors)],
    style: theme(scoreBand(r.score100)),
  }));
  const build = scoreItems.map(it => tr(it.title, it.cells)).join('');
  const foot = `<tfoot>${tr('Total', [unit(w.scoreBuild.reduce((acc, p) => acc + (p.weightPct || 0), 0), '%'), '', rated(num(w.scoreTotal), scoreBand(w.scoreTotal)), range ? `Planning range ${num(range[0])}–${num(range[1])} as quotes replace estimates` : 'Planning range pending'])}</tfoot>`;
  const monitor = `${w.wells.map(x => `<p>${esc(x.name || 'Monitoring well')} · ${unit(x.d, ' km', 1)} · ${unit(x.depth, ' m below ground', 1)} · ${esc(x.date || 'date unavailable')}</p>`).join('')}
    ${w.history.map(h => `<p>${esc(h.at)} · ${num(h.score)}/100 · ${esc(h.reason)}</p>`).join('')}`;
  const sourceItems = (p?.tasks || []).map(t => ({ title: t.label, cells: [esc(t.state), esc(t.message)] }));
  return screen('Show workings', `${progress}
    ${section('workings-score-build', heading(`How the score of ${num(w.scoreTotal)} is built`, '', true) + table(scoreLabels, build, 'm88-build', foot, scoreItems))}
    ${detail('inputs', `Every input, range, calculation and source (${w.records.length})`, (b.inputs || inputTable(w.records)) + `<div class="m88-actions">${button('Restore automatic values', 'data-auto-reset')}${button('Download all inputs (CSV)', 'data-m88-action="export-inputs"')}</div>`, true)}
    ${detail('assumptions', 'Calculated assumptions and utility estimates', [b.assumptions, b.pricing, b.strategy].filter(Boolean).join('') || hint('No additional calculations available.'))}
    ${detail('monitoring', `Monitoring evidence (${w.wells.length}) and score history (${w.history.length})`, b.monitoring || monitor.trim() || hint('No monitoring readings or score history yet.'))}
    ${detail('confirmations', 'Confirmations and quotes', b.confirmations || hint('No confirmation documents available.'))}
    ${detail('ai', 'AI research findings', b.ai || hint('No field research findings yet.'))}
    ${detail('sources', 'Data sources and freshness', b.sources || (sourceItems.length ? table(['Source', 'Status', 'Notes'], sourceItems.map(it => tr(it.title, it.cells)).join(''), '', '', sourceItems) : hint('No source status available yet.')))}`);
}
