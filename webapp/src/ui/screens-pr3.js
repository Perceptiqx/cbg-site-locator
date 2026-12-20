/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * UI 9.2 PR3 screens: Napier supply, Insights, Checks & evidence, Compare.
 * Numbers come from the model for the selected route.
 */
import { esc } from '../app.js';
import { cropInsightsHTML } from '../crop-insights-ui.js';
import { villagesToCSV } from '../napier-grid.js';
import { buildEvidenceChecks, confidenceLadder } from '../evidence-checks.js';
import { savedAssessment, comparisonStatus } from '../saved-assessments.js';
import { scoreBand } from './score-band.js';
import { selectedRouteLabel } from '../route-label.js';
import { getNapierSiteToggle } from '../napier-visibility.js';

const fin = Number.isFinite;
const statusChipHTML = (status) => {
  const s = status || 'Estimate';
  const cls = s === 'Confirmed' || s === 'Confirmed (policy)'
    ? 'm88-status-confirmed'
    : s === 'Mapped' ? 'm88-status-mapped' : 'm88-status-estimate';
  return `<span class="m88-status ${cls}">${esc(s)}</span>`;
};
const num = (x, d = 0) => (fin(x) ? x.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const unit = (x, suffix, d = 0) => (fin(x) ? `${num(x, d)}${suffix}` : '—');
const rs = (x, d = 1) => (fin(x) ? `${x < 0 ? '−' : ''}₹${num(Math.abs(x), d)}` : '—');
const cr = x => (fin(x) ? `${rs(x)} cr` : '—');
const pct = (x, d = 1) => (fin(x) ? `${num(x * 100, d)}%` : '—');
const theme = b => `--m88-color:${b.color};--m88-fg:${b.text};--m88-bg:${b.bg}`;
const chip = (label, band) => `<span class="m88-chip" style="${theme(band)}">${esc(label)}</span>`;
const hint = text => `<div class="m88-hint">${esc(text)}</div>`;
const section = (feature, inner, classes = '') => `<section id="m88-${feature}" class="m88-card m88-section ${classes}" data-feature="${feature}">${inner}</section>`;
const screen = (label, html) => `<section class="m88-screen" aria-label="${label}">${html}</section>`;
const heading = (title, aside = '', main = false) => `<div class="m88-heading"><h${main ? '1' : '2'}>${esc(title)}</h${main ? '1' : '2'}>${aside}</div>`;
const button = (text, attrs, primary = false) => `<button type="button" class="m88-btn${primary ? ' m88-primary' : ''}" ${attrs}>${esc(text)}</button>`;
const tr = (label, cells) => `<tr><th scope="row">${esc(label)}</th>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
const table = (labels, rows, cls = '', foot = '', rowItems = null) => {
  const scroll = `<div class="m88-scroll"><table class="m88-table ${cls}"><thead><tr>${labels.map(l => `<th scope="col">${esc(l)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>${foot}</table><span class="m88-scroll-cue" hidden>Scroll →</span></div>`;
  if (!rowItems?.length) return scroll;
  const cards = rowItems.map(r => {
    const pairs = r.cells.map((c, i) => `<div class="m88-kv"><span class="m88-lbl">${esc(labels[i + 1] || '')}</span><div class="m88-kv-val">${c}</div></div>`).join('');
    return `<article class="m88-data-card"${r.style ? ` style="${r.style}"` : ''}><h3>${esc(r.title)}</h3><div class="m88-kv-list">${pairs}</div></article>`;
  }).join('');
  return `${scroll}<div class="m88-table-cards" data-feature="table-cards">${cards}</div>`;
};

function tile(label, val, note, status = 'Estimate') {
  return `<div class="m88-card m88-tile"><div class="m88-lbl">${esc(label)} ${statusChipHTML(status)}</div>
    <div class="m88-num m88-tile-value">${val}</div><div class="m88-hint">${esc(note)}</div></div>`;
}

function supplyFromAssessment(A) {
  const G = A?.estimate?.napierGrid;
  const I = A?.basisInputs || A?.inputs || {};
  const FE = A?.estimate?.farmerEconomics;
  const Gu = A?.estimate?.guarantee;
  const need = G?.need || {};
  const ring10 = (G?.rings || []).find(r => r.radiusKm === 10) || {};
  const ring25 = (G?.rings || []).find(r => r.radiusKm === 25) || G?.headline || {};
  const acresAt = need.acresAt || {};
  const contractTarget = Gu?.contractedArea?.targetAcres
    ?? (fin(acresAt[150]) ? Math.round(acresAt[150] * 1.25) : null);
  const signed = Gu?.contractedArea?.signedAcres ?? 0;
  const tDay = need.tDay ?? (fin(need.tYr) && fin(need.days) ? need.tYr / need.days : null);
  return {
    G, I, FE, Gu, need, ring10, ring25, acresAt, contractTarget, signed, tDay,
    // Always the SELECTED route label — never basisRoute alone.
    routeLabel: selectedRouteLabel(A) || null,
  };
}

function supplyHeadlines(S) {
  return `<div class="m88-tiles m88-tiles-6" data-feature="supply-headlines">
    ${tile('Napier t/day', fin(S.tDay) ? num(S.tDay, 1) : '—', fin(S.need.tYr) ? `${num(S.need.tYr)} t/yr incl. ${num(S.need.lossPct ?? 10, 0)}% loss` : 'Plant need', 'Estimate')}
    ${tile('Land at 150 / 100 / 60', `${num(S.acresAt[150])} / ${num(S.acresAt[100])} / ${num(S.acresAt[60])}`, 'acres needed at those yields', 'Estimate')}
    ${tile('Contract target', unit(S.contractTarget, ' ac'), 'need × 1.25 at planning yield', 'Estimate')}
    ${tile('10 km sign-up', pct(S.ring10.signUpShare), 'score ring · acres needed ÷ suitable', S.ring10.signUpShare != null ? 'Mapped' : 'Estimate')}
    ${tile('Average haul', unit(S.ring25.averageHaulKm ?? S.G?.zone?.averageHaulKm, ' km', 1), '25 km ring / zone mean', 'Mapped')}
    ${tile('Contracts signed', `${num(S.signed)} / ${num(S.contractTarget)}`, 'acres on file in this browser', S.signed > 0 ? 'Confirmed' : 'Estimate')}
  </div>`;
}

function supplyMapCard() {
  const on = getNapierSiteToggle();
  return section('supply-map', heading('Napier map', hint('Quiet by default · toggle Napier land for fill / cells'))
    + `<div class="m88-actions" data-feature="supply-map-actions">
      ${button(on ? 'Napier land on' : 'Napier land', `data-m88-action="toggle-napier-land" data-feature="supply-napier-toggle" aria-pressed="${on}"`)}
      ${button('Fit catchment', 'data-fit-site data-m88-action="fit-site"')}
      ${button('Map layers', 'data-m88-action="map-layers"')}
    </div>
    <p class="m88-hint">Default: pin, 10/25 km rings, procurement zone outline. Napier land ${on ? 'on' : 'off'} — on zoom &lt;12 smooth fill, zoom ≥12 cells.</p>`);
}

function ringTable(G) {
  const rings = (G?.rings || []).filter(r => [10, 15, 20, 25].includes(r.radiusKm));
  if (!rings.length) return section('supply-rings', heading('Suitable land by ring') + hint('Napier grid not loaded for this pin yet.'));
  const items = rings.map(r => ({
    title: `${r.radiusKm} km`,
    cells: [num(r.suitableAcres), pct(r.signUpShare), unit(r.averageHaulKm, ' km', 1)],
  }));
  const body = items.map(it => tr(it.title, it.cells)).join('');
  return section('supply-rings', heading('Suitable land by ring', hint('10 / 15 / 20 / 25 km'))
    + table(['Ring', 'Acres', 'Sign-up %', 'Average haul'], body, '', '', items));
}

function farmerCard(FE) {
  if (!FE) return section('supply-farmer', heading('Farmer economics') + hint('Waiting for zone villages / crop mix.'));
  const main = FE.mainCrop || {};
  const covers = fin(FE.coversPct) ? `covers ${num(FE.coversPct, 0)}% of acres` : (FE.basis === 'crop_mix_10km' ? 'crop-mix weighted' : 'district main crop');
  const lines = FE.zoneNapier?.costLines || FE.rows?.[0]?.costLines || {};
  const costHtml = Object.keys(lines).length
    ? `<ul class="m88-cost-lines">${Object.entries(lines).map(([k, v]) => `<li><span>${esc(k)}</span><b>${rs(v, 0)}</b></li>`).join('')}</ul>`
    : '';
  const beGate = FE.rows?.[0]?.breakEvenFarmGate;
  const beYield = FE.rows?.[0]?.breakEvenYieldTAcre;
  return section('supply-farmer', heading('Farmer economics', `${statusChipHTML(FE.unverified ? 'Estimate' : 'Mapped')} <span class="m88-hint">${esc(covers)}</span>`)
    + `<div class="m88-facts" data-feature="supply-farmer-facts">
      <div class="m88-fact"><b>${fin(FE.zoneRatio) ? `${num(FE.zoneRatio, 2)}×` : '—'}</b><span>Napier / ${esc(main.crop || 'crop')} ratio</span></div>
      <div class="m88-fact"><b>${unit(beYield, ' t/ac', 1)}</b><span>Break-even yield</span></div>
      <div class="m88-fact"><b>${rs(beGate, 0)}/t</b><span>Break-even farm-gate</span></div>
      <div class="m88-fact"><b>${rs(FE.farmGatePerT, 0)}/t</b><span>Planning farm-gate</span></div>
    </div>${costHtml}
    <p class="m88-hint">${esc(main.source || '')}${FE.basis === 'crop_mix_10km' ? ' · crop-mix weighted' : ''}</p>`);
}

function villagesTable(G) {
  const villages = G?.villages || [];
  if (!villages.length) return section('supply-villages', heading('Start here villages') + hint('No suitable cells in the procurement zone yet.'));
  const items = villages.slice(0, 40).map(v => ({
    title: v.village || '—',
    cells: [esc(v.mandal || '—'), unit(v.roadKm, '', 1), num(v.suitableAcres), num(v.expectedT), esc(v.waterSource || '—')],
  }));
  const body = items.map(it => `<tr><th scope="row">${esc(it.title)}</th>${it.cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  return section('supply-villages', heading('Start here villages', button('Download CSV', 'data-export-napier-villages data-m88-action="export-napier-villages"'))
    + table(['Village', 'Mandal', 'Road km', 'Suitable ac', 'Expected t/yr', 'Water'], body, 'm88-wide', '', items.map(it => ({ title: it.title, cells: it.cells.slice(0, 4) }))));
}

function guaranteeCard(Gu, I) {
  if (!Gu) return section('supply-guarantee', heading('Supply guarantee') + hint('Guarantee card builds with Napier feedstock.'));
  const D = Gu.defaults || {};
  const st = Gu.statuses || {};
  const field = Gu.field || {};
  const facts = [
    ['Contracted', `${num(Gu.contractedArea?.signedAcres)} / ${num(Gu.contractedArea?.targetAcres)} ac · ${esc(st.contractedArea || 'not_started')}`],
    ['Captive', `${num(Gu.captiveLand?.targetAcres)} ac (${num(D.captiveLandSharePct)}%) · ${esc(st.captiveLand || 'not_started')}`],
    ['Silage', `${num(Gu.silageBuffer?.tonnes)} t · ${esc(st.silageBuffer || 'not_started')}`],
    ['Backup', `${num(D.backupFeedstockSharePct)}% · ${esc(st.backupFeedstock || 'not_started')}`],
    ['Planting start', `${esc(Gu.plantingTimeline?.plantStart || '—')} · setts ${num(Gu.plantingTimeline?.settsTotal)}`],
    ['Harvests logged', `${num(field.plotsWith3Cuts || 0)} plots ≥3 cuts · ${num(field.nPlots || 0)} plots`],
  ];
  return section('supply-guarantee', heading('Supply guarantee', hint('Contracted · captive · silage · backup · planting · setts · harvests'))
    + `<div class="m88-facts" data-feature="supply-guarantee-facts">${facts.map(([l, v]) => `<div class="m88-fact"><b>${v}</b><span>${esc(l)}</span></div>`).join('')}</div>`);
}

export function supplyHTML(vm, A) {
  const S = supplyFromAssessment(A);
  const route = vm.site?.headlines?.routeLabel || S.routeLabel || 'selected route';
  return screen('Napier supply', `${hint(`Selected route: ${route}`)}
    ${supplyHeadlines(S)}
    ${supplyMapCard()}
    ${ringTable(S.G)}
    <div class="m88-pair">${farmerCard(S.FE)}${guaranteeCard(S.Gu, S.I)}</div>
    ${villagesTable(S.G)}`);
}

export function insightsHTML(vm, A) {
  const CM = A?.estimate?.cropMix;
  const I = A?.basisInputs || A?.inputs || {};
  const route = vm.site?.headlines?.routeLabel || 'selected route';
  return screen('Insights', `${hint(`Crop data · selected route ${route}`)}
    ${section('insights-crop', cropInsightsHTML(CM, I))}`);
}

function confidenceChart(ladder) {
  if (!ladder?.length) return hint('No confidence path yet.');
  const max = Math.max(...ladder.map(s => s.confirmedPts || 0), 1);
  return `<div class="m88-conf-chart" data-feature="checks-confidence-chart" role="img" aria-label="Confidence after each next check">
    ${ladder.map((s, i) => {
      const h = Math.max(4, Math.round(((s.confirmedPts || 0) / max) * 72));
      return `<div class="m88-conf-bar" title="${esc(s.label)}: ${num(s.confirmedPts, 1)} pts">
        <span style="height:${h}px"></span>
        <small>${esc(i === 0 ? 'Today' : s.label.slice(0, 14))}</small>
      </div>`;
    }).join('')}
  </div>`;
}

export function checksHTML(vm, A, opts = {}) {
  const I = A?.basisInputs || A?.inputs || {};
  const proofs = opts.proofs || I.evidenceFactorProofs || {};
  const S = A?.score || {};
  const { checks, dataConfidence } = buildEvidenceChecks(S, I, proofs);
  const ladder = confidenceLadder(S, I, proofs);
  const conf = dataConfidence || vm.decision?.dataConfidence || {};
  const ev = vm.decision?.evidence || {};
  const evAttached = ev.attached ?? 0;
  const evTotal = ev.total ?? 11;
  const rows = checks.map(c => {
    const date = c.addedAt ? new Date(c.addedAt).toLocaleDateString('en-IN') : '—';
    const upload = `<label class="m88-btn m88-upload">Add proof<input type="file" data-m88-check-proof="${esc(c.id)}" aria-label="Add proof for ${esc(c.label)}"></label>
      ${c.proofName ? `<button type="button" class="m88-btn" data-m88-download-check-proof="${esc(c.id)}">${esc(c.proofName)}</button>` : ''}`;
    return {
      title: c.label,
      cells: [
        esc(c.documentMustSay),
        esc(String(c.modelAssumes)),
        `${num(c.pointsBacked, 1)} pts${fin(c.rsBacked) ? ` · ${rs(c.rsBacked)}/kg` : ''}`,
        `${statusChipHTML(c.status)}${c.addedAt ? ` <small>${esc(date)}</small>` : ''}`,
        upload,
      ],
      style: c.status === 'Confirmed' ? theme(scoreBand(100)) : '',
    };
  });
  const body = checks.map((c, i) => {
    const r = rows[i];
    return `<tr data-check-id="${esc(c.id)}"${r.style ? ` style="${r.style}"` : ''}><th scope="row">${esc(r.title)}</th>${r.cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
  }).join('');
  // Evidence = proofs attached / 11 (same as Decision / peek). Source-check count lives on the ledger footer only.
  const evidenceLine = `<p class="m88-checks-evidence" data-feature="checks-evidence" data-evidence-ratio="${num(evAttached)}/${num(evTotal)}" title="Proofs attached">Evidence <b>${num(evAttached)}/${num(evTotal)}</b> <span class="m88-hint">proofs attached</span></p>`;
  const todoBlock = opts.todoHTML || '';
  return screen('Checks & evidence', `${section('checks-summary', heading('Checks & evidence', `${chip(`Confidence ${num(conf.score, 0)}%`, scoreBand(conf.score))} ${hint(`Confirmed ${num(conf.confirmed, 0)}% · Mapped ${num(conf.mapped, 0)}% · Estimate ${num(conf.estimate, 0)}%`)}`, true)
    + evidenceLine
    + confidenceChart(ladder))}
    ${section('checks-table', heading('Document checks', hint('Ordered by points they back · upload turns Confirmed · 11 factors'))
      + table(['Factor', 'Document must say', 'Model assumes today', 'Points / ₹', 'Status', 'Proof'], body, 'm88-wide', '', rows.map(r => ({ title: r.title, cells: [r.cells[2], r.cells[3]] })))
      + `<div class="m88-actions">${button('Export site brief (PDF)', 'data-m88-action="export-site-brief-pdf" data-export-site-brief', true)}</div>`)}
    ${todoBlock}`);
}

function compareInsightCards(rows) {
  if (!rows.length) return hint('Save at least two sites to compare.');
  const scored = rows.filter(r => fin(r.score));
  const best = scored.slice().sort((a, b) => b.score - a.score)[0];
  const bankable = rows.filter(r => r.bankable).length;
  const blocked = rows.filter(r => r.failedGate).length;
  return `<div class="m88-tiles m88-tiles-3" data-feature="compare-insights">
    ${tile('Best score', best ? `${esc(best.name)} · ${num(best.score, 1)}` : '—', best?.band || '', 'Estimate')}
    ${tile('Bankable', `${bankable} / ${rows.length}`, 'base cover meets bank test', 'Estimate')}
    ${tile('Failed gate', String(blocked), 'overrides ranking when present', blocked ? 'Estimate' : 'Mapped')}
  </div>`;
}

/**
 * @param {object} vm
 * @param {object} A current assessment
 * @param {{ sites?: object[], sortKey?: string, sortDir?: string }} opts
 */
export function compareHTML(vm, A, opts = {}) {
  const sites = opts.sites || [];
  const sortKey = opts.sortKey || 'score';
  const sortDir = opts.sortDir === 'asc' ? 'asc' : 'desc';
  const now = Date.now();
  const rows = sites.map(site => {
    const a = savedAssessment(site, now);
    const snap = site.snapshot || {};
    const parts = a.partScores || {};
    const band = scoreBand(a.score);
    const failedGate = !!(a.failed?.length);
    const bank = snap.investment?.bankable === true || a.investmentDecision === 'Bankable';
    const baseCover = snap.investment?.baseDebtCover ?? a.dscr;
    const badCover = snap.investment?.badYearDebtCover ?? snap.investment?.scenarios?.downside?.minDscrPostRamp;
    return {
      id: site.id,
      name: site.name || 'Saved site',
      score: a.score,
      band: band.label,
      bankable: bank,
      baseCover,
      badCover,
      marginKg: a.marginKg,
      badMargin: a.downsideMargin,
      build: a.upfrontCr,
      equity: a.equityNpvCr ?? snap.investment?.scenarios?.base?.peakEquityCr,
      route: a.routeLabel || a.bestRoute || a.deliveryMode || '—',
      parts,
      mainIssue: a.topBlocker || '—',
      failedGate,
      failed: a.failed || [],
      rankable: a.rankable,
      style: failedGate ? theme(scoreBand(0)) : theme(band),
    };
  });

  const cmp = (a, b) => {
    // Failed gate always sorts below rankable rows when sorting by score.
    if (sortKey === 'score') {
      if (a.failedGate !== b.failedGate) return a.failedGate ? 1 : -1;
    }
    const av = a[sortKey], bv = b[sortKey];
    const an = fin(av) ? av : (typeof av === 'string' ? av : -Infinity);
    const bn = fin(bv) ? bv : (typeof bv === 'string' ? bv : -Infinity);
    if (an < bn) return sortDir === 'asc' ? -1 : 1;
    if (an > bn) return sortDir === 'asc' ? 1 : -1;
    return 0;
  };
  rows.sort(cmp);

  const sortBtn = (key, label) => `<button type="button" class="m88-btn${sortKey === key ? ' m88-primary' : ''}" data-m88-compare-sort="${key}">${esc(label)}</button>`;
  const status = comparisonStatus(sites.map(s => savedAssessment(s, now)));
  const body = rows.map(r => {
    const cells = [
      `${num(r.score, 1)} · ${esc(r.band)}${r.failedGate ? ' · gate' : ''}`,
      r.bankable ? `Yes · ${unit(r.baseCover, '×', 2)} / ${unit(r.badCover, '×', 2)}` : `No · ${unit(r.baseCover, '×', 2)}`,
      `${rs(r.marginKg)} / ${rs(r.badMargin)}`,
      cr(r.build),
      cr(r.equity),
      esc(r.route),
      `E ${num(r.parts.economics)} · O ${num(r.parts.offtake)} · F ${num(r.parts.feedstock)} · W ${num(r.parts.water)} · P ${num(r.parts.power)}`,
      esc(r.mainIssue),
    ];
    return `<tr data-site-id="${esc(r.id)}"${r.style ? ` style="${r.style}"` : ''}><th scope="row">${esc(r.name)}</th>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
  }).join('');
  const items = rows.map(r => ({
    title: r.name,
    cells: [`${num(r.score, 1)} · ${esc(r.band)}`, r.bankable ? 'Bankable' : 'Not', `${rs(r.marginKg)}`, esc(r.mainIssue)],
    style: r.style,
  }));

  return screen('Compare', `${compareInsightCards(rows)}
    ${section('compare-table', heading('Saved sites', `<div class="m88-actions" data-feature="compare-sort">${sortBtn('score', 'Score')}${sortBtn('marginKg', 'Margin')}${sortBtn('build', 'Build')}${sortBtn('name', 'Name')}</div>`)
      + hint(status.message)
      + table(['Site', 'Score · band', 'Bankable (base / bad)', 'Base / bad margin', 'Build', 'Equity', 'Route', 'Points / part', 'Main issue'], body, 'm88-wide', '', items))}`);
}

/** Printable site brief HTML (save as PDF from the browser). */
export function siteBriefHTML(vm, A, opts = {}) {
  const d = vm.decision, m = vm.money, s = supplyFromAssessment(A);
  const I = A?.basisInputs || A?.inputs || {};
  const { checks } = buildEvidenceChecks(A?.score || {}, I, opts.proofs);
  const route = vm.site?.headlines?.routeLabel || '—';
  const mark = (status, text) => `${text}${status === 'Estimate' ? ' <em>(Estimate)</em>' : ''}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Site brief</title>
    <style>body{font:14px/1.4 system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px}h2{font-size:16px;margin-top:1.4em}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}th{background:#f5f5f5}
    .est{color:#666} @media print{button{display:none}}</style></head><body>
    <button onclick="window.print()">Print / Save as PDF</button>
    <h1>CBG site brief</h1>
    <p>${esc(vm.shell.placeName || 'Pinned site')} · ${esc(route)} · score ${num(d.score, 1)} · ${esc(d.band?.label || d.siteVerdict?.label || '')}</p>
    <h2>Score</h2>
    <p>${mark('Estimate', `Site score ${num(d.score, 1)}`)} · Bankable ${esc(d.bankable?.label || '—')} · Data confidence ${num(d.dataConfidence?.score, 0)}%</p>
    <h2>Ledger (top lost)</h2>
    <ul>${(d.topLost || []).map(t => `<li>${esc(t.label)} −${num(t.lost, 1)} pts</li>`).join('') || '<li>None</li>'}</ul>
    <h2>Money</h2>
    <p>${mark('Estimate', `Base margin ${rs(m.marginKg)}/kg`)} · Bad year ${rs(m.downsideMarginKg)}/kg · Equity at close ${cr(m.equityAtCloseCr)} · Peak equity (until grant) ${cr(m.equityCr)}</p>
    <h2>Route</h2>
    <p>${esc(route)} · delivery net ${rs(vm.site?.headlines?.deliveryNetKg)}/kg</p>
    <h2>Supply</h2>
    <p>${mark('Estimate', `Napier ${num(s.tDay, 1)} t/day`)} · contract ${num(s.contractTarget)} ac · 10 km sign-up ${pct(s.ring10.signUpShare)}</p>
    <h2>Checks</h2>
    <table><thead><tr><th>Factor</th><th>Status</th><th>Points</th><th>Proof date</th></tr></thead>
    <tbody>${checks.map(c => `<tr><th>${esc(c.label)}</th><td>${esc(c.status)}</td><td>${num(c.earned, 1)}</td><td>${c.addedAt ? esc(new Date(c.addedAt).toLocaleDateString('en-IN')) : '—'}</td></tr>`).join('')}</tbody></table>
    <p class="est">Estimate lines are planning priors, not quotes.</p>
    </body></html>`;
}

export { villagesToCSV, supplyFromAssessment };
