/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * Prompt C UI: guarantee card, farmer economics table, field-data import.
 */
import { esc } from './app.js';
import { input } from './scenario-ui.js';
import { GUARANTEE_ITEMS } from './feedstock-guarantee.js';

const n = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-IN', { maximumFractionDigits: d }) : '—');
const pct = (x, d = 1) => (Number.isFinite(x) ? `${(x * 100).toLocaleString('en-IN', { maximumFractionDigits: d })}%` : '—');
const rs = (x, d = 0) => (Number.isFinite(x) ? `${x < 0 ? '−₹' : '₹'}${Math.abs(x).toLocaleString('en-IN', { maximumFractionDigits: d })}` : '—');

const STATUS_LABEL = { not_started: 'Not started', in_progress: 'In progress', done: 'Done' };
const ITEM_LABEL = {
  contractedArea: 'Contracted area',
  captiveLand: 'Captive land',
  assuredWater: 'Assured water',
  priceFormula: 'Price formula',
  harvestCalendar: 'Harvest calendar',
  silageBuffer: 'Silage buffer',
  backupFeedstock: 'Backup feedstock',
  plantingTimeline: 'Planting timeline',
  qualitySpec: 'Quality spec',
};

function statusSelect(key, status) {
  return `<select data-guarantee-status="${esc(key)}" aria-label="${esc(ITEM_LABEL[key] || key)} status">${
    Object.entries(STATUS_LABEL).map(([v, lab]) => `<option value="${v}" ${status === v ? 'selected' : ''}>${lab}</option>`).join('')
  }</select>`;
}

export function guaranteeCardHTML(G, I) {
  if (!G) return '';
  const D = G.defaults || {};
  const st = G.statuses || {};
  const chart = (G.harvestCalendar?.months || []).map(m => {
    const h = Math.max(4, Math.round((m.t / (G.harvestCalendar.dailyT * 40 || 1)) * 40));
    return `<div class="supply-bar" title="${esc(m.label)}: ${n(m.t, 1)} t"><span style="height:${h}px"></span><small>${esc(m.label.slice(0, 1))}</small></div>`;
  }).join('');
  return `<div class="guarantee-card" data-feature="feedstock-guarantee">
 <h4>Feedstock guarantee (To-do)</h4>
 <p class="hint">Auto-calculated targets. Set each item to not started / in progress / done — saved with this site in the browser.</p>
 <table class="cmp mini guarantee-todo"><thead><tr><th>Item</th><th>Target / number</th><th>Status</th></tr></thead><tbody>
 <tr><th>${ITEM_LABEL.contractedArea}</th><td>${n(G.contractedArea.targetAcres)} ac (need × 1.25). Signed ${n(G.contractedArea.signedAcres)} ac (${pct(G.contractedArea.progress)}).</td><td>${statusSelect('contractedArea', st.contractedArea)}</td></tr>
 <tr><th>${ITEM_LABEL.captiveLand}</th><td>${n(G.captiveLand.lowAcres)}–${n(G.captiveLand.highAcres)} ac (20–30% of need); planning ${n(G.captiveLand.targetAcres)} ac at ${n(D.captiveLandSharePct)}%.</td><td>${statusSelect('captiveLand', st.captiveLand)}</td></tr>
 <tr><th>${ITEM_LABEL.assuredWater}</th><td>${pct(G.assuredWater.share)} of zone acres with water factor 1.0.</td><td>${statusSelect('assuredWater', st.assuredWater)}</td></tr>
 <tr><th>${ITEM_LABEL.priceFormula}</th><td>Farm-gate ${rs(G.priceFormula.farmGatePerT)}/t (${esc(G.priceFormula.mode)}). Escalation: ${esc(G.priceFormula.escalation)}. Harvest paid by ${esc(G.priceFormula.whoPaysHarvest)}; transport by ${esc(G.priceFormula.whoPaysTransport)}.</td><td>${statusSelect('priceFormula', st.priceFormula)}</td></tr>
 <tr><th>${ITEM_LABEL.harvestCalendar}</th><td>Cut every ${n(D.cutIntervalDays)} days; daily supply ${n(G.harvestCalendar.dailyT, 1)} t. Villages staggered across the year.</td><td>${statusSelect('harvestCalendar', st.harvestCalendar)}</td></tr>
 <tr><th>${ITEM_LABEL.silageBuffer}</th><td>${n(D.silageBufferDays)} days × daily need = ${n(G.silageBuffer.tonnes)} t; pit ~${n(G.silageBuffer.pitM3)} m³ at ${n(D.silageDensityKgM3)} kg/m³.</td><td>${statusSelect('silageBuffer', st.silageBuffer)}</td></tr>
 <tr><th>${ITEM_LABEL.backupFeedstock}</th><td>Target ${n(D.backupFeedstockSharePct)}% from ${esc((G.backupFeedstock.feeds || []).join(', '))}.</td><td>${statusSelect('backupFeedstock', st.backupFeedstock)}</td></tr>
 <tr><th>${ITEM_LABEL.plantingTimeline}</th><td>Plant start ${esc(G.plantingTimeline.plantStart)} (COD ${esc(G.plantingTimeline.cod)} − 9 mo). Setts ${n(G.plantingTimeline.settsTotal)} (${n(D.settsPerAcre)}/ac).</td><td>${statusSelect('plantingTimeline', st.plantingTimeline)}</td></tr>
 <tr><th>${ITEM_LABEL.qualitySpec}</th><td>Dry matter ${n(D.dryMatterLowPct)}–${n(D.dryMatterHighPct)}%; harvest age ~${n(D.harvestAgeDays)} days; weighbridge test.</td><td>${statusSelect('qualitySpec', st.qualitySpec)}</td></tr>
 </tbody></table>
 <div class="inputs guarantee-inputs">
  ${input({ ...I, captiveLandSharePct: D.captiveLandSharePct }, 'captiveLandSharePct', 'Captive land % of need')}
  ${input({ ...I, cutIntervalDays: D.cutIntervalDays }, 'cutIntervalDays', 'Cut interval days')}
  ${input({ ...I, silageBufferDays: D.silageBufferDays }, 'silageBufferDays', 'Silage buffer days')}
  ${input({ ...I, silageDensityKgM3: D.silageDensityKgM3 }, 'silageDensityKgM3', 'Silage density kg/m³')}
  ${input({ ...I, backupFeedstockSharePct: D.backupFeedstockSharePct }, 'backupFeedstockSharePct', 'Backup feedstock %')}
  ${input({ ...I, settsPerAcre: D.settsPerAcre }, 'settsPerAcre', 'Setts / acre')}
 </div>
 <h5>12-month supply chart</h5>
 <div class="supply-chart">${chart || '<p class="hint">No calendar yet.</p>'}</div>
 <p class="hint">Daily need ${n(G.harvestCalendar.dailyT, 1)} t; stagger village cuts so supply stays flat.</p>
</div>`;
}

export function farmerEconomicsHTML(FE) {
  if (!FE) return '';
  const main = FE.mainCrop || {};
  return `<div class="farmer-econ" data-feature="farmer-economics">
 <h4>Farmer economics (zone villages)</h4>
 <p>Napier net ${rs(FE.rows?.[0]?.napierNetPerAcre)}/ac vs main crop <b>${esc(main.crop || '—')}</b> ${rs(main.netInrPerAcre)}/ac (${esc(main.source || '')}${FE.unverified ? ' · unverified' : ''}). Zone ratio <b>${Number.isFinite(FE.zoneRatio) ? FE.zoneRatio.toFixed(2) : '—'}×</b>.</p>
 ${(FE.rows || []).length ? `<div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Village</th><th>Suitable ac</th><th>Yield t/ac</th><th>Napier ₹/ac</th><th>Main crop ₹/ac</th><th>Break-even farm-gate ₹/t</th><th>Break-even yield t/ac</th><th>Ratio</th></tr></thead>
 <tbody>${FE.rows.map(r => `<tr><th>${esc(r.village)}</th><td>${n(r.suitableAcres)}</td><td>${n(r.yieldTAcre, 1)}</td><td>${rs(r.napierNetPerAcre)}</td><td>${rs(r.mainNetPerAcre)} <small>${esc(r.mainCrop)}</small></td><td>${rs(r.breakEvenFarmGate)}</td><td>${Number.isFinite(r.breakEvenYieldTAcre) ? n(r.breakEvenYieldTAcre, 1) : '—'}</td><td>${Number.isFinite(r.ratio) ? r.ratio.toFixed(2) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">No start-here villages in the zone yet.</p>'}
</div>`;
}

export function fieldDataHTML(field, I) {
  const F = field || { nPlots: 0, signedAcres: 0 };
  return `<div class="field-data" data-feature="field-data">
 <h4>Field data (this browser)</h4>
 <p>Import CSV columns: farmer, village, lat, lon, acres, signed date, planting date, cut date, tonnes. Signed plots draw on the map and update contracted acres.</p>
 <input type="file" accept=".csv,text/csv" data-import-field-csv hidden id="field-csv-input">
 <button type="button" class="chip" data-field-csv-pick>Import field CSV</button>
 <button type="button" class="chip" data-field-csv-clear ${F.nPlots ? '' : 'disabled'}>Clear plots</button>
 <table class="fields">
  <tr><th>Plots</th><td>${n(F.nPlots)}</td></tr>
  <tr><th>Signed acres</th><td>${n(F.signedAcres)}</td></tr>
  <tr><th>Plots with ≥3 cuts</th><td>${n(F.plotsWith3Cuts)}</td></tr>
  <tr><th>Median actual t/acre/yr</th><td>${Number.isFinite(F.medianYieldTAcreYr) ? n(F.medianYieldTAcreYr, 1) : '—'} <small>vs planning 150</small></td></tr>
 </table>
 ${F.offerActualYield ? `<p><button type="button" class="chip" data-use-actual-yield="${F.medianYieldTAcreYr}">Use actual yield ${n(F.medianYieldTAcreYr, 1)} t/acre as base</button></p>` : ''}
 <p class="hint">No backend — plots stay in this browser with the saved site scenario.</p>
</div>`;
}

export { GUARANTEE_ITEMS, ITEM_LABEL, STATUS_LABEL };
