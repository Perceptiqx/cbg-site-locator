/**
 * UI 9.2 Insights: crop mix, who would switch, backup residue, LFOM acres.
 * Every number carries source / year / status chips.
 */
import { esc } from './app.js';
import { input } from './scenario-ui.js';

const n = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-IN', { maximumFractionDigits: d }) : '—');
const pct = (x, d = 0) => (Number.isFinite(x) ? `${(x * 100).toLocaleString('en-IN', { maximumFractionDigits: d })}%` : '—');

function chip(meta = {}, extra = '') {
  const source = meta.source || meta.method || extra || '—';
  const year = meta.year || '';
  const status = meta.status || 'unverified';
  return `<span class="chip src-chip" title="${esc(source)}${year ? ` · ${esc(year)}` : ''}"><em>${esc(status)}</em>${year ? ` · ${esc(year)}` : ''}</span>`;
}

function stackedBar(rows) {
  const total = rows.reduce((s, r) => s + (r.acres || 0), 0) || 1;
  const colors = {
    paddy: '#5b8c5a', maize: '#e6b422', cotton: '#d4a574', chilli: '#c62828',
    red_gram: '#8d6e63', bengal_gram: '#a1887f', groundnut: '#f4a460',
    sugarcane: '#66bb6a', banana: '#fdd835', mango: '#ff9800', oil_palm: '#2e7d32', other: '#9aa0a6',
  };
  return `<div class="crop-mix-bar" role="img" aria-label="Crop mix">${rows.map(r => {
    const w = Math.max(0.4, (r.acres / total) * 100);
    return `<span style="width:${w}%;background:${colors[r.crop] || '#9aa0a6'}" title="${esc(r.crop)} ${n(r.acres)} ac"></span>`;
  }).join('')}</div>
  <div class="crop-mix-legend">${rows.slice(0, 8).map(r => `<span><i style="background:${colors[r.crop] || '#9aa0a6'}"></i>${esc(r.crop)} ${pct(r.share, 0)}</span>`).join('')}</div>`;
}

function mixTable(ring) {
  if (!ring?.rows?.length) {
    return `<p class="hint">No crop acres allocated in this ring yet. ${chip({ status: ring?.status || 'unverified', source: ring?.source, year: ring?.year })}</p>`;
  }
  return `${stackedBar(ring.rows)}
  <div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Crop</th><th>Season</th><th>Acres</th><th>Share</th><th>Provenance</th></tr></thead>
  <tbody>${ring.rows.map(r => `<tr><th>${esc(r.crop)}</th><td>${esc(r.season)}</td><td>${n(r.acres)}</td><td>${pct(r.share, 1)}</td><td>${chip(r)}</td></tr>`).join('')}</tbody></table></div>
  <p class="hint">Total ${n(ring.totalAcres)} acres · ${chip(ring)} · ${esc(ring.method || '')}</p>`;
}

export function cropInsightsHTML(CM, I = {}) {
  if (!CM) {
    return `<div class="crop-insights" data-feature="crop-insights"><h4>Crop insights</h4>
      <p class="hint">Waiting for Napier grid / WorldCover cells to allocate mandal crop acres into the 10 and 25 km rings. ${chip({ status: 'unverified', source: 'crop_mix_ap_tg', year: '—' })}</p></div>`;
  }
  const sw = CM.switchBands || {};
  const res = CM.residue || {};
  const lf = CM.lfom || {};
  const inputs = CM.inputs || {};

  const switchTable = (sw.rows || []).length
    ? `<div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Crop</th><th>Acres (10 km)</th><th>Crop net ₹/ac</th><th>Napier / crop</th><th>Band</th><th>Net source</th></tr></thead>
      <tbody>${sw.rows.map(r => `<tr><th>${esc(r.crop)}</th><td>${n(r.acres)}</td><td>${r.cropNet != null ? n(r.cropNet) : '—'}</td><td>${r.ratio != null ? n(r.ratio, 2) + '×' : '—'}</td><td>${esc(r.band)}</td><td>${chip(r.netMeta)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="hint">No 10 km crop acres to compare. ${chip({ status: 'unverified' })}</p>`;

  const residueTable = (res.rows || []).length
    ? `<div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Crop</th><th>Acres (25 km)</th><th>Surplus residue t/yr</th><th>Status</th></tr></thead>
      <tbody>${res.rows.map(r => `<tr><th>${esc(r.crop)}</th><td>${n(r.acres)}</td><td>${r.tYr != null ? n(r.tYr) : '—'}${r.usable ? '' : ' <small>not CBG feed</small>'}</td><td>${chip(r)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="hint">Residue priors incomplete. ${chip({ status: 'unverified', source: 'MNRE/ICAR' })}</p>`;

  // Seed editable cropInputs on I so data-k paths resolve.
  I.cropInputs ||= {};
  for (const crop of Object.keys(inputs)) {
    const c = inputs[crop] || {};
    I.cropInputs[crop] ||= {
      netInrPerAcre: c.netInrPerAcre ?? '',
      residueToProductRatio: c.residueToProductRatio ?? '',
      surplusShare: c.surplusShare ?? '',
      cbgFeed: c.cbgFeed,
      takesLiquidManure: c.takesLiquidManure,
    };
  }
  const inputEditors = Object.keys(inputs).map(crop => {
    const c = inputs[crop] || {};
    const local = { ...I, cropInputs: I.cropInputs };
    return `<details class="crop-input"><summary>${esc(crop)} ${chip(c.net)}</summary>
      <div class="inputs">
        ${input(local, `cropInputs.${crop}.netInrPerAcre`, `${crop} net ₹/acre (CACP)`, { step: 500 })}
        ${input(local, `cropInputs.${crop}.residueToProductRatio`, `${crop} residue:product`, { step: 0.05 })}
        ${input(local, `cropInputs.${crop}.surplusShare`, `${crop} surplus share`, { step: 0.05, max: 1 })}
      </div>
      <p class="hint">CBG feed: <b>${c.cbgFeed ? 'yes' : 'no'}</b> ${chip(c.cbgFeedMeta)} · Liquid manure: <b>${c.takesLiquidManure ? 'yes' : 'no'}</b> ${chip(c.lfomMeta)} · RPR ${chip(c.rpr)} · Surplus ${chip(c.surplus)}</p>
    </details>`;
  }).join('');

  return `<div class="crop-insights" data-feature="crop-insights">
  <h4>Crop mix</h4>
  <h5>Within 10 km</h5>${mixTable(CM.rings?.[10])}
  <h5>Within 25 km</h5>${mixTable(CM.rings?.[25])}

  <h4>Who would switch</h4>
  <p>Napier net vs crop net (10 km acres). Target contract <b>${n(sw.contractTargetAcres)}</b> acres.
    ≥1.3×: <b>${n(sw.ge13)}</b> ac (${pct(sw.vsTarget?.ge13, 0)} of target) ·
    1.0–1.3×: <b>${n(sw.mid)}</b> ac ·
    &lt;1.0×: <b>${n(sw.lt10)}</b> ac.
    Farmer-econ nets cover <b>${CM.farmerMix10?.coversPct != null ? `${Number(CM.farmerMix10.coversPct).toFixed(0)}%` : '—'}</b> of 10 km acres
    ${CM.farmerMix10?.lowCoverage ? ' (&lt;70% → estimate with range)' : ''}.
    ${chip({ status: CM.farmerMix10?.status || 'estimated', source: 'CACP / CoC nets × crop mix', year: CM.sources?.[0]?.year || 'DES' })}
  </p>
  ${switchTable}

  <h4>Backup feedstock (residue)</h4>
  <p>Surplus residue within 25 km: <b>${n(res.totalTYr)}</b> t/yr vs ${n(res.backupSharePct)}% backup target
    <b>${res.backupTargetT != null ? n(res.backupTargetT) : '—'}</b> t/yr
    (${pct(res.coverage, 0)} of target). ${chip(res)}</p>
  ${residueTable}

  <h4>Fertiliser / liquid manure buyers</h4>
  <p>Acres that take liquid manure (25 km): <b>${n(lf.acres)}</b>
    ${lf.landNeededAcres != null ? ` · LFOM land need ${n(lf.landNeededAcres)} ac (${pct(lf.coverage, 0)} covered)` : ''}.
    ${chip(lf)}</p>
  ${(lf.rows || []).length ? `<p class="hint">${lf.rows.map(r => `${esc(r.crop)} ${n(r.acres)} ac`).join(' · ')}</p>` : ''}

  <h4>Per-crop inputs (editable)</h4>
  <p class="hint">CACP nets, MNRE/ICAR residue ratios, CBG-feed and LFOM flags. Unknown stays unverified.</p>
  ${inputEditors}
  </div>`;
}
