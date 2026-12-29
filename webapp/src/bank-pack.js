/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * Model 9.3 — bank pack export (PDF via print window + Excel SpreadsheetML).
 * Totals must match the Money tab (selected route).
 */
import { MODEL_LABEL } from './build-info.js';
import { selectedRouteLabel } from './route-label.js';
import { policyLines, gailPayStatus } from './policy-status.js';
import { buildEvidenceChecks } from './evidence-checks.js';
import { annualLoanSchedule, defaultLoanStructure, evaluateLoanStructure } from './loan-structure.js';
import { CASHFLOW } from './config/model-config.js';
import { sourceFailureNote } from './lib/source-trust.js';

const fin = Number.isFinite;
const n = (x, d = 2) => (fin(x) ? Number(x).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const rs = (x, d = 2) => (fin(x) ? `₹${n(Math.abs(x), d)}` : '—');
const cr = x => (fin(x) ? `${rs(x)} cr` : '—');
const pct = (x, d = 1) => (fin(x) ? `${n(x * 100, d)}%` : '—');
const x = (x, d = 2) => (fin(x) ? `${n(x, d)}×` : '—');

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dataDates(A, vm) {
  const dates = [];
  const push = (label, d) => { if (d) dates.push(`${label}: ${d}`); };
  push('ACP policy', policyLines().find(l => l.id === 'acp_gobardhan')?.documentDate);
  push('GAIL synchro', gailPayStatus().renews ? `valid to ${gailPayStatus().renews}` : null);
  push('Model', MODEL_LABEL);
  const snap = A?.estimate?.records;
  if (Array.isArray(snap)) {
    for (const r of snap.slice(0, 8)) {
      if (r?.dataDate) push(r.field || r.label || 'input', r.dataDate);
    }
  }
  void vm;
  return dates;
}

/** Snapshot of Money-tab totals for reconciliation. */
export function moneyTotals(vm, A) {
  const m = vm?.money || {};
  const fund = m.buildFund || {};
  return {
    marginKg: m.marginKg,
    downsideMarginKg: m.downsideMarginKg,
    yearlyProfitCr: m.yearlyProfitCr,
    equityAtCloseCr: m.equityAtCloseCr ?? m.fundingEquityCr,
    peakEquityCr: m.equityCr,
    grantCr: m.grantCr,
    epcCr: m.epcCr ?? fund.epcCr,
    worksCr: fund.worksCr ?? m.worksCr,
    totalBuild: fund.totalBuild,
    loanCr: fund.loanCr,
    baseLoanCover: m.baseLoanCover,
    badYearLoanCover: m.badYearLoanCover,
    priceKg: m.priceKg,
    costKg: m.costKg,
    routeLabel: selectedRouteLabel(A) || vm?.site?.headlines?.routeLabel,
  };
}

function sheetRows(name, headers, rows) {
  const cell = v => `<Cell><Data ss:Type="${typeof v === 'number' && Number.isFinite(v) ? 'Number' : 'String'}">${esc(v)}</Data></Cell>`;
  const head = `<Row>${headers.map(h => cell(h)).join('')}</Row>`;
  const body = rows.map(r => `<Row>${r.map(cell).join('')}</Row>`).join('');
  return `<Worksheet ss:Name="${esc(name)}"><Table>${head}${body}</Table></Worksheet>`;
}

/**
 * Build bank-pack payload from view-model + assessment.
 */
export function buildBankPack(vm, A, { loanState = null, live = null } = {}) {
  const totals = moneyTotals(vm, A);
  const I = A?.basisInputs || A?.inputs || {};
  const m = vm.money || {};
  const d = vm.decision || {};
  const p2p = m.priceToProfit?.rows || [];
  const fund = m.buildFund || {};
  const scenarios = m.moneyScenarios || [];
  const tornado = m.tornado?.rows || [];
  const loan = loanState?.result || evaluateLoanStructure(I, loanState?.structure || defaultLoanStructure(I));
  const schedule = loan.schedule?.length ? loan.schedule : annualLoanSchedule(I, m.investment?.scenarios?.base);
  const { checks } = buildEvidenceChecks(A?.score || {}, I, I.evidenceFactorProofs);
  const policy = policyLines();
  const sourceGaps = live ? sourceFailureNote(live) : null;
  const cover = {
    modelVersion: MODEL_LABEL,
    dataDates: dataDates(A, vm),
    disclaimer: 'Screening estimate, not a DPR. Estimate lines are marked. Totals match the Money tab for the selected route.',
    sourceGaps,
  };
  return { cover, totals, vm, A, I, m, d, p2p, fund, scenarios, tornado, loan, schedule, checks, policy };
}

/** Printable HTML for PDF (browser print / Save as PDF). */
export function bankPackHTML(vm, A, opts = {}) {
  const P = buildBankPack(vm, A, opts);
  const { cover, totals, m, d, p2p, fund, scenarios, tornado, loan, schedule, checks, policy } = P;
  const mark = (status, text) => `${esc(text)}${status === 'Estimate' || status === 'Confirmed (policy)' ? ` <em>(${esc(status)})</em>` : ''}`;
  const row = (a, b, c = '') => `<tr><th>${esc(a)}</th><td>${b}</td><td>${esc(c)}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>CBG bank pack · ${esc(cover.modelVersion)}</title>
  <style>
    body{font:13px/1.45 system-ui,sans-serif;color:#111;padding:28px;max-width:960px;margin:0 auto}
    h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:1.6em 0 0.4em;border-bottom:1px solid #ddd;padding-bottom:4px}
    table{border-collapse:collapse;width:100%;margin:8px 0 16px}th,td{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top}
    th{background:#f4f6f5;width:32%} .muted{color:#555;font-size:12px} .cover{background:#f8faf9;padding:12px 14px;border:1px solid #d5e0db;margin:12px 0}
    em{color:#666;font-style:normal;font-size:11px} @media print{button{display:none} body{padding:0}}
  </style></head><body>
  <button onclick="window.print()">Print / Save as PDF</button>
  <h1>CBG Atlas bank pack</h1>
  <div class="cover">
    <p><b>Model ${esc(cover.modelVersion)}</b> · ${esc(vm.shell?.placeName || 'Pinned site')} · Selected route: <b>${esc(totals.routeLabel || '—')}</b></p>
    <p class="muted">${esc(cover.disclaimer)}</p>
    ${cover.sourceGaps ? `<p><b>Source gaps:</b> ${esc(cover.sourceGaps)}</p>` : ''}
    <p class="muted">${cover.dataDates.map(esc).join(' · ')}</p>
  </div>
  <h2>1. Summary</h2>
  <table>${row('Site score', n(d.score, 1), d.band?.label || '')}
  ${row('Bankable', esc(d.bankable?.label || (m.investment?.bankable ? 'Bankable' : 'Not bankable')))}
  ${row('Base margin', `${rs(totals.marginKg)}/kg`, 'Estimate')}
  ${row('Bad-year margin', `${rs(totals.downsideMarginKg)}/kg`, 'Estimate')}
  ${row('Yearly profit', cr(totals.yearlyProfitCr), 'Estimate')}
  ${row('Base / bad-year loan cover', `${x(totals.baseLoanCover)} / ${x(totals.badYearLoanCover)}`, 'Estimate')}
  ${row('Equity at close / peak', `${cr(totals.equityAtCloseCr)} / ${cr(totals.peakEquityCr)}`, 'Estimate')}
  </table>
  <h2>2. Selected route</h2>
  <p>${esc(totals.routeLabel || '—')} · delivery net ${rs(m.deliveryNetKg)}/kg · GAIL pay ${rs(m.deliveryCreditKg)}/kg (${esc(gailPayStatus().status)}${gailPayStatus().renews ? `; renews ${gailPayStatus().renews}` : ''})</p>
  <h2>3. Score ledger (top lost)</h2>
  <ul>${(d.topLost || vm.ledger?.topLost || []).map(t => `<li>${esc(t.label)} −${n(t.lost, 1)} pts</li>`).join('') || '<li>None</li>'}</ul>
  <h2>4. Price → profit waterfall</h2>
  <table><thead><tr><th>Line</th><th>₹/kg</th><th>Status</th></tr></thead><tbody>
  ${p2p.map(r => `<tr><th>${esc(r.label)}</th><td>${rs(r.valueKg)}</td><td>${esc(r.status || 'Estimate')}</td></tr>`).join('')}
  </table>
  <p class="muted">Sum check: Money margin ${rs(totals.marginKg)}/kg</p>
  <h2>5. Build &amp; fund</h2>
  <table>${row('EPC', cr(fund.epcCr || totals.epcCr))}
  ${row('Works (connections + fleet)', cr(fund.worksCr || totals.worksCr))}
  ${row('Total build', cr(fund.totalBuild || totals.totalBuild))}
  ${row('Loan incl. IDC', cr(fund.loanCr || totals.loanCr))}
  ${row('Grant', cr(-(fund.grantCr || totals.grantCr || 0)))}
  ${row('Equity at close', cr(fund.fundingEquityCr || totals.equityAtCloseCr))}
  ${row('Peak equity (until grant)', cr(fund.peakEquityCr || totals.peakEquityCr))}
  </table>
  <h2>6. Loan cover &amp; structure</h2>
  <p>Base ${x(loan.baseCover)} (want ≥1.3) · Bad year ${x(loan.badYearCover)} (want ≥1.0) · Bankable ${loan.bankable ? 'Yes' : 'No'}</p>
  <p class="muted">${esc(loan.structure ? `${loan.structure.debtSharePct}% debt · ${loan.structure.interestPct}% · ${loan.structure.loanYears}y · mora ${loan.structure.moratoriumMonths}m · DSRA ${loan.structure.dsraMonths}m · ${loan.structure.repayment}` : '')}. DSRA is liquidity only.</p>
  <h2>7. Loan schedule (fixed principal)</h2>
  <table><thead><tr><th>Year</th><th>CFADS</th><th>Interest</th><th>Principal</th><th>Balance</th><th>Cover</th></tr></thead><tbody>
  ${schedule.slice(0, 20).map(y => `<tr><th>${y.year}</th><td>${cr(y.cfadsCr)}</td><td>${cr(y.interestCr)}</td><td>${cr(y.principalCr)}</td><td>${cr(y.debtEndCr)}</td><td>${x(y.cover)}</td></tr>`).join('')}
  </table>
  <h2>8. Tornado (margin movers)</h2>
  <table><thead><tr><th>Lever</th><th>Low Δ</th><th>High Δ</th></tr></thead><tbody>
  ${tornado.map(r => `<tr><th>${esc(r.label)}</th><td>${rs(r.deltaLow, 1)}</td><td>${rs(r.deltaHigh, 1)}</td></tr>`).join('')}
  </table>
  <h2>9. Scenarios (incl. policy risk)</h2>
  <table><thead><tr><th>Scenario</th><th>₹/kg</th><th>₹ cr/yr</th><th>Note</th></tr></thead><tbody>
  ${scenarios.map(r => `<tr><th>${esc(r.label)}</th><td>${rs(r.marginKg)}</td><td>${cr(r.surplusCr)}</td><td>${esc(r.policyRisk ? 'policy risk' : (r.note || ''))}</td></tr>`).join('')}
  </table>
  <h2>10. Napier / farmer / crop</h2>
  <p>Napier need ${n(A?.estimate?.napierGrid?.need?.tDay, 1)} t/day · 10 km sign-up ${pct(A?.estimate?.napierGrid?.rings?.find(r => r.radiusKm === 10)?.signUpShare)} · Farmer ratio ${n(A?.estimate?.farmerEconomics?.zoneRatio, 2)}× ${A?.estimate?.farmerEconomics?.unverified ? mark('Estimate', '') : ''}</p>
  <h2>11. Checks &amp; evidence</h2>
  <table><thead><tr><th>Check</th><th>Status</th><th>Points</th></tr></thead><tbody>
  ${checks.map(c => `<tr><th>${esc(c.label)}</th><td>${esc(c.status)}</td><td>${n(c.pointsBacked, 1)}</td></tr>`).join('')}
  </table>
  <h2>12. Policy assumptions</h2>
  <table><thead><tr><th>Line</th><th>Value</th><th>Document</th><th>Valid to</th><th>Status</th></tr></thead><tbody>
  ${policy.map(l => `<tr><th>${esc(l.label)}</th><td>${esc(l.valueText)}</td><td>${esc(l.document)} (${esc(l.documentDate || '')})</td><td>${esc(l.validTo || '—')}${l.renews ? ` · renews ${esc(l.renews)}` : ''}</td><td>${esc(l.status)}</td></tr>`).join('')}
  </table>
  <p class="muted">Generated ${new Date().toISOString()} · ACP fixed until ${esc(CASHFLOW.acpFixedUntil || '2036-03-31')} · COD ${esc(CASHFLOW.codAssumed || '2028-04-01')}</p>
  </body></html>`;
}

/** Excel 2003 SpreadsheetML (.xls) — opens in Excel / LibreOffice. */
export function bankPackExcel(vm, A, opts = {}) {
  const P = buildBankPack(vm, A, opts);
  const { cover, totals, m, p2p, fund, scenarios, tornado, loan, schedule, checks, policy } = P;
  const sheets = [
    sheetRows('Summary', ['Item', 'Value', 'Note'], [
      ['Model', cover.modelVersion, cover.disclaimer],
      ...(cover.sourceGaps ? [['Source gaps', cover.sourceGaps, 'Live source failures']] : []),
      ['Route', totals.routeLabel || '—', 'Selected route'],
      ['Base margin ₹/kg', totals.marginKg, 'Estimate'],
      ['Bad-year margin ₹/kg', totals.downsideMarginKg, 'Estimate'],
      ['Yearly profit ₹ cr', totals.yearlyProfitCr, 'Estimate'],
      ['Base loan cover', totals.baseLoanCover, ''],
      ['Bad-year loan cover', totals.badYearLoanCover, ''],
      ['Equity at close ₹ cr', totals.equityAtCloseCr, ''],
      ['Peak equity ₹ cr', totals.peakEquityCr, ''],
      ['Total build ₹ cr', totals.totalBuild ?? fund.totalBuild, ''],
      ['EPC ₹ cr', totals.epcCr ?? fund.epcCr, ''],
      ['Works ₹ cr', totals.worksCr ?? fund.worksCr, ''],
      ['Loan ₹ cr', totals.loanCr ?? fund.loanCr, ''],
      ['Grant ₹ cr', totals.grantCr ?? fund.grantCr, ''],
    ]),
    sheetRows('Waterfall', ['Line', '₹/kg', 'Status'], p2p.map(r => [r.label, r.valueKg, r.status || 'Estimate'])),
    sheetRows('LoanSchedule', ['Year', 'CFADS ₹ cr', 'Interest ₹ cr', 'Principal ₹ cr', 'Balance ₹ cr', 'Cover'],
      schedule.slice(0, 20).map(y => [y.year, y.cfadsCr, y.interestCr, y.principalCr, y.debtEndCr, y.cover])),
    sheetRows('LoanStructure', ['Field', 'Value'], [
      ['Debt share %', loan.structure?.debtSharePct],
      ['Interest %', loan.structure?.interestPct],
      ['Tenor years', loan.structure?.loanYears],
      ['Moratorium months', loan.structure?.moratoriumMonths],
      ['DSRA months', loan.structure?.dsraMonths],
      ['Repayment', loan.structure?.repayment],
      ['Base cover', loan.baseCover],
      ['Bad-year cover', loan.badYearCover],
      ['Bankable', loan.bankable ? 'Yes' : 'No'],
      ['Peak equity ₹ cr', loan.peakEquityCr],
    ]),
    sheetRows('Tornado', ['Lever', 'Δ low', 'Δ high', 'Swing'],
      tornado.map(r => [r.label, r.deltaLow, r.deltaHigh, r.swing])),
    sheetRows('Scenarios', ['Scenario', '₹/kg', '₹ cr/yr', 'Policy risk'],
      scenarios.map(r => [r.label, r.marginKg, r.surplusCr, r.policyRisk ? 'yes' : ''])),
    sheetRows('Checks', ['Check', 'Status', 'Points'],
      checks.map(c => [c.label, c.status, c.pointsBacked])),
    sheetRows('Policy', ['Line', 'Value', 'Document', 'Date', 'Valid to', 'Status'],
      policy.map(l => [l.label, l.valueText, l.document, l.documentDate, l.validTo, l.status])),
    sheetRows('MoneyReconcile', ['Money tab field', 'Value'], Object.entries(totals)),
  ];
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${sheets.join('\n')}
</Workbook>`;
}

export function downloadBankPackPdf(vm, A, opts = {}) {
  const html = bankPackHTML(vm, A, opts);
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  return true;
}

export function downloadBankPackExcel(vm, A, opts = {}) {
  const xml = bankPackExcel(vm, A, opts);
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cbg-bank-pack-${MODEL_LABEL}.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}
