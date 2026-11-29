import {analysisProgress,progressHTML,sourceState} from './analysis-progress.js';
import {viewFor,applyAnalysisView} from './analysis-views.js';
// Feasibility section of the place card: plant size → feedstock and land need, land within
// 10/15/20/25/50 km (live satellite land cover), village setback, power, water, soil,
// nearby industries (live OSM + researched mills), revenue. Every input is editable and
// recalculates instantly; live data is fetched once per point and cached.
import { app, esc } from './app.js';
import { normaliseInputs, needs, economics, supplyPlan, waterPlan, suggestMix, delivery } from './engine.js';
import { siteScenario, setDraft, persistScenario } from './site-state.js';
import { evidenceHTML, supplyHTML, deliveryHTML, pinWaterHTML, farmsHTML, powerCostsHTML, economicsHTML } from './scenario-ui.js';
import { refreshUserSites } from './tools.js';
import { toast } from './app.js';
import { store } from './lib/store.js';
import { km, fmtKm } from './lib/geo.js';
import { landStats, toAcres, WC_CLASSES } from './live/landcover.js';
import { osmAround, kvLabel } from './live/osm.js';
import {osmDiagnostics} from './live/osm-diagnostics.js';
import {industryData,mergeUtilities,currentIndustryRows,industrySummary,industrySnapshot} from './live/industries.js';
import {industryHTML} from './industry-ui.js';
import { rainfall, soil } from './live/env.js';
import { load, researchCached, researchReady, researchStatus } from './live.js';
import {evaluateSite} from './assessment.js';
import {scenarioTable} from './scenario-workbench-ui.js';
import {toCSV} from './lib/csv.js';
import {createLandExplorer,landExplorerHTML,landDetailHTML} from './land-explorer.js';
import {jumpToAnalysis,captureReadingPosition,restoreReadingPosition} from './panel-navigation.js';
import {groundwaterEstimate} from './estimation.js';
import {parseFarmRecords} from './land-records.js';
import {procurementHTML,landSourcesHTML} from './procurement-ui.js';
import {siteJob} from './lib/request-queue.js';
import {estimationHTML,automaticSection} from './estimation-ui.js';
import { gaFromPlace } from './analysis.js';
import { siteScore, decide, nearestGW, dryDepth, cleanAI, SITE_WEIGHTS } from './sitescore.js';
import { showFocus, setFocusView, resetFocus, LAND_STYLE, GROUPS, landAcres, depthColor } from './sitemap.js';
import { researchHTML, runResearch, isRunning } from './fieldresearch.js';
const PRESS_MUD_T_PER_T_CBG = 25; // feedstock_library.json: press mud
const SUGAR_SEASON_DAYS = 150, PRESS_MUD_SHARE = 0.035; // 3.5% of cane crushed, 150-day season

export const RADII = [10, 15, 20, 25, 50];
const MMBTU_PER_KG = 0.05237; // from MoPNG: Rs 1,478/mmBtu = Rs 77.4/kg
export const feasInputs = () => normaliseInputs();
export { needs };

const n2 = v => Number.isFinite(v)?v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const n0 = v => Math.round(v).toLocaleString('en-IN');
const n1 = v => (Math.round(v * 10) / 10).toLocaleString('en-IN');
export const SRC_LABEL = { CGWB: 'CGWB', TGGWD: 'TG GWD telemetry', APGWD: 'AP GWD telemetry', APWRIMS: 'APWRIMS telemetry' };
const fmtDate = (t, short) => new Date(t.slice(0, 10)).toLocaleDateString('en-IN', short ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
const chg = s => {
  const v = s.trend30 ?? (s.last_year ? s.latest.depth - s.last_year.depth : null);
  return v == null ? '–' : `${v > 0 ? '▼' : '▲'}${n1(Math.abs(v))}<small> ${s.trend30 != null ? '30 d' : '1 y'}</small>`;
};
const ageTxt = d => (d == null ? '' : d <= 1 ? 'today' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`);
// 12-month depth sparkline; deeper water plots lower
function spark(monthly) {
  if (!monthly || monthly.length < 3) return '';
  const v = monthly.map(m => m.depth), lo = Math.min(...v), hi = Math.max(...v), W = 120, H = 34, span = hi - lo || 1;
  const p = v.map((d, i) => `${(i / (v.length - 1) * W).toFixed(1)},${(3 + (d - lo) / span * (H - 6)).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><title>Monthly median depth ${monthly[0].m} to ${monthly.at(-1).m}: ${n1(lo)}–${n1(hi)} m</title><polyline points="${p}"/></svg>`;
}
const badge = (ok, txt) => `<span class="pill ${ok === true ? 'ok' : ok === false ? 'bad' : 'warn'}">${txt}</span>`;
const spin = label => `<div class="loading-row"><span class="spinner sm"></span>${label}</div>`;


const candidate = (stats, r, conv) => Object.entries(conv).reduce((s, [cls, pct]) => s + toAcres(stats.byRadius[r]?.[cls] || 0) * pct / 100, 0);

/**
 * Mounts the site analysis into `el` for point `pt`. opts.analysis: result of analyse(pt); opts.offtakeHTML: gas-offtake
 * detail; opts.reanalyse(gaCode, how, place): optional, returns { analysis, offtakeHTML } for a corrected GA.
 */
export function mountFeasibility(el, pt, opts = {}) {
  let I = siteScenario(pt,opts.siteId);
  const controller=new AbortController(), signal=controller.signal;
  const farmResults={},farmQueries=new Set();
  const landView={enabled:true,mode:'cover',selected:null};
  const landExplorer=createLandExplorer(app.map,pt,d=>{landView.selected=d;const b=el.querySelector('[data-land-detail]');if(b)b.innerHTML=landDetailHTML(d);});
  let renderTimer,aiTimer,workbenchTimer,workbenchEpoch=0,workbenchRows=null;
  let routeKey='';
  let estimates, mapFingerprint='', autoKey='';
  const history=[];
  const progress=analysisProgress();let selectedView='summary';
  const isActive=()=>el._token===token && el.isConnected && !signal.aborted;
  const industryFilter={category:'all',role:'all'};
  let industryEpoch=0,rawOsm=null,industryBusy=false,utilitiesBusy=false;
  const live = { industries:null,utilities:null,routes:null, land: null, osm: null, rain: null, soil: null, gw: null, place: null, err: {} };
  let aiErr = '';
  const token = Symbol(); el._token = token;
  el._dispose=()=>{progress.dispose();document.removeEventListener('analysis-navigate',navigateAnalysis);landExplorer.dispose();controller.abort();clearTimeout(renderTimer);clearTimeout(aiTimer);clearTimeout(workbenchTimer);workbenchEpoch++;el._token=null;document.removeEventListener('research-provider-changed',render);document.removeEventListener('research-unlocked',render);};
  const open = new Set(store.get('feasOpen', ['verify']));open.add('land-intelligence');
  const view = { land: false, groups: new Set(['gas']) };
  let fitDone = true;

  const render = () => {
    if (!isActive()) return;
    clearTimeout(renderTimer);renderTimer=null;
    estimateFarms();
    const reading=captureReadingPosition(el);
    const activeKey=document.activeElement?.dataset?.k;
    if(opts.reanalyse && I.ownPlantId!==opts.excludedPlantId){Object.assign(opts,opts.reanalyse(opts.analysis?.ga?.code,opts.analysis?.ga?.how,live.place,I.ownPlantId));opts.excludedPlantId=I.ownPlantId;}
    const A=evaluateSite(I,live,opts.analysis||{},researchCached(pt,I.tpd));estimates=A.estimate;I=A.inputs;progress.calculated();
    const N=A.needs,SI=A.scoreInputs,S=A.score,D=A.decision;
    workbenchRows=null;workbenchEpoch++;
    const reason=Object.entries(estimates.coverage).map(([k,v])=>`${k}: ${v}`).join(', ');
    if(history.at(-1)?.score!==S.score||history.at(-1)?.reason!==reason){history.push({score:S.score,reason,at:new Date().toISOString()});if(history.length>20)history.shift();}
    const sec = (id, title, badgeHTML, body) => `<details class="sec" data-sec="${id}" ${open.has(id) ? 'open' : ''}><summary><span class="sec-t">${title}</span>${badgeHTML || ''}</summary><div class="sec-b">${body}</div></details>`;
    const partBadge = k => S.parts[k] ? `<span class="sec-s" style="color:${col(S.parts[k].v)}">${S.parts[k].status==='unknown'?'Unresolved':Math.round(S.parts[k].v * 100)+'/100'}</span>` : '';
    el.innerHTML = `
      <div data-analysis-progress>${progressHTML(progress.snapshot())}</div>
      <div class="scenario-toolbar"><label>Plant capacity <input type="number" data-k="tpd" value="${I.tpd}" min="1" max="100" step="1"> <span>TPD CBG</span></label><details><summary>Site actions</summary><div class="scenario-actions">${opts.siteId?'<button class="chip" data-save-scenario>Save scenario changes</button>':'<span class="hint">Unsaved pin · saved only when you choose.</span>'}<button class="chip" data-export-report>Export assessment</button><button class="chip" data-fit-site>Show radius</button><button class="chip" data-plant-boundary>Import plant boundary</button><input type="file" data-plant-file accept=".geojson,.json" hidden></div></details></div>
      <section data-analysis-view="summary" role="tabpanel" aria-label="Site summary">
        ${verdictHTML(S, D)}
        <div class="overview-label"><h3>What shapes this site</h3><span>Click a score for its calculation</span></div>
        ${tilesHTML(S)}
        ${commercialSummary(A)}
        ${overviewMetrics(A)}
        <div class="summary-explore"><button data-goto="feed"><b>Supply & buyers</b><small>Land, Napier, industries and delivery</small></button><button data-goto="power"><b>Water & power</b><small>Demand, nearby assets and connection plan</small></button><button data-goto="score"><b>Evidence & assumptions</b><small>${D.gaps.length} checks to resolve · all inputs and sources</small></button></div>
      </section>
      <section data-analysis-view="supply" role="tabpanel" aria-label="Supply and buyers">
        <div class="view-heading"><h3>Supply, land and gas buyers</h3><p>Assess the catchment and delivery route together.</p></div>
        ${mapCtlHTML(N)}
        ${sec('land-intelligence','Land intelligence · spatial evidence','',landExplorerHTML(landView))}
        ${opts.offtakeHTML ? sec('offtake','Gas offtake and injection',partBadge('offtake'),opts.offtakeHTML) : ''}
        ${sec('feed','Napier procurement and land',partBadge('feedstock'),feedHTML(N))}
        ${sec('mix','Feedstock mix and seasonality','',automaticSection(supplyHTML(I),'Potential supply, purchase prices and haul costs are estimated from land cover and benchmarks.'))}
        ${sec('sources','Industries, residues and buyers','',sourcesHTML()+industryPanel())}
        ${sec('farms','Survey parcels and owner records','',farmsHTML(I,farmResults)+landSourcesHTML(live.place||{}))}
        ${sec('delivery','Cascade and pipeline delivery costs','',automaticSection(deliveryHTML(I),'Routes, fleet and costs are planning estimates until verified.'))}
      </section>
      <section data-analysis-view="utilities" role="tabpanel" aria-label="Water and power">
        <div class="view-heading"><h3>Water & power</h3><p>Separate plant demand, mapped infrastructure and confirmed availability.</p></div>
        ${sec('water','Water at the plant and farms',partBadge('water'),automaticSection(pinWaterHTML(I,estimates.weather),'Plant demand, drilling budget and Napier irrigation are calculated separately.')+waterHTML(N))}
        ${sec('power','Power supply and connection',partBadge('power'),'<p>Daily electricity: <b>'+n0(N.kwhDay)+' kWh</b> · average <b>'+n0(N.averageKw)+' kW</b>. Preliminary connection sizing <b>'+n0(N.kva)+' kVA</b>, using '+n0(N.loadFactor*100)+'% load factor and '+N.powerFactor+' power factor.</p><p class="hint">'+I.kwhPerKg+' kWh/kg CBG is a whole-plant planning benchmark; not a measured EPC load list. Energy budget ₹'+n2(N.powerCostCr)+' cr/year plus ₹'+n2(N.powerDemandCostCr)+' cr/year indicative demand charges, before additional tariff adjustments.</p>'+powerHTML()+automaticSection(powerCostsHTML(I),'Connection budgets use eligible voltage-tagged assets or an explicit scenario; no feeder capacity is invented.'))}
        ${sec('checks','Habitation and site access',SI.villageKm != null ? badge(null,SI.villageKm>=I.setbackKm?'Verify edge':'Potential conflict'):'',setbackHTML())}
      </section>
      <section data-analysis-view="economics" role="tabpanel" aria-label="Costs and risk">
        <div class="view-heading"><h3>Costs & commercial risk</h3><p>Compare the base case, downside and capacity options.</p></div>
        ${commercialSummary(A)}
        ${sec('workbench','Compare plant sizes and delivery routes','','<div data-workbench>'+scenarioTable(workbenchRows)+'</div>')}
        ${sec('economics','Project cost, margin and risk','',automaticSection(economicsHTML(I),'Planning economics include assumed costs and sensitivities; quoted values take precedence.'))}
        ${sec('money','Revenue and assumptions','<span class="sec-s">₹'+n1(N.revenueCr)+' cr/year</span>',automaticSection(moneyHTML(N),'Revenue and operating assumptions are prefilled.'))}
      </section>
      <section data-analysis-view="evidence" role="tabpanel" aria-label="Evidence and assumptions">
        <div class="view-heading"><h3>Evidence & assumptions</h3><p>Every calculation, source and confirmation stays available here.</p></div>
        ${estimationHTML(estimates,S,I,history)}
        ${sec('verify','Decision checks','<span class="sec-s">'+D.verify.filter(v=>v.bad).length+' unresolved</span>',verifyHTML(D))}
        ${sec('evidence','Confirmations and quotes','',automaticSection(evidenceHTML(I),'Optional verification records; automatic screening does not require these to be filled.'))}
        ${aiCtaHTML()}
        ${sec('ai','AI research findings',researchCached(pt,I.tpd)?'<span class="sec-s">cached</span>':'','<div data-ai-box>'+researchHTML(pt,I.tpd,live.place,aiErr)+'</div>')}
        <p class="hint">${methodText}</p>
      </section>
`;
    const snapshot={estimation:{version:estimates.version,procurement:estimates.procurement,records:estimates.records,groundwater:estimates.groundwater,coverage:estimates.coverage,warnings:estimates.warnings,history,scoreRange:S.range},version:3,score:S.score,decision:D.title,confidence:D.confidence,assessedAt:new Date().toISOString(),inputs:I,parts:S.parts,gates:S.gates,gaContext:opts.analysis?.ga,economics:economics(I),sources:{land:live.land?.source,groundwater:live.gw?.sources,power:live.osm?.fetched,industry:live.industries?.sources,governmentUtilities:live.utilities?.sources},industrySummary:live.industries?.summary,gaps:D.gaps};
    setDraft(pt,I,snapshot);
    el._scenario={inputs:I,snapshot};
    if(activeKey){const f=el.querySelector(`[data-k="${CSS.escape(activeKey)}"]`);f?.focus({preventScroll:true});}
    applyAnalysisView(el,selectedView);
    restoreReadingPosition(el,reading);
    const landResult=landExplorer.update({gw:live.gw,land:live.land,soil:live.soil,osm:live.osm,farms:I.farmParcels},I.radius,landView.enabled,landView.mode);
    const landBox=el.querySelector('[data-land-summary]');if(landBox&&landResult&&landView.enabled)landBox.textContent=landResult.geojson.features.length+' screening cells / imported polygons · '+landResult.cellKm+' km grid · not available agricultural acreage. Land pixels: '+(live.land?.grid?'ready':live.err.land?'unavailable':live.land?'unavailable from provider':'loading')+'; soil pH: '+(live.soil?.phGrid?'ready':live.err.soil?'unavailable':'loading')+'; monitoring wells: '+(live.gw?.stations?.length||0)+'.';
    if(landView.selected)landView.selected=landResult?.details.get(landView.selected.id)||null;
    if(landView.selected){const b=el.querySelector('[data-land-detail]');if(b)b.innerHTML=landDetailHTML(landView.selected);}
    updateMap();
    scheduleAI();
    if(live.place||live.err.place)scheduleRoutes();
    scheduleWorkbench();
  };

  const col = v => (v >= 0.7 ? '#188038' : v >= 0.5 ? '#7cb342' : v >= 0.35 ? '#f9ab00' : '#e8710a');
  const TONE = { green: '#188038', lime: '#689f38', amber: '#e37400', red: '#d93025', grey: '#5f6368' };
  const methodText = 'Offtake and feedstock each carry 35%, plant water 20%, power 10%. Automatic estimates include planning ranges and source coverage. GA residual capacity is information only and never affects score or verdict. Verification readiness is separate from attractiveness. Bounded, current, cited AI engineering estimates can update assumptions; approvals are never auto-confirmed.';

  function verdictHTML(S, D) {
    const p=progress.snapshot(),pending=!p.complete;const c = TONE[pending?'grey':D.tone];
    return `<div class="verdict" style="--c:${c}">
      <button class="gauge big score-trigger" data-breakdown="all" aria-label="Explain site score ${S.score ?? 'pending'} out of 100" style="--v:${S.score ?? 0};--c:${c}"><span>${S.score ?? '–'}</span><small>/100 · explain</small></button>
      <div class="v-body"><div class="v-k">Site score</div><div class="v-title">${pending?'Provisional site estimate':D.title}</div><div class="v-sub">${pending?'Source checks are still running. The score and cost range update as evidence arrives.':D.summary}</div>
        <div class="v-meta">${S.raw != null && S.raw !== S.score ? `<span class="pill warn">${S.have}/4 parts available</span>` : ''}<span class="pill ${D.confidence === 'High' ? 'ok' : D.confidence === 'Medium' ? 'warn' : 'bad'}" title="${esc(D.gaps.join('; '))}">${D.confidence} confidence</span><span class="muted">${S.range?`range ${S.range.join('–')} · `:''}${S.have}/${S.of} modelled parts · ${S.score==null?'score pending':'screening estimate'}</span></div></div>
    </div>
    ${S.caps.filter(c => c.cap < S.raw).length ? `<div class="blockers">${S.caps.filter(c => c.cap < S.raw).map(c => `<div>⚠ ${esc(c.text)}</div>`).join('')}</div>` : ''}
    ${S.caps.filter(c => c.cap >= S.raw).length ? `<div class="blockers caution">${S.caps.filter(c => c.cap >= S.raw).map(c => `<div>△ ${esc(c.text)} (not limiting the score at ${c.cap})</div>`).join('')}</div>` : ''}
    ${S.gates.filter(g=>g.ok===false).map(g=>`<div class="blockers">${esc(g.text)}</div>`).join('')}
    ${D.gaps.length ? `<details class="evidence-gaps"><summary>${D.gaps.length} evidence checks still to resolve</summary><ul>${D.gaps.map(g=>`<li>${esc(g)}</li>`).join('')}</ul></details>` : ''}`;
  }

  function tilesHTML(S) {
    const names = { offtake: ['Gas buyers', 'offtake'], feedstock: ['Feedstock & land', 'feed'], water: ['Water', 'water'], power: ['Power', 'power'] };
    const why = { feedstock: 'land', water: 'gw', power: 'osm' };
    return `<div class="tiles">${Object.keys(SITE_WEIGHTS).map(k => {
      const p = S.parts[k], v = p ? Math.round(p.v * 100) : null;
      return `<button class="tile ${p?.status==='unknown'?'unresolved':''}" data-breakdown="${k}" style="--c:${p ? col(p.v) : '#bdc1c6'}">
        <span class="tile-h"><span>${names[k][0]}</span><small>${SITE_WEIGHTS[k]}% weight</small></span>
        <b>${p?.status==='unknown'?'Unresolved':v ?? (live.err[why[k]] ? '–' : '…')}<span class="out-of">/100</span></b>
        <span class="tile-bar"><i style="width:${v ?? 0}%"></i></span>
        <small class="tile-n" title="${p ? esc(p.note) : ''}">${p?.status==='unknown'?'Planning band '+Math.round((p.low||0)*100)+'–'+Math.round((p.high||1)*100)+' · assumptions in evidence':p ? esc(p.short || p.note) : live.err[why[k]] ? 'no data' : 'loading'}</small></button>`;
    }).join('')}</div>`;
  }

  function commercialSummary(A){
    const C=A.economics,margin=C.marginKg,down=C.downsideMargin;
    return '<article class="commercial-summary '+(margin<0?'at-risk':down<0?'sensitive':'positive')+'"><div><span>Commercial scenario</span><b>'+(margin<0?'Base case needs work':down<0?'Profitable base · downside at risk':'Positive modelled margin')+'</b></div><button data-goto="economics"><span>Base margin</span><strong>₹'+n2(margin)+'/kg</strong></button><button data-goto="economics"><span>Downside margin</span><strong>₹'+n2(down)+'/kg</strong></button><p>After modelled costs and annualised capital. These are planning scenarios, with quoted and assumed inputs shown in Evidence.</p></article>';
  }
  function overviewMetrics(A){
    const C=A.economics,N=A.needs,coverage=A.supply.coverage;
    const cells=[['Full cost',`₹${n2(C.costKg)}`, '/kg CBG · planning estimate','economics'],['Margin after costs',`₹${n2(C.marginKg)}`,'/kg · after annualised capital','economics'],['Feedstock coverage',coverage==null?'Unquantified':`${n1(coverage)}×`,'after reserve · 1× meets recipe','feed'],['Plant water',`${n0(N.waterM3Day)}`,'m³/day · farm irrigation separate','water'],['Power connection',`${n0(N.kva)}`,'kVA estimated load · approval pending','power'],['Funding budget',`₹${n2(C.upfrontCr)}`,'crore · before subsidy release','economics']];
    return `<section class="site-metrics" aria-label="Site economics and utility needs">${cells.map(([label,value,note,go])=>`<button data-goto="${go}" class="metric-card"><span>${label}</span><b>${value}</b><small>${note}</small></button>`).join('')}</section>`;
  }

  function aiCtaHTML() {
    const hit = researchCached(pt, I.tpd);
    const busy = isRunning(pt, I.tpd);
    if (hit && !busy) {
      const si = hit.result?.score_inputs;
      return `<div class="ai-cta done"><div><b>AI research and cited estimates</b><small>${esc(new Date(hit.searched_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))} · ${hit.sources?.length || 0} sources${si ? ` · cash crops: ${esc(si.competing_cash_crops || '–')}` : ' · review sources before using'}</small></div><button class="chip" data-goto="ai">View</button><button class="chip" data-ai>Run again</button></div>`;
    }
    return `<div class="ai-cta ${busy ? 'busy' : ''}"><div><b>${busy ? 'AI research running…' : 'AI research · run when needed'}</b><small>${busy ? 'Searching government and news sources, 1–2 minutes.' : 'Estimates are already filled. Unlock research, then click Run to research this pin; validated cited parameters update calculations. API charges apply.'}</small></div>${aiErr?`<p class="err">${esc(aiErr)}</p>`:researchStatus()?`<p class="hint">${esc(researchStatus())}</p>`:''}${busy ? '<span class="spinner sm"></span>' : `<button class="btn-primary" data-ai>✦ Run</button>`}</div>`;
  }

  function mapCtlHTML(N) {
    const r = I.radius, la = landAcres(live.land, r);
    const counts = {}; for (const f of lastPts) counts[f.properties.group] = (counts[f.properties.group] || 0) + 1;
    const cover = estimates?.procurement.selected.coverage;
    return `<div class="mapctl">
      <div class="mc-h"><b>On the map</b><span class="seg">${RADII.map(x => `<button class="${x === r ? 'on' : ''}" data-rad="${x}">${x} km</button>`).join('')}</span></div>
      <div class="mc-land">
        <button class="lg ${view.land ? 'on' : ''}" data-land><i style="background:${LAND_STYLE.farm.hex}"></i>Farmland <b>${la ? n0(la.farm) : '…'}</b> ac</button>
        <button class="lg ${view.land ? 'on' : ''}" data-land><i style="background:${LAND_STYLE.open.hex}"></i>Grass, scrub, fallow <b>${la ? n0(la.open) : '…'}</b> ac</button>
      </div>
      ${la ? `<p class="hint">Within ${r} km: Napier needs <b>${n0(N.acres)} acres</b>, ${n1(N.acres / la.farm * 100)}% of the farmland. ${cover != null ? `Water/competition-adjusted supply after reserve covers procurement need ${n1(cover)}×; ownership and farmer availability remain unconfirmed.` : ''}</p>` : ''}
      <div class="mc-pts">${Object.entries(GROUPS).map(([g, m]) => `<button class="lg ${view.groups.has(g) ? 'on' : ''}" data-grp="${g}"><i class="dot" style="background:${m.hex}"></i>${m.label} <b>${counts[g] || 0}</b></button>`).join('')}</div>
      ${wellsStrip()}
    </div>`;
  }

  function wellsStrip() {
    const w = lastPts.filter(f => f.properties.group === 'water' && f.properties.depth != null)
      .sort((a, b) => (a.properties.stale - b.properties.stale) || a.properties.d - b.properties.d).slice(0, 4);
    if (!w.length) return live.gw ? `<p class="hint">No groundwater well with a usable reading inside ${I.radius} km.</p>` : '';
    return `<div class="wells">${w.map(f => { const p = f.properties; return `<span class="well ${p.stale ? 'stale' : ''}" style="--c:${p.stale ? '#9aa0a6' : depthColor(p.depth)}"><b>${p.depth.toFixed(1)} m</b><small>${esc(p.name.replace(/_\d+$/, ''))} · ${p.d.toFixed(1)} km · ${fmtDate(p.date, true)}</small></span>`; }).join('')}</div>
      <p class="hint">Water table depth at monitoring wells: <span style="color:#1967d2">≤5 m</span> · <span style="color:#4285f4">≤10 m</span> · <span style="color:#f9ab00">≤20 m</span> · <span style="color:#d93025">deeper</span>; grey = reading over 2 months old.</p>`;
  }

  function verifyHTML(D) {
    return `<ul class="checklist">${D.verify.map(v => `<li class="${v.bad ? 'bad' : ''}">${esc(v.text)}</li>`).join('')}</ul>`;
  }

  function feedHTML(N) {
    return `<details><summary>Optional Napier assumptions</summary><div class="inputs">
        ${inp('tpd', 'Plant size, TPD CBG', I.tpd, 1, 1, 100)}
        <p class="hint">Napier contributes ${I.napierShare}% of gas output. Edit all shares in Feedstock mix.</p>
        ${inp('napierYield', 'Napier yield, t/acre/yr', I.napierYield, 5, 20, 250)}
        ${inp('napierRatio', 'Napier t per TPD', I.napierRatio, 1, 10, 40)}
      </div>
      </details><div class="need">
        <div><b>${n0(N.tDay)} t/day</b><small>Napier needed</small></div>
        <div><b>${n0(N.tYr)} t/yr</b><small>${I.days} operating days</small></div>
        <div><b>${n0(N.acres)} acres</b><small>incl. ${I.loss}% storage loss</small></div>
        <div><b>${N.trucks}/day</b><small>10 t tractor loads</small></div>
      </div>
      ${N.otherTpd > 0 ? `<p class="hint">The remaining ${n1(N.otherTpd)} TPD from other feedstocks would need about ${n0(N.otherTpd * 10 * I.days)} t/yr of paddy straw, or ${n0(N.otherTpd * 25 * I.days)} t/yr of press mud, or ${n0(N.otherTpd * 50 * I.days)} t/yr of cattle dung.</p>` : ''}
      <h4>Land within ${I.radius} km <span class="muted">change the radius above</span></h4>
      ${landHTML(N)}`;
  }

  function moneyHTML(N) {
    return `<p>Scenario revenue ≈ ₹${n1(N.priceKg)}/kg CBG at ₹${n0(I.priceMmbtu)}/mmBtu → <b>₹${n1(N.revenueCr)} cr/yr</b> at ${I.tpd} TPD and ${I.days} days (gas only; excludes FOM/LFOM sales).</p>
      <div class="inputs">
        ${inp('days', 'Operating days', I.days, 5, 200, 365)}
        ${inp('loss', 'Storage loss, %', I.loss, 1, 0, 40)}
        ${inp('setbackKm', 'Village setback, km', I.setbackKm, 0.1, 0, 5)}
        ${inp('priceMmbtu', 'CBG price, ₹/mmBtu', I.priceMmbtu, 10, 500, 4000)}
        ${inp('kwhPerKg', 'Power, kWh per kg', I.kwhPerKg, 0.05, 0.2, 3)}
        ${inp('tariff', 'Tariff, ₹/kWh', I.tariff, 0.5, 1, 15)}
        ${inp('waterPerTpd', 'Water, m³/day per TPD', I.waterPerTpd, 1, 1, 50)}
        ${inp('conv.40', 'Cropland convertible, %', I.conv[40], 1, 0, 100)}
        ${inp('conv.30', 'Grassland convertible, %', I.conv[30], 5, 0, 100)}
        ${inp('conv.20', 'Shrubland convertible, %', I.conv[20], 5, 0, 100)}
        ${inp('conv.60', 'Bare/sparse convertible, %', I.conv[60], 5, 0, 100)}
      </div>
      <div class="row-btns"><button class="chip" data-reset>Reset to defaults</button></div>
      <p class="hint">Potential Napier land = cropland × convertible % (farmers willing to switch or lease) + grassland, shrubland and bare land × their %. Power ≈ 0.9 kWh/kg and water ≈ 10 m³/day per TPD are general values until the EPC mass balance is in. Price ₹/kg uses 1 kg CBG ≈ 0.0524 mmBtu.</p>`;
  }

  let lastPts = [];
  function updateMap() {
    setFocusView({ land:view.land,groups:[...view.groups] });
    const fingerprint=[live.industries,live.utilities,industryFilter.category,industryFilter.role,live.land,live.gw,live.osm,I.radius,JSON.stringify(I.farmParcels),JSON.stringify(I.plantParcel)];
    if(mapFingerprint&&fingerprint.every((v,i)=>v===mapFingerprint[i]))return;mapFingerprint=fingerprint;
    const fit = !fitDone; fitDone = true;
    showFocus(pt, I.radius, { industries:{records:currentIndustryRows(live,pt,I.radius).filter(r=>(industryFilter.category==='all'||r.profile.category===industryFilter.category)&&(industryFilter.role==='all'||r.profile.role===industryFilter.role))},utilities:live.utilities,land: live.land, gw: live.gw, osm: {...live.osm,industries:[]},farms:I.farmParcels,plantParcel:I.plantParcel }, { fit }).then(f => {
      if (el._token !== token || !f) return;
      const changed = f.length !== lastPts.length;
      lastPts = f;
      if (changed) { const box = el.querySelector('.mapctl'); if (box) box.outerHTML = mapCtlHTML(needs(I)); }
    });
    setFocusView({ land: view.land, groups: [...view.groups] });
  }


  function inp(key, label, val, step, min, max) {
    return `<label class="inp"><span>${label}</span><input type="number" data-k="${key}" value="${val}" step="${step}" min="${min}" max="${max}"></label>`;
  }

  function landHTML(N) {
    let status=live.land?`<p class="hint">Observed land source: ${esc(live.land.source)} · imagery ${esc(live.land.year||'2021')} · ${live.land.stale?'cached last-good data':'source checked'} ${esc(live.land.checked_at||'this session')}. Class statistics identify cover, not legal parcel boundaries.</p>`:`<p class="hint">${live.err.land?'Land observations could not be refreshed; the catchment calculation below uses conservative, labelled priors.':'Loading annual land statistics; a conservative catchment estimate is already calculated.'}</p>`;
    if(live.err.land||live.land?.providerFailures?.length)status+=`<details><summary>Land-source diagnostics and retry</summary><p>${esc(live.err.land||(live.land.providerFailures||[]).join('; '))}</p><button class="chip" data-retry-land>Retry land sources</button></details>`;
    return status+procurementHTML(estimates,I);
  }

  function setbackHTML() {
    const out = [];
    const sb = I.setbackKm;
    if (live.osm) {
      const v = live.osm.villages[0];
      out.push(v ? `<p>${badge(null, v.d >= sb ? 'Centre outside buffer; verify edge' : 'Potential conflict')} Nearest settlement on OpenStreetMap: <b>${esc(v.name)}</b> (${esc(v.kind)}) at ${fmtKm(v.d)}; rule ≥ ${sb} km.</p>`
        : `<p>${badge(null, 'Check')} No mapped village found within ${6} km on OpenStreetMap. Verify on the ground.</p>`);
      const res = live.osm.residential[0];
      if (res) out.push(`<p class="hint">Nearest mapped residential area: ${fmtKm(res.d)}.</p>`);
    } else if (live.err.osm) out.push(`<p class="muted">OpenStreetMap busy (${esc(live.err.osm)}). <button class="link" data-retry-osm>Retry</button></p>`);
    else out.push(spin('Checking villages and settlements (OpenStreetMap)…'));
    if (live.land && Number.isFinite(live.land.near1500Builtup)) {
      const bu = toAcres(live.land.near1500Builtup);
      out.push(`<p>${badge(bu < 10 ? true : bu < 40 ? null : false, bu < 10 ? 'Low' : bu < 40 ? 'Some' : 'High')} Built-up land within 1.5 km (satellite): <b>${n0(bu)} acres</b>.</p>`);
    }
    out.push(`<p class="hint">Setback rule used: ${sb} km from a village (user setting). OSM village points are village centres; habitations can extend further, so confirm on the ground.</p>`);
    return out.join('');
  }

  function powerHTML() {
    const P=estimates.power,R=estimates.records,gov=live.utilities,osm=live.osm;
    const lead=P.lead,diag=osmDiagnostics(osm,'power');
    const assets=[...(osm?.substations||[]),...(osm?.lines||[])].filter(x=>Number.isFinite(x.d)).sort((a,b)=>a.d-b.d).slice(0,12);
    const state=live.place?.state||'Location jurisdiction pending';
    return '<article class="power-plan '+(P.status==='unknown'?'unresolved':'')+'"><h4>'+(lead?'Mapped '+lead.voltageKv+' kV connection lead':I.powerConfirmed?'User-confirmed connection scenario':'Connection evidence unresolved')+'</h4><p>'+esc(P.note)+'</p>'+
      (lead?'<p><b>'+esc(lead.name)+'</b> · '+n1(lead.d)+' km straight-line · jurisdiction '+esc(lead.jurisdiction)+'</p>'+(lead.sourceUrl?'<a href="'+esc(lead.sourceUrl)+'" target="_blank" rel="noopener noreferrer">View utility source</a>':''):'<p>Plant jurisdiction: '+esc(state)+'. Missing or failed map records are not proof of unavailable electricity.</p>')+
      '<div class="power-facts"><div><span>Budget route '+(lead?'allowance':'scenario')+'</span><b>'+n1(I.connectionKm)+' km</b><small>'+n1(R.connectionKm.low)+'–'+n1(R.connectionKm.high)+' km planning band</small></div><div><span>Connection capital</span><b>₹'+n1(P.capitalLakh)+' lakh</b><small>Line, transformer and protection allowance</small></div></div>'+
      '<p class="hint">Feeder headroom, route rights, bay availability, sanction and reinforcement costs remain unconfirmed. A line near a factory is a utility lead, not a right to tap private supply.</p></article>'+
      (P.crossBorder.length?'<details><summary>'+P.crossBorder.length+' nearby cross-border leads · excluded from automatic connection selection</summary>'+P.crossBorder.map(x=>'<p><b>'+esc(x.name)+'</b> · '+x.voltageKv+' kV · '+n1(x.d)+' km · '+esc(x.state)+'. Separate DISCOM and route approval needed.</p>').join('')+'</details>':'')+
      (P.unknownVoltageCount?'<p class="hint">'+P.unknownVoltageCount+' mapped assets have no eligible 11/33 kV tag. Their voltage is not inferred.</p>':'')+
      '<details><summary>Mapped assets and source coverage</summary><p class="hint">Assets below may be outside the plant jurisdiction or unsuitable voltage. The selected lead above alone informs automatic route sizing.</p>'+assets.map(x=>'<p><b>'+esc(x.name||x.kind||'Power asset')+'</b> · '+esc(kvLabel(x.voltage))+' · '+n1(x.d)+' km<br><small>'+esc(x.operator||x.source||'OpenStreetMap')+'</small></p>').join('')+
      (diag.issue?'<p class="validation">OSM power source: '+esc(diag.state)+'. '+esc(diag.detail)+'</p>':'')+
      (live.err.osm?'<p class="validation">OSM lookup unavailable: '+esc(live.err.osm)+'</p>':'')+
      (gov?gov.sources.map(s=>'<p class="hint">'+esc(s.id)+' · '+esc(s.status)+' · '+s.records+' records'+(s.error?' · '+esc(s.error):'')+'</p>').join(''):'<p class="hint">Government utility lookup '+(live.err.utilities?'unavailable':'pending')+'.</p>')+'</details>'+
      '<details><summary>Energy requirement and tariff basis</summary><p>Whole-plant consumption is a planning benchmark of '+I.kwhPerKg+' kWh/kg CBG (typical model range 0.65–1.2). EPC technology, feed preparation, pumps and compression change the actual load. '+I.tariff+' ₹/kWh and '+I.demandChargeKvaMonth+' ₹/kVA/month are '+(R.tariff.manual?'scenario overrides':'unquoted planning rates')+', not a sanctioned bill.</p><p><a href="https://www.tgerc.telangana.gov.in/tariffschdule.php" target="_blank" rel="noopener noreferrer">Telangana official tariff schedules</a> · <a href="https://aperc.gov.in/page/Tariff_Orders" target="_blank" rel="noopener noreferrer">AP official tariff orders</a></p><p class="hint">Check the applicable category, voltage, kWh/kVAh billing, time-of-day rates, fuel adjustments and duty. No subsidy is assumed.</p></details>';
  }

  function waterHTML(N) {
    const out = [`<p>Plant process water ≈ <b>${n0(N.waterM3Day)} m³/day</b> (general value, ${I.waterPerTpd} m³ per TPD).</p>`];
    if (live.rain) {
      const R=live.rain,need=waterPlan(I,R).irrigationMm; // Sum dry-month deficits and include irrigation efficiency.
      out.push(`<p>Rainfall ${esc(R.years)}: <b>${n0(R.mean)} mm/yr</b> (range ${n0(R.min)}–${n0(R.max)}); reference evapotranspiration ≈ ${n0(R.et0)} mm/yr.
        Gross Napier irrigation (monthly balance) ≈ <b>${n0(need)} mm/yr</b> ≈ ${n0(need * 4.0469)} m³ per acre per year, so ${n0(need * 4.0469 * N.acres / 1e6 * 1000)} thousand m³/yr for ${n0(N.acres)} acres.</p>
        <div class="bars12">${R.monthly.map((m, i) => `<i style="height:${Math.min(100, m / 3)}%" title="${'JFMAMJJASOND'[i]}: ${n0(m)} mm"></i>`).join('')}</div>`);
    } else if (live.err.rain) out.push(`<p class="muted">Rainfall unavailable: ${esc(live.err.rain)}</p>`);
    else out.push(spin('Fetching 10 years of rainfall (Open-Meteo)…'));
    if (live.soil) out.push(`<p>Soil (SoilGrids modelled pH, 0–5 cm): <b>${esc(live.soil.texture)}</b>; clay ${Number.isFinite(live.soil.clay)?n0(live.soil.clay)+'%':'not fetched'}, sand ${Number.isFinite(live.soil.sand)?n0(live.soil.sand)+'%':'not fetched'}, pH ${Number.isFinite(live.soil.phh2o)?n1(live.soil.phh2o):'not covered'}.</p>`);
    else if (live.err.soil) out.push(`<p class="muted">Soil data not available here (${esc(live.err.soil)}).</p>`);
    else out.push(live.err.soil?`<p class="validation">Soil source unavailable: ${esc(live.err.soil)}. Unknown soil is not scored as fertile.</p>`:spin('Fetching spatial soil pH (ISRIC WCS)…'));
    if (live.osm?.water?.length) out.push(`<p>Nearest mapped water: ${live.osm.water.slice(0, 3).map(w => `${esc(w.name)} (${esc(w.kind)}, ${fmtKm(w.d)})`).join(' · ')}</p>`);
    out.push(gwHTML());
    return out.join('');
  }

  function gwHTML() {
    if (live.err.gw) return `<p class="muted">Groundwater levels unavailable (${esc(live.err.gw)}).</p>`;
    if (!live.gw) return spin('Reading groundwater: CGWB wells, state telemetry piezometers, mandal category…');
    const N = needs(I), out = [gwCatHTML(live.gw.category, N)];
    if(live.gw.errors?.length)out.push(`<p class="validation">Partial source coverage: ${esc(live.gw.errors.join('; '))}</p>`);
    const best = nearestGW(live.gw);
    const st = live.gw.stations.filter(s => s.latest || s.qc).filter(s => s.d <= I.radius).slice(0, 10);
    if (best) {
      const dd = dryDepth(best), tr = best.trend30;
      out.push(`<div class="gwbest" style="--c:${depthColor(dd)}">
        <div class="gb-h">Best reading · <b>${esc(best.name)}</b> <span class="tag">${esc(SRC_LABEL[best.source] || best.source)}</span> <span class="muted">${fmtKm(best.d)}</span></div>
        <div class="gb-main"><b style="color:${depthColor(best.latest.depth)}">${n1(best.latest.depth)} m</b><span>below ground on ${fmtDate(best.latest.t)} <small>(${ageTxt(best.age_days)})</small>${tr != null ? `<br><small class="${tr > 0.3 ? 'down' : tr < -0.3 ? 'up' : ''}">${tr > 0.3 ? `▼ fell ${n1(tr)} m` : tr < -0.3 ? `▲ rose ${n1(-tr)} m` : '≈ steady'} over 30 days</small>` : ''}</span>${spark(best.monthly)}</div>
        <div class="gb-range">${best.deepest
          ? `Dry season <b>${n1(best.deepest.depth)} m</b> · wet season <b>${n1(best.shallowest.depth)} m</b> <small>(${best.monthly?.length || 0} months of readings)</small>`
          : best.dry_est != null ? `Dry season ≈ <b>${n1(best.dry_est)} m</b> <small>(estimated: today + the ${n1(live.gw.seasonal_swing_m)} m typical seasonal drop at ${live.gw.seasonal_swing_n} nearby wells with a year of readings)</small>`
          : '<small>Single reading: no seasonal range.</small>'} ${badge(dd <= 15 ? true : dd <= 30 ? null : false, dd <= 15 ? 'Shallow' : dd <= 30 ? 'Moderate' : 'Deep')}</div>
        ${best.last_year ? `<div class="gb-range">Same time last year: <b>${n1(best.last_year.depth)} m</b> <small class="${best.latest.depth - best.last_year.depth > 0.3 ? 'down' : ''}">(${best.latest.depth >= best.last_year.depth ? `${n1(best.latest.depth - best.last_year.depth)} m deeper now` : `${n1(best.last_year.depth - best.latest.depth)} m shallower now`})</small></div>` : ''}
        <div class="gb-range"><small>${esc(best.well_type || '')}${best.tehsil ? ` · ${esc(best.tehsil)} mandal` : ''}${best.agency ? ` · ${esc(best.agency)}` : ''}</small></div>
      </div>`);
    const yoy = live.gw.stations.filter(s => s.latest && !s.qc && s.last_year && s.age_days <= 30 && s.d <= I.radius).map(s => s.latest.depth - s.last_year.depth);
    if (yoy.length >= 3) {
      const m = [...yoy].sort((a, b) => a - b)[Math.floor(yoy.length / 2)], deeper = yoy.filter(x => x > 0.3).length;
      out.push(`<p>Across ${yoy.length} wells within ${I.radius} km the water table is ${m >= 0 ? `<b>${n1(m)} m deeper</b>` : `<b>${n1(-m)} m shallower</b>`} than this time last year (median); ${deeper} of ${yoy.length} are more than 0.3 m deeper.</p>`);
    }
    } else out.push(`<p class="muted">No groundwater station with a usable reading within ${live.gw.radius_km} km.</p>`);
    if (st.length) out.push(`<table class="cmp mini gwt"><thead><tr><th>Station</th><th>km</th><th>Now, m</th><th>Date</th><th title="▼ deeper (falling water table), ▲ shallower; over 30 days, or against the same date last year (1 y)">Change</th></tr></thead><tbody>
      ${st.map(s => s.latest ? `<tr class="${s === best ? 'sel' : ''} ${s.age_days > 120 || s.qc ? 'stale' : ''}" title="${esc(s.qc || (s.shallowest ? `Range ${n1(s.shallowest.depth)}–${n1(s.deepest.depth)} m over ${s.monthly?.length || 0} months` : ''))}"><th>${esc(s.name)}<small> ${esc(SRC_LABEL[s.source] || s.source)}${s.qc ? ' · ⚠ noisy' : ''}</small></th><td>${n1(s.d)}</td><td><b style="color:${depthColor(s.latest.depth)}">${n1(s.latest.depth)}</b></td><td>${fmtDate(s.latest.t, true)}</td><td>${chg(s)}</td></tr>`
        : `<tr class="stale"><th>${esc(s.name)}<small> ${esc(SRC_LABEL[s.source] || s.source)} · ⚠ ${esc(s.qc)}</small></th><td>${n1(s.d)}</td><td colspan="3">readings rejected</td></tr>`).join('')}</tbody></table>`);
    out.push(`<p class="hint">Depth to water at government monitoring wells within ${I.radius} km: ${(live.gw.sources || []).map(s => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a>`).join(' · ')}. Telemetry readings are cleaned (spikes and sign errors removed; “now” is the median of the last 3 days). The highlighted station is selected by distance and age. It feeds a regional screening estimate with a distance/age allowance; it does not establish measured water level, bore depth or supply at this pin. Monitoring-well depth is not borewell yield: confirm with a test bore.</p>`);
    return out.join('');
  }

  function gwCatHTML(c, N) {
    const ds = c?.district_summary;
    const distTxt = ds ? `${esc(ds.district)} district: ${ds.safe} of ${ds.units} units safe${ds.semi_critical ? `, ${ds.semi_critical} semi-critical` : ''}${ds.critical ? `, ${ds.critical} critical` : ''}${ds.over_exploited ? `, ${ds.over_exploited} over-exploited` : ''}${ds.saline ? `, ${ds.saline} saline` : ''}; ${n1(ds.stage_pct)}% extracted district-wide.` : '';
    if (!c?.category) return `<div class="gwcat" style="--c:#9aa0a6"><p><b>Mandal groundwater category unavailable</b> (the CGWB assessment server did not answer). ${distTxt}</p>${ds ? `<p class="hint">Confirm the mandal's category with the state Ground Water Department. <a class="src" href="${esc(ds.source_url)}" target="_blank" rel="noopener">${esc(ds.source)} ↗</a></p>` : ''}</div>`;
    const k = String(c.category).toLowerCase().replace(/\s+/g, '-');
    const color = { safe: '#188038', 'semi-critical': '#f9ab00', critical: '#e8710a', 'over-exploited': '#d93025', saline: '#8e24aa' }[k] || '#5f6368';
    const unused = (c.available_ham ?? 0) - (c.draft_ham ?? 0);
    const plantHam = N.waterM3Day * I.days / 1e4;
    const irrHam=live.rain?waterPlan(I,live.rain).irrigationYr/1e4:null; // m³ → hectare-metres, using the same monthly balance.
    return `<div class="gwcat" style="--c:${color}">
      <div class="gc-h"><span class="gc-badge">${esc(c.category)}</span><span>${c.from_district ? `<b>Every unit in ${esc(c.district)} district</b> is safe, so this mandal is too` : `<b>${esc(c.unit)}</b> mandal, ${esc(c.district)}`} · CGWB ${c.year} assessment</span></div>
      <div class="gc-bar" title="Stage of extraction: draft ÷ available. Safe ≤70%, semi-critical ≤90%, critical ≤100%, over-exploited >100%"><i style="width:${Math.min(100, c.stage_pct || 0)}%"></i><s style="left:70%"></s><s style="left:90%"></s></div>
      <div class="gc-n"><span><b>${n1(c.stage_pct)}%</b> of available groundwater is extracted${c.from_district ? ' (district)' : ''}</span><span class="muted">70% · 90% · 100%</span></div>
      ${ds && !c.from_district ? `<p class="hint">${distTxt}</p>` : ''}
      ${unused > 0 ? `<p>Assessment resource minus reported extraction (not allocatable supply) in the ${c.from_district?'district':'mandal'} ≈ <b>${n0(unused)} ham/yr</b>. The plant's ${n0(N.waterM3Day)} m³/day is ≈ ${n1(plantHam)} ham/yr (<b>${n1(plantHam / unused * 100)}%</b>).${irrHam != null ? ` Estimated farm irrigation totals ${n0(irrHam)} ham/yr across the agricultural radius. This spans multiple assessment areas and is not subtracted from one mandal's resource or treated as an abstraction entitlement.` : ''}</p>` : ''}
      <p class="hint">1 ham = 10,000 m³. Industrial groundwater use needs a no-objection certificate (CGWA 2020 guidelines, or the state authority under WALTA in AP and Telangana): confirm eligibility, permissions and abstraction conditions with the competent authority for this site. <a class="src" href="${esc(c.source_url)}" target="_blank" rel="noopener">${esc(c.source)} ↗</a></p>
    </div>`;
  }

  function context() {
    const out = [], N = needs(I);
    if (live.place) out.push(`Place: ${live.place.display}`);
    out.push(`Plant ${I.tpd} TPD CBG; Napier need ${n0(N.tDay)} t/day, ${n0(N.acres)} acres`);
    if (live.land) out.push('Land cover within 25 km (acres): ' + Object.entries(live.land.byRadius[25] || {}).map(([c, v]) => `${WC_CLASSES[c]?.[0] || c} ${n0(toAcres(v))}`).join(', '));
    const g = nearestGW(live.gw); if (g) out.push(`Best groundwater station: ${g.name} (${SRC_LABEL[g.source] || g.source}), ${g.d} km, ${g.latest.depth} m on ${g.latest.t.slice(0, 10)}${g.deepest ? `, dry-season ${g.deepest.depth} m` : ''}`);
    const c = live.gw?.category; if (c) out.push(`CGWB ${c.year} groundwater category: ${c.unit} (${c.district}) ${c.category}, stage of extraction ${c.stage_pct}%. Already known: do not research the category again.`);
    if (live.osm) {
      out.push('OSM substations: ' + (live.osm.substations.slice(0, 6).map(s => `${s.name} ${kvLabel(s.voltage)} ${n1(s.d)} km`).join('; ') || 'none within 25 km'));
      out.push('OSM industries: ' + (live.osm.industries.filter(x => x.kind !== 'other').slice(0, 10).map(s => `${s.name} (${s.kind}) ${n1(s.d)} km`).join('; ') || 'none classified'));
    }
    if(live.industries)out.push('Government industry leads (not confirmed supply): '+currentIndustryRows(live,pt,I.radius).filter(r=>r.point).slice(0,8).map(r=>r.name+' ('+r.profile.label+', '+r.statusKind+', '+r.distanceKm.toFixed(1)+' km; '+r.sourceUrl+')').join('; '));
    const ref = (app.raw.sources?.features || []).map(f => ({ p: f.properties, d: km(pt, f.geometry.coordinates) })).filter(x => x.d <= 60).sort((a, b) => a.d - b.d).slice(0, 10);
    if (ref.length) out.push('Researched reference points: ' + ref.map(x => `${x.p.name} (${x.p.kind}${x.p.capacity ? `, ${x.p.capacity}` : ''}) ${x.d.toFixed(0)} km`).join('; '));
    return out.join('\n');
  }

  function sourcesHTML() {
    const res = (app.raw.sources?.features || []).filter(f => ['sugar_mill', 'palm_mill', 'distillery', 'dairy'].includes(f.properties.kind))
      .map(f => ({ f, d: km(pt, f.geometry.coordinates) })).filter(x => x.d <= 100).sort((a, b) => a.d - b.d).slice(0, 10);
    const est = p => {
      const cap = parseFloat(String(p.capacity || '').replace(/,/g, ''));
      if (!cap || /closed|not (operating|functioning)/i.test(p.status || '')) return '';
      if (p.kind === 'sugar_mill') return ` · press mud ≈ ${n0(cap * 150 * 0.035)} t/season at rated capacity`;
      if (p.kind === 'palm_mill') return ` · POME ≈ ${n0(cap * 20 * 300 * 0.65)} m³/yr at rated capacity`;
      return '';
    };
    let html = `<div class="list tight">${res.map(({ f, d }) => { const p = f.properties; return `<div class="li"><span class="dot" style="background:${SRC_COL[p.kind] || '#8d6e63'}"></span><span class="li-t"><b>${esc(p.name)}</b><small>${esc(p.kind.replace('_', ' '))} · ${esc(p.status || '')}${p.capacity ? ' · ' + esc(p.capacity) : ''}${est(p)}</small></span><span class="li-d">${fmtKm(d)}</span></div>`; }).join('') || '<p class="muted">No researched mills within 100 km.</p>'}</div>`;
    html += '<p class="hint">The shared reference layer is a curated list, not a complete MSME census. Industry categories identify leads; available residue quantities are not inferred from a company name.</p>';
    if (live.osm) {
      const status=osmDiagnostics(live.osm,'industry');
      const ind = live.osm.industries.slice(0, 20);
      const other = live.osm.industries.filter(x => x.kind === 'other').length;
      html += `${status.issue?'<p class="validation">'+(status.state==='stale'?'Industry refresh failed; showing last successful records.':status.state==='limited'?'Industry lookup used a smaller radius.':'Industry lookup unavailable; the list is incomplete.')+'</p>'+ (status.detail?'<details><summary>Industry source diagnostics</summary><p class="hint">'+esc(status.detail)+'</p></details>':''):''}<p class="hint">OpenStreetMap, search radius ${status.radiusKm||50} km: ${live.osm.industryCount??live.osm.industries.length} mapped industrial features; ${live.osm.industries.length} returned${live.osm.industryTruncated?' (nearest 60 limit)':''}, ${other} unclassified. Showing up to 20 below.</p>
        <div class="list tight">${ind.map(x => `<div class="li"><span class="dot" style="background:#795548"></span><span class="li-t"><b>${esc(x.name)}</b><small>${esc(x.kind)} · ${esc(x.why)}</small></span><span class="li-d">${fmtKm(x.d)}</span></div>`).join('')}</div>`;
    } else if (!live.err.osm) html += spin('Searching nearby industries (OpenStreetMap)…');
    else html += '<p class="validation">Industry map lookup unavailable; reference points above are retained.</p>';

    return html;
  }

  function industryPanel(){return (live.err.industries?'<p class="validation">Industry pipeline unavailable; previous leads retained. '+esc(live.err.industries)+'</p>':'')+(live.industries?industryHTML(live.industries,currentIndustryRows(live,pt,I.radius),industryFilter):'<p class="hint">Loading government industry connectors…</p>');}

  // ---- events ----
  const setPath=(path,value)=>{const keys=path.split('.');let o=I;for(const k of keys.slice(0,-1)){if(!o[k]||typeof o[k]!=='object')o[k]={};o=o[k];}o[keys.at(-1)]=value;};
  const changeInput=e=>{
    const t=e.target,k=t.dataset.k;if(!k)return;
    let v=t.type==='checkbox'?t.checked:t.hasAttribute('data-months')?t.value.split(',').map(Number).filter(x=>Number.isInteger(x)&&x>=1&&x<=12):t.type==='number'?Number(t.value):t.value;
    if(t.type==='number'&&(!Number.isFinite(v)||t.value===''))return;
    if(t.type==='number'){const min=t.min===''?0:+t.min,max=t.max===''?1e9:+t.max;v=Math.max(min,Math.min(max,v));}
    progress.calculating();paintProgress();
    setPath(k,v);I.manualOverrides={...I.manualOverrides,[k]:true};I=normaliseInputs(I);setDraft(pt,I,null);
    clearTimeout(renderTimer);renderTimer=setTimeout(render,t.type==='checkbox'||t.tagName==='SELECT'?0:250);
  };
  el.oninput=changeInput;
  el.onchange=e=>{if(e.target.hasAttribute('data-industry-category')){industryFilter.category=e.target.value;render();return;}if(e.target.hasAttribute('data-industry-role')){industryFilter.role=e.target.value;render();return;}if(e.target.hasAttribute('data-land-mode')){landView.mode=e.target.value;landView.selected=null;render();return;}if(e.target.dataset.k)changeInput(e);};
  el.addEventListener('toggle', e => {
    const d = e.target.closest?.('details[data-sec]'); if (!d) return;
    d.open ? open.add(d.dataset.sec) : open.delete(d.dataset.sec);
    store.set('feasOpen', [...open]);
    if(d.dataset.sec==='workbench'){if(d.open)scheduleWorkbench();else{clearTimeout(workbenchTimer);workbenchEpoch++;}}
  }, true);
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || b.dataset.act) return;
    if(renderTimer&&(b.hasAttribute('data-save-scenario')||b.hasAttribute('data-export-report')))render();
    if (b.hasAttribute('data-save-scenario')) {if(persistScenario(opts.siteId,I,el._scenario?.snapshot)){refreshUserSites();toast('Scenario saved in this browser');}else toast('Scenario could not be saved');}
    else if(b.dataset.applyScenario){const row=workbenchRows?.find(r=>r.id===b.dataset.applyScenario);if(!row)return;I=normaliseInputs(structuredClone(row.inputs));render();toast(`Applied ${row.tpd} TPD / ${row.mode}; save explicitly to keep it.`);}
    else if(b.hasAttribute('data-export-scenarios')){if(!workbenchRows)return;const rows=workbenchRows.map(({inputs,warnings,resetQuotes,...r})=>({...r,warnings:warnings.join('; '),resetQuotes:resetQuotes.join('; ')}));downloadCSV('cbg-capacity-delivery-scenarios.csv',toCSV(rows,Object.keys(rows[0])));}
    else if (b.hasAttribute('data-export-report')) exportReport();
    else if(b.hasAttribute('data-plant-boundary'))el.querySelector('[data-plant-file]').click();
    else if (b.hasAttribute('data-fit-site')) {showFocus(pt,I.radius,{...live,farms:I.farmParcels,plantParcel:I.plantParcel},{fit:true});}
    else if (b.hasAttribute('data-suggest-mix')) {const result=suggestMix(I);if(result.feasible){I.mix=result.mix;I=normaliseInputs(I);render();}toast(result.reason,6000);}
    else if (b.hasAttribute('data-add-farm')) {const name=prompt('Farm name');if(!name)return;const ll=prompt('Farm coordinates: latitude, longitude');if(!ll)return;const [lat,lon]=ll.split(',').map(Number);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<5||lat>38||lon<66||lon>99)return toast('Enter valid India coordinates');const acres=Number(prompt('Farm acres'));if(!(acres>0))return;I.farmParcels.push({name,lat,lon,acres,irrigableAcres:0});render();}
    else if (b.hasAttribute('data-import-farms')) el.querySelector('[data-farms-file]').click();
    else if (b.dataset.removeFarm!=null) {I.farmParcels.splice(+b.dataset.removeFarm,1);render();}
    else if (b.dataset.farmGw!=null) {const index=+b.dataset.farmGw,p=I.farmParcels[index];farmResults[index]='Loading…';render();load('groundwater',[+p.lon,+p.lat],{signal}).then(g=>{if(!isActive())return;const well=nearestGW(g);farmResults[index]=well?`${well.latest.depth.toFixed(1)} m below ground at ${well.name}, ${well.d.toFixed(1)} km away, dated ${well.latest.t.slice(0,10)}. Farm yield not established.`:'No usable monitoring well found.';render();}).catch(e=>{if(isActive()){farmResults[index]=e.message;render();}});}
    else if (b.dataset.rad) { landView.selected=null; I.radius = +b.dataset.rad; setDraft(pt,I,el._scenario?.snapshot); fitDone = false; render(); }
    else if(b.hasAttribute('data-land-explorer')){landView.enabled=!landView.enabled;landView.selected=null;render();}
    else if(b.dataset.breakdown){
      selectedView='evidence';applyAnalysisView(el,selectedView);
      const proof=el.querySelector('details[data-score-proof]');if(proof){proof.open=true;el.querySelectorAll('[data-score-part]').forEach(n=>n.classList.toggle('highlighted',n.dataset.scorePart===b.dataset.breakdown));jumpToAnalysis('score');}
    }
    else if (b.dataset.goto) {jumpToAnalysis(b.dataset.goto);}
    else if (b.hasAttribute('data-land')) { view.land = !view.land; render(); }
    else if (b.dataset.grp) { const g = b.dataset.grp; view.groups.has(g) ? view.groups.delete(g) : view.groups.add(g); render(); }
    else if (b.hasAttribute('data-auto-reset')) {I.manualOverrides={};I.estimationVersion='reset';render();}
    else if (b.hasAttribute('data-reset')) { I = normaliseInputs(); render(); }
    else if (b.hasAttribute('data-retry-land')) {delete live.err.land;done('land',tracked('land',()=>landStats(pt,{radii:RADII,signal,force:true})));render();}
    else if (b.hasAttribute('data-industry-map')) {view.groups.add('industry');render();}
    else if (b.hasAttribute('data-industry-refresh')) {loadIndustries(true);loadUtilities(true);}
    else if (b.hasAttribute('data-industry-export')) {const rows=currentIndustryRows(live,pt,I.radius).map(r=>({name:r.name,category:r.profile.label,role:r.profile.role,lat:r.point?.[1],lon:r.point?.[0],distance_km:r.distanceKm,status:r.status,activity:r.activity,potential_residues:r.profile.residues,source:r.sourceUrl,source_date:r.sourceDate,location_precision:r.locationPrecision}));downloadCSV('industry-leads.csv',toCSV(rows,['name','category','role','lat','lon','distance_km','status','activity','potential_residues','source','source_date','location_precision']));}
    else if (b.hasAttribute('data-retry-osm')) { delete live.err.osm; render(); loadOsm(true); }
    else if (b.hasAttribute('data-ai')) { open.add('ai'); runResearch(pt, I.tpd, live.place, context(), (e = '') => { aiErr = e; if (isActive()) render(); },signal); }
  };

  function navigateAnalysis(e){if(!isActive())return;selectedView=viewFor(e.detail?.section||'overview');applyAnalysisView(el,selectedView);}
  document.addEventListener('analysis-navigate',navigateAnalysis);
  function paintProgress(){if(!isActive())return;const host=el.querySelector('[data-analysis-progress]');if(host){const expanded=host.querySelector?.('details')?.open;host.innerHTML=progressHTML(progress.snapshot());if(expanded){const d=host.querySelector('details');if(d)d.open=true;}}}
  function tracked(kind,work){return siteJob(async()=>{progress.start(kind);paintProgress();try{const value=await work();progress.calculating();progress.settle(kind,sourceState(value));paintProgress();return value;}catch(e){if(e.name!=='AbortError'){progress.calculating();progress.settle(kind,'unavailable');paintProgress();}throw e;}},signal);}
  // ---- live data ----
  const done = (k, p) => p.then(v => { if(!isActive())return;live[k] = v; render(); }).catch(e => { if(!isActive())return;live.err[k] = e.message || String(e); render(); });
  // One bounded server query reports partial failures; retry is user-controlled.
  const loadOsm = (force=false) => tracked('osm',()=>osmAround(pt,{signal,force})).then(v=>{if(!isActive())return;rawOsm=v;live.osm=mergeUtilities(v,live.utilities);delete live.err.osm;render();}).catch(e=>{if(isActive()){live.err.osm=e.message;render();}});
  const loadIndustries=(force=false)=>{if(industryBusy)return;industryBusy=true;const epoch=++industryEpoch;return tracked('industries',()=>industryData('industries',pt,{radius:50,state:live.place?.state||'',district:live.place?.district||'',signal,force})).then(d=>{if(isActive()&&epoch===industryEpoch){live.industries={...d,origin:'live'};delete live.err.industries;render();}}).catch(e=>{if(isActive()&&epoch===industryEpoch){live.err.industries=e.message;render();}}).finally(()=>{industryBusy=false;});};
  const loadUtilities=(force=false)=>{if(utilitiesBusy)return;utilitiesBusy=true;return tracked('utilities',()=>industryData('industry-utilities',pt,{radius:50,signal,force})).then(d=>{if(isActive()){live.utilities=d;live.osm=mergeUtilities(rawOsm,d);render();}}).catch(e=>{if(isActive()){live.err.utilities=e.message;render();}}).finally(()=>{utilitiesBusy=false;});};
  function exportReport(){
    const report={site:{lat:pt[1],lon:pt[0]},...el._scenario,generatedAt:new Date().toISOString(),notice:'Screening assessment. Unknown inputs are not approvals. GA residual capacity is informational only.'};
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));a.download='cbg-site-assessment.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  el.addEventListener('change',async e=>{if(e.target.hasAttribute('data-plant-file')){try{const file=e.target.files[0];if(!file)return;if(file.size>2e6)throw new Error('Boundary exceeds 2 MB');const j=JSON.parse(await file.text()),g=j.geometry||j.features?.[0]?.geometry||j;if(g.type!=='Polygon'||!g.coordinates?.[0]?.every(c=>c.length>=2&&c.every(Number.isFinite)&&Math.abs(c[0])<=180&&Math.abs(c[1])<=90))throw new Error('Import a WGS84 GeoJSON Polygon');I.plantParcel=g;render();}catch(err){toast(err.message,5000);}return;}if(!e.target.hasAttribute('data-farms-file'))return;try{const file=e.target.files[0];if(!file)return;if(file.size>2e6)throw new Error('Farm import exceeds 2 MB');const parcels=parseFarmRecords(JSON.parse(await file.text()));I=normaliseInputs({...I,farmParcels:[...I.farmParcels,...parcels]});render();toast(`Imported ${parcels.length} farm parcels; verify area and irrigation.`);}catch(err){toast(err.message,5000);}});
  document.addEventListener('research-provider-changed',render);
  document.addEventListener('research-unlocked',render);
  function estimateFarms(){
    if(!live.gw&&!live.err.gw)return;
    for(const p of I.farmParcels){
      const key=`${p.lon},${p.lat}`;if(farmQueries.has(key))continue;farmQueries.add(key);
      const apply=(g,label)=>{if(!isActive())return;const index=I.farmParcels.findIndex(f=>`${f.lon},${f.lat}`===key);if(index<0)return;
        const current=I.farmParcels[index],G=groundwaterEstimate(g);
        if(!I.manualOverrides?.[`farmParcels.${index}.waterLevelM`])current.waterLevelM=G.depth;
        if(!I.manualOverrides?.[`farmParcels.${index}.boreYieldLpm`])current.boreYieldLpm=100;
        if(!I.manualOverrides?.[`farmParcels.${index}.irrigableAcres`]&&!current.irrigableAcres)current.irrigableAcres=Math.round(current.acres*.65);
        current.waterEstimate={...G,scope:label};farmResults[index]=`${label}: estimated level ${G.depth} m (${G.low}–${G.high}), ${G.n} wells. Irrigable area and 100 L/min discharge are untested planning scenarios.`;
      };
      apply({stations:(live.gw?.stations||[]).filter(s=>Number.isFinite(s.lon)&&Number.isFinite(s.lat)).map(s=>({...s,d:km([+p.lon,+p.lat],[s.lon,s.lat])}))},'Regional fallback at farm coordinates');
      if((live.gw?.stations||[]).filter(s=>s.latest&&!s.qc&&Number.isFinite(s.lon)&&Number.isFinite(s.lat)&&km([+p.lon,+p.lat],[s.lon,s.lat])<20).length>=3)continue;
      siteJob(()=>load('groundwater',[+p.lon,+p.lat],{signal}),signal).then(g=>{apply(g,'Farm-coordinate monitoring estimate');if(isActive())render();}).catch(e=>{if(isActive()){const index=I.farmParcels.findIndex(f=>`${f.lon},${f.lat}`===key);if(index>=0)farmResults[index]+=` Lookup unavailable: ${e.message}`;render();}});
    }
  }
  function downloadCSV(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
  function scheduleWorkbench(){
    if(!open.has('workbench')||!isActive())return;
    clearTimeout(workbenchTimer);const epoch=++workbenchEpoch;
    workbenchTimer=setTimeout(async()=>{
      try{const {buildScenarioRows,scenarioSummaries}=await import('./scenario-workbench.js');if(!isActive()||epoch!==workbenchEpoch)return;
        const rows=await buildScenarioRows(structuredClone(I),{...live},{...opts.analysis},researchCached(pt,I.tpd),{signal,current:()=>isActive()&&epoch===workbenchEpoch});
        if(!rows||!isActive()||epoch!==workbenchEpoch)return;workbenchRows=rows;
        const box=el.querySelector('[data-workbench]');if(box)box.innerHTML=scenarioTable(rows);
        if(el._scenario?.snapshot)el._scenario.snapshot.scenarios={assessedAt:new Date().toISOString(),model:estimates.version,rows:scenarioSummaries(rows)};
      }catch(e){if(isActive()&&epoch===workbenchEpoch){const box=el.querySelector('[data-workbench]');if(box)box.innerHTML=`<p class="err">${esc(e.message)}</p>`;}}
    },200);
  }
  function scheduleRoutes(){
    if(!estimates||signal.aborted)return;
    const gas=opts.analysis?.cng?.f?.geometry?.coordinates;
    const destinations=[...(gas?[{id:'gas-cng',at:gas}]:[]),...estimates.procurement.zones.map(z=>({id:z.id,at:z.at}))].slice(0,24);
    const key=JSON.stringify(destinations);if(key===routeKey)return;routeKey=key;
    tracked('routes',async()=>{const r=await fetch('api/routes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({origin:pt,destinations}),signal});const d=await r.json();if(!r.ok)throw new Error(d.error||'Route matrix unavailable');return d;}).then(d=>{if(isActive()&&routeKey===key){live.routes=d;render();}}).catch(e=>{if(isActive()){live.err.routes=e.message;render();}});
  }
  function scheduleAI(){clearTimeout(aiTimer); /* Paid research requires an explicit Run click. */}
  fetch('api/research-session',{signal}).then(r=>r.json()).then(d=>{if(d.unlocked&&isActive())document.dispatchEvent(new CustomEvent('research-unlocked',{detail:true}));}).catch(()=>{});

  render();
  industrySnapshot({signal}).then(d=>{if(isActive()&&live.industries?.origin!=='live'){live.industries=d;render();}}).catch(()=>{});
  tracked('place',()=>load('place',pt,{signal})).then(p => {
    if(!isActive())return;
    live.place = p;
    loadIndustries();
    const g = opts.reanalyse && gaFromPlace(p, pt);
    if (g && el._token === token) Object.assign(opts, opts.reanalyse(g.code, g.how, p,I.ownPlantId));
    render();
  }).catch(e => { if(isActive()){live.err.place = e.message || String(e); loadIndustries();render();} });
  loadUtilities();
  loadOsm();
  done('land',tracked('land',()=>landStats(pt,{radii:RADII,signal})));
  done('gw',tracked('gw',()=>load('groundwater',pt,{signal})));
  done('rain',tracked('rain',()=>rainfall(pt,{signal})));
  done('soil',tracked('soil',()=>soil(pt,{signal})));
}

export const SRC_COL = { sugar_mill: '#a142f4', palm_mill: '#e8710a', distillery: '#c5221f', dairy: '#1e8e3e', substation: '#f9ab00', irrigation: '#12b5cb' };
