/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Tools: saved candidate sites, import, export, measure, compare, context menu, help.
import { app, $, esc, copy, toast, gdir, gstreet } from './app.js';
import {toCSV} from './lib/csv.js';
import {savedAssessment,comparisonStatus,importSiteRecords,commonBasis,DELIVERY_SCOPE} from './saved-assessments.js';
import { store } from './lib/store.js';
import { km, fmtKm, fmtLL, fmtM, fmtAcres, lineLength, ringMetrics } from './lib/geo.js';
import { analyse } from './analysis.js';
import { prepareFeatures, applyFilters, addDataLayer, removeDataLayer, setMeasure, addRing, setVisible, clearRings, setOpportunity } from './mapcore.js';
import { getDraft } from './site-state.js';
import { economics, needs } from './engine.js';
import { closePanel, showPoint, showFeature } from './panel.js';
import { ROUTE_NAMES } from './sitescore.js';
import { moneyBand, scoreBand } from './ui/score-band.js';

/** Cancel a pending map long-press and hide the context menu (pin drag). */
export let cancelMapLongPress = () => {};

const PATH_LABEL = { ...ROUTE_NAMES, interim: 'Interim cascade → injection' };
const pathLabel = mode => PATH_LABEL[mode] || mode || '–';
const fmtNum = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-IN', { maximumFractionDigits: d }) : '–');
const scoreDelta = (score, best) => (Number.isFinite(score) && Number.isFinite(best) ? (score === best ? 'lead' : `${score - best > 0 ? '+' : ''}${score - best}`) : '–');

export const changed = () => document.dispatchEvent(new CustomEvent('data-changed'));

// ---------- saved candidate sites ----------
const siteFeature = s => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  properties: { id: s.id, name: s.name, label: s.name, user: true, status: 'Saved by you', precision: 'Placed on the map', notes: s.notes || '', inputs: s.inputs, snapshot:s.snapshot, liveSnapshots:s.liveSnapshots, _layer: 'sites' },
});
function syncSites() {
  const saved = store.get('userSites', []);
  app.raw.sites.features = saved.map(siteFeature); // No bundled or forced sites.
  prepareFeatures('sites'); applyFilters('sites'); changed();
}
export const refreshUserSites=syncSites;
export function loadUserSites() { syncSites(); }
export function addUserSite([lon, lat], name) {
  const list = store.get('userSites', []);
  const draft=getDraft([lon,lat]);
  const s = { id: 'user-' + crypto.randomUUID(), name, lon: +lon.toFixed(6), lat: +lat.toFixed(6), inputs:draft?.inputs, snapshot:draft?.snapshot, liveSnapshots:draft?.liveSnapshots||undefined, updatedAt:new Date().toISOString() };
  list.push(s); if(!store.set('userSites', list)){toast('Browser storage is full; site was not saved.',5000);return null;} syncSites();
  toast(`Saved "${name}". It's in the compare table.`);
  return app.raw.sites.features.find(f => f.properties.id === s.id);
}
export function renameUserSite(id, name) {
  const list = store.get('userSites', []); const s = list.find(x => x.id === id); if (!s) return null;
  s.name=name;if(!store.set('userSites',list)){toast('Rename could not be stored in this browser.',5000);return null;}syncSites();
  return app.raw.sites.features.find(f => f.properties.id === id);
}
export function removeUserSite(id) {if(!store.set('userSites',store.get('userSites',[]).filter(x=>x.id!==id))){toast('Removal could not be stored in this browser.',5000);return false;}syncSites();return true;}

// Saved sites travel between browsers/devices as a GeoJSON file (until cloud sync exists).
export function exportSavedSites() {
  const list = store.get('userSites', []);
  const fc = { type: 'FeatureCollection', features: list.map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { saved_site: true, id: s.id, name: s.name, notes: s.notes || '', inputs:s.inputs, snapshot:s.snapshot, liveSnapshots:s.liveSnapshots, updatedAt:s.updatedAt } })) };
  download('cbg-saved-sites.geojson', JSON.stringify(fc, null, 1), 'application/geo+json');
  toast(`Exported ${list.length} saved sites`);
}
function importSavedSites(fc) {
 const list=store.get('userSites',[]),result=importSiteRecords(fc,list);
 if(!store.set('userSites',[...list,...result.sites]))throw new Error('Browser storage is full; no sites imported. Export a backup before clearing cached data.');
 syncSites();toast(`Imported ${result.sites.length} saved sites${result.skipped?`; skipped ${result.skipped} duplicates/invalid rows`:''}`);
}

// ---------- import ----------
const PALETTE = ['#e8710a', '#c5221f', '#129eaf', '#9334e6', '#b06000', '#1e8e3e', '#d01884', '#5f6368'];

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  const sep = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map(s => s.trim());
  return { head, rows: rows.filter(r => r.some(Boolean)) };
}

function csvToGeoJSON(text) {
  const { head, rows } = parseCSV(text);
  const find = re => head.findIndex(h => re.test(h));
  const li = find(/^(lat|latitude|y|plant_lat|cluster_lat)$/i), gi = find(/^(lon|lng|long|longitude|x|plant_lng|cluster_lng)$/i);
  if (li < 0 || gi < 0) throw new Error('CSV needs latitude and longitude columns (lat/latitude and lon/lng/longitude).');
  return {
    type: 'FeatureCollection', features: rows.filter(r => !isNaN(parseFloat(r[li])) && !isNaN(parseFloat(r[gi]))).map((r, i) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [parseFloat(r[gi]), parseFloat(r[li])] },
      properties: Object.fromEntries(head.map((h, j) => [h, r[j]]).filter(([h]) => h)),
    })),
  };
}

function registerUserLayer({ id, label, color, geojson }, persist = true) {
  geojson.features.forEach((f, i) => { f.properties = f.properties || {}; f.properties.id ??= `${id}-${i}`; });
  const p0 = geojson.features[0]?.properties || {};
  const keys = Object.keys(p0).filter(k => !k.startsWith('_'));
  const nameKey = keys.find(k => /^(name|title|label|plant_name|station|site)$/i.test(k)) || keys.find(k => /name/i.test(k)) || keys[0];
  geojson.features.forEach(f => { f.properties.name ??= f.properties[nameKey] ?? f.properties.id; });
  const g = geojson.features[0]?.geometry?.type || 'Point';
  app.cfg[id] = {
    id, label, group: 'My data', color, visible: true, user: true, kind: `Imported · ${label}`,
    geom: /Polygon/.test(g) ? 'fill' : /Line/.test(g) ? 'line' : 'point',
    render: /Polygon/.test(g) ? 'fill' : /Line/.test(g) ? 'line' : 'circle',
    labelField: 'name', labelMinzoom: 11, search: ['name', ...keys.slice(0, 6)],
    facets: keys.filter(k => { const u = new Set(geojson.features.map(f => f.properties[k])); return u.size > 1 && u.size <= 12; }).slice(0, 3).map(k => ({ field: k, label: k })),
  };
  app.raw[id] = geojson; app.visible[id] = true;
  if (!app.order.includes(id)) app.order.push(id);
  prepareFeatures(id); applyFilters(id);
  if (app.map.isStyleLoaded()) addDataLayer(id);
  if (persist) {
    const list = store.get('userLayers', []).filter(l => l.id !== id);
    list.push({ id, label, color, geojson });
    if (!store.set('userLayers', list)) toast('Layer added for this visit. It is too big to keep in the browser.', 4000);
  }
  changed();
}
export function loadUserLayers() { for (const l of store.get('userLayers', [])) try { registerUserLayer(l, false); } catch (e) { console.warn(e); } }
export function removeUserLayer(id) {
  removeDataLayer(id); delete app.cfg[id]; delete app.raw[id]; delete app.view[id];
  app.order = app.order.filter(x => x !== id);
  store.set('userLayers', store.get('userLayers', []).filter(l => l.id !== id)); changed();
}

async function importFiles(files) {
  for (const file of files) {
    try {
      const text = await file.text();
      const gj = /\.csv$|\.tsv$|\.txt$/i.test(file.name) ? csvToGeoJSON(text) : JSON.parse(text);
      const fc = gj.type === 'FeatureCollection' ? gj : gj.type === 'Feature' ? { type: 'FeatureCollection', features: [gj] } : null;
      if (!fc || !fc.features.length) throw new Error('No features found.');
      if (fc.features.every(f => f.properties?.saved_site && f.geometry?.type === 'Point')) { importSavedSites(fc); continue; }
      const label = file.name.replace(/\.[^.]+$/, '');
      const id = 'u-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30);
      registerUserLayer({ id, label, color: PALETTE[app.order.filter(x => x.startsWith('u-')).length % PALETTE.length], geojson: fc });
      toast(`Imported ${fc.features.length} features from ${file.name}`);
    } catch (e) { toast(`${file.name}: ${e.message}`, 5000); }
  }
}

// ---------- export ----------
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function visibleFeatures() {
  return app.order.filter(id => app.visible[id]).flatMap(id => app.view[id].features.map(f => ({ id, f })));
}
function exportVisible(fmt) {
  const items = visibleFeatures();
  if (fmt === 'geojson') {
    const fc = { type: 'FeatureCollection', features: items.map(({ id, f }) => ({ ...f, properties: { layer: app.cfg[id].label, ...strip(f.properties) } })) };
    download('cbg-atlas-visible.geojson', JSON.stringify(fc), 'application/geo+json');
  } else {
    const rows = items.filter(x => x.f.geometry.type === 'Point').map(({ id, f }) => ({ layer: app.cfg[id].label, latitude: f.geometry.coordinates[1], longitude: f.geometry.coordinates[0], ...strip(f.properties) }));
    const cols = [...new Set(rows.flatMap(Object.keys))];
    download('cbg-atlas-visible.csv', toCSV(rows, cols), 'text/csv');
  }
  toast(`Exported ${items.length} features`);
}
const strip = p => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith('_')));

// ---------- compare ----------
function compareRows() {
  const rows = app.raw.sites.features.map(f => {
    const a=analyse(f.geometry.coordinates,f.properties.ga_code||f.properties.snapshot?.gaContext?.code,undefined,f.properties.inputs?.ownPlantId);
    const saved=savedAssessment(f.properties);
    const distance=(v,d=1)=>Number.isFinite(v)?+v.toFixed(d):null;
    const offtakePath = pathLabel(saved.bestRoute || saved.deliveryMode);
    return {
      f,a,saved,row:{
        full_site_score:saved.score,equity_npv_cr:saved.equityNpvCr,equity_irr_pct:saved.equityIrr==null?null:+(saved.equityIrr*100).toFixed(1),min_dscr_p90:saved.minDscrP90==null?null:+saved.minDscrP90.toFixed(2),investment_decision:saved.investmentDecision,score_range:saved.scoreRange?.join('–')||'',decision:saved.decision,evidence:saved.confidence,assessment_status:saved.status,model:saved.model,observed_sources:`${saved.observed}/4`,plant_tpd:saved.inputs?.tpd??null,cost_kg:saved.costKg,margin_kg:saved.marginKg,downside_margin_kg:saved.downsideMargin,dscr:saved.dscr,upfront_cr:saved.upfrontCr,feed_coverage:saved.feedCoverage,assessed_at:saved.assessedAt,investigate:saved.investigate,evidence_index:saved.evidenceIndex,unresolved_range:saved.unresolvedRange?.join('–')||'',cash_kg:saved.cashKg,financing_kg:saved.financingKg,capital_kg:saved.capitalKg,working_capital_cr:saved.workingCapitalCr,delivery_mode:saved.deliveryMode,best_route:saved.bestRoute||'',best_route_margin_kg:saved.bestRouteMarginKg,offtake_path:offtakePath,top_blocker:saved.topBlocker||'',economics_score:saved.partScores.economics??null,offtake_score:saved.partScores.offtake??null,feedstock_score:saved.partScores.feedstock??null,water_score:saved.partScores.water??null,power_score:saved.partScores.power??null,cascade_km:saved.inputs?.roadKm??null,cascade_outlets:saved.inputs?.cascadePlan?.outletsUsed??null,cascade_vehicles:saved.inputs?.cascadePlan?.vehicles??null,trunk_pipe_km:saved.inputs?.pipelineOptions?.trunk?.km??(saved.inputs?.pipelineTarget!=='cgd'?saved.inputs?.pipelineKm:null)??null,cgd_pipe_km:saved.inputs?.pipelineOptions?.cgd?.km??null,
        site: f.properties.label || f.properties.name, name: f.properties.name, latitude: f.geometry.coordinates[1], longitude: f.geometry.coordinates[0],
        score: a.score, tapoff_km: distance(a.tapoff.d,2), tapoff: a.tapoff.f?.properties.name, cgs_km: distance(a.cgs.d), cgs: a.cgs.f?.properties.name,
        nearest_cng_km: distance(a.cng.d), cng_25km: a.n25, cng_50km: a.cng50, ga: a.ga?.code, ga_residual_tpd: a.ga?.residual_tpd,
        plants_75km: a.plants75.length, plants_75km_tpd: +a.plants75Tpd.toFixed(1),
      },
    };
  });
  // Default decision sort: base margin, then site score (absolute scores alone compress above ~75).
  return rows.sort((x, y) => {
    const am = x.saved.marginKg, bm = y.saved.marginKg;
    if (Number.isFinite(am) || Number.isFinite(bm)) return (bm ?? -Infinity) - (am ?? -Infinity);
    return (y.saved.score ?? -Infinity) - (x.saved.score ?? -Infinity);
  });
}
function decisionTableHTML(rows, cohort) {
  const bestScore = Math.max(...rows.filter(r => r.saved.rankable && Number.isFinite(r.saved.score)).map(r => r.saved.score), -Infinity);
  const bestMargin = Math.max(...rows.filter(r => r.saved.rankable && Number.isFinite(r.saved.marginKg)).map(r => r.saved.marginKg), -Infinity);
  return `<div class="tbl-wrap"><table class="cmp decision-shortlist"><thead><tr>
      <th>Rank</th><th>Site</th><th>Score</th><th>vs lead</th><th>Offtake path</th><th>Base margin</th><th>Downside</th><th>Top blocker</th>
    </tr></thead><tbody>${rows.map((r, i) => {
    const lead = cohort.canRank && r.saved.rankable && Number.isFinite(r.saved.marginKg) && r.saved.marginKg === bestMargin;
    const scoreLead = cohort.canRank && r.saved.rankable && Number.isFinite(r.saved.score) && r.saved.score === bestScore;
    const band = scoreBand(r.saved.score);
    const mBand = moneyBand(r.saved.marginKg);
    return `<tr class="${lead ? 'selected-row' : ''}">
      <td><b>${i + 1}</b></td>
      <td><button class="link" data-cmp="${i}">${esc(r.row.site)}</button></td>
      <td class="${scoreLead ? 'best' : ''}" style="color:${band.text}">${fmtNum(r.saved.score, 0)}${band.label !== '—' ? ` <small>${esc(band.label)}</small>` : ''}</td>
      <td>${esc(scoreDelta(r.saved.score, Number.isFinite(bestScore) ? bestScore : null))}</td>
      <td>${esc(r.row.offtake_path)}</td>
      <td class="${lead ? 'best' : ''}" style="color:${mBand.text}">${fmtNum(r.saved.marginKg)}${mBand.word && mBand.word !== '—' ? ` <small>${esc(mBand.word)}</small>` : ''}</td>
      <td class="${Number.isFinite(r.saved.downsideMargin) && r.saved.downsideMargin < 0 ? 'neg' : ''}">${fmtNum(r.saved.downsideMargin)}</td>
      <td><small>${esc(r.saved.topBlocker || 'None flagged')}</small></td>
    </tr>`;
  }).join('')}</tbody></table></div>
  <p class="hint">Ranked by base margin, then score. Colours: Strong / Good / Watch / Problem. When scores sit in a narrow band above 70, use margin, offtake path and the top blocker — not a 2–3 point score gap.</p>`;
}
function showCompare() {
  const rows=compareRows(),cohort=comparisonStatus(rows.map(r=>r.saved));
  const best = (k, hi) => { const v = rows.filter(r=>r.saved.rankable).map(r => r.row[k]).filter(x => typeof x === 'number' && Number.isFinite(x)); return hi ? Math.max(...v) : Math.min(...v); };
  const metrics = [
    ['Equity NPV @12%, ₹ Cr','equity_npv_cr',true],['Equity IRR, %','equity_irr_pct',true],['P90 minimum DSCR','min_dscr_p90',true],['Investment case','investment_decision',null],['Site score /100 (saved assessment)','full_site_score',true],['Score planning range','score_range',null],['Cost & margin /100','economics_score',true],['Gas offtake & route access /100','offtake_score',true],['Feedstock & land /100','feedstock_score',true],['Plant water /100','water_score',true],['Power access /100','power_score',true],['Best route (score basis)','best_route',null],['Best-route margin, ₹/kg','best_route_margin_kg',true],['Assessment status','assessment_status',null],['Model version','model',null],['Observed source groups','observed_sources',null],['Plant size, TPD','plant_tpd',null], ['Cost, ₹/kg', 'cost_kg', false], ['Margin, ₹/kg', 'margin_kg', true], ['Downside margin, ₹/kg','downside_margin_kg',true],['Cash operating cost, ₹/kg','cash_kg',false],['Financing (seasonal stock), ₹/kg','financing_kg',false],['Annualised capital, ₹/kg','capital_kg',false],['Working capital, ₹cr','working_capital_cr',null],['Delivery route','delivery_mode',null],['Cascade: volume-weighted road km','cascade_km',false],['Cascade: outlets needed','cascade_outlets',null],['Cascade: vehicles','cascade_vehicles',false],['Trunk spur route, km','trunk_pipe_km',false],['CGD spur route, km','cgd_pipe_km',false],['DSCR','dscr',true],['Worth investigating?','investigate',null],['Evidence index /100','evidence_index',null],['Score range from unresolved inputs','unresolved_range',null],['Gross funding, ₹cr','upfront_cr',false],['Feedstock coverage','feed_coverage',null],['Decision','decision',null], ['Evidence','evidence',null], ['Assessed at','assessed_at',null], ['Current gas access /100', 'score', true], ['To GAIL tap-off, km', 'tapoff_km', false], ['To city gate station, km', 'cgs_km', false],
    ['Nearest operational CNG, km', 'nearest_cng_km', false], ['Operational CNG ≤ 25 km', 'cng_25km', true], ['Operational CNG ≤ 50 km', 'cng_50km', true],
    ['GA residual intake, TPD (caps CGD routes)', 'ga_residual_tpd', null], ['Registered plants ≤ 75 km', 'plants_75km', false], ['Their capacity, TPD', 'plants_75km_tpd', false],
  ];
  if(!rows.length){modal('<h2>Compare saved sites</h2><p>No sites saved. Drop a pin and explicitly save a site in this browser.</p>');return;}
  modal(`<h2>Compare saved sites</h2><p class="hint">${esc(cohort.message)}</p>
    <h3 class="cmp-decision-h">Decision shortlist</h3>
    ${decisionTableHTML(rows, cohort)}
    <details class="cmp-full"><summary>Full comparison table</summary>
    <div class="tbl-wrap"><table class="cmp"><thead><tr><th></th>${rows.map((r, i) => `<th><button class="link" data-cmp="${i}">${esc(r.row.site)}</button></th>`).join('')}</tr></thead>
    <tbody>${metrics.map(([label, k, hi]) => { const b = hi==null?null:best(k, hi); return `<tr><th>${label}</th>${rows.map(r => `<td class="${cohort.canRank && r.saved.rankable && hi!=null && typeof r.row[k]==='number' && r.row[k] === b ? 'best' : ''}">${esc(typeof r.row[k]==='number'?r.row[k].toLocaleString('en-IN',{maximumFractionDigits:2}):r.row[k]??'–')}${k === 'ga_residual_tpd' && r.row.ga ? ` <small>(${r.row.ga})</small>` : ''}</td>`).join('')}</tr>`; }).join('')}
    <tr><th>Nearest tap-off</th>${rows.map(r => `<td><small>${esc(r.row.tapoff)}</small></td>`).join('')}</tr></tbody></table></div>
    </details>
    <p class="hint">Green highlights comparable, recent snapshots only. Cost, profit and decision come from the same saved assessment; current gas-network proximity is separate. Different scenarios, old models and missing evidence are flagged. Click a site name to rerun its live assessment, then explicitly save the updated snapshot. Saved sites remain in this browser.</p>
    <details class="cmp-basis"><summary>Recalculate on a common price and delivery route</summary>
      <div class="inputs"><label class="inp"><span>CBG price, ₹/MMBtu</span><input type="number" id="cmp-price" min="500" max="4000" step="10" value="${esc(rows.find(r=>r.saved.inputs)?.saved.inputs.priceMmbtu??'')}"></label>
      <label class="inp"><span>Delivery route</span><select id="cmp-mode"><option value="">Keep each saved route</option><option value="cascade">Cascade</option><option value="cgd">CGD network</option><option value="trunk">Trunk pipeline</option></select></label><button class="chip" id="cmp-run">Recalculate</button></div>
      <div id="cmp-basis-out"></div>
      <ul class="hint">${Object.values(DELIVERY_SCOPE).map(t=>`<li>${esc(t)}</li>`).join('')}</ul>
    </details>
    <div class="row-btns"><button class="chip" id="cmp-csv">Download CSV</button></div>`);
  $('#cmp-run').onclick=()=>{
    const price=+$('#cmp-price').value||null,mode=$('#cmp-mode').value||null,res=commonBasis(rows.map(r=>r.saved),{priceMmbtu:price,deliveryMode:mode});
    const val=v=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('en-IN',{maximumFractionDigits:2}):'–';
    const bestMargin=res.canRank?Math.max(...res.rows.filter(r=>r.ok).map(r=>r.marginKg)):null;
    $('#cmp-basis-out').innerHTML=`<p class="hint">${esc(res.message)}${res.canRank?'':' No winner is highlighted.'}</p><table class="cmp mini"><thead><tr><th></th>${rows.map(r=>`<th>${esc(r.row.site)}</th>`).join('')}</tr></thead><tbody>${[['Route','deliveryMode'],['Distance basis','routeBasis'],['Cascade road km (weighted)','roadKm'],['Pipeline route km','pipelineKm'],['Electricity, kWh/kg','kwhPerKg'],['Full cost, ₹/kg','costKg'],['Cash operating, ₹/kg','cashKg'],['Financing, ₹/kg','financingKg'],['Annualised capital, ₹/kg','capitalKg'],['Base margin, ₹/kg','marginKg'],['Downside margin, ₹/kg','downsideMargin']].map(([label,k])=>`<tr><th>${label}</th>${res.rows.map(r=>`<td class="${k==='marginKg'&&bestMargin!=null&&r.marginKg===bestMargin?'best':''}">${r.ok||k==='deliveryMode'?esc(typeof r[k]==='string'?r[k]:val(r[k])):esc(r.reason||'–')}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="hint">Recalculated from each site's saved inputs; scores are not recalculated here. Each route uses its own distance and costs: cascade the volume-weighted distance to the outlets that can absorb the output, trunk and CGD their own spur length and connection works, and compression energy for that route's delivery pressure. Sites saved with an older model reuse their saved distance; reopen and save them to update. Operator and buyer acceptance are still required.</p>`;
  };
  $('#modal-body').onclick = e => {
    const b = e.target.closest('[data-cmp]'); if (b) { closeModal(); showFeature('sites', rows[+b.dataset.cmp].f, { fly: true }); }
  };
  $('#cmp-csv').onclick = () => download('candidate-site-comparison.csv', toCSV(rows.map(r => r.row), Object.keys(rows[0].row)), 'text/csv');
}

// ---------- modal ----------
export function modal(html) { $('#modal-body').onclick = null; $('#modal-body').innerHTML = html; $('#modal').classList.add('open'); }
export function closeModal() { $('#modal').classList.remove('open'); }

// ---------- measure ----------
// mode: 'distance' (open polyline) or 'land' (parcel polygon — typically 4 corners)
export const measure = { on: false, mode: 'land', pts: [], closed: false };
function measureChipHTML() {
  const pts = measure.pts;
  if (!measure.on) return '';
  const modeBtns = `<span class="meas-modes"><button data-m="mode" data-mode="land" class="${measure.mode === 'land' ? 'on' : ''}">Land</button><button data-m="mode" data-mode="distance" class="${measure.mode === 'distance' ? 'on' : ''}">Distance</button></span>`;
  const undoDone = `<button data-m="undo">Undo</button> <button data-m="done">Done</button>`;
  if (measure.mode === 'land') {
    if (measure.closed && pts.length >= 3) {
      const M = ringMetrics([...pts, pts[0]]);
      const sides = M.sidesM.map((d, i) => `S${i + 1} ${fmtM(d)}`).join(' · ');
      return `${modeBtns}<b>${fmtAcres(M.acres)} acres</b> · ${M.hectares.toFixed(2)} ha · ${Math.round(M.areaM2).toLocaleString('en-IN')} m² · about ${fmtM(M.lengthM)} × ${fmtM(M.widthM)} · ${sides} · ${undoDone}<button data-m="clear">Clear</button>`;
    }
    const need = Math.max(0, 4 - pts.length);
    const hint = pts.length < 3
      ? `click ${need || 4} corners of the parcel`
      : pts.length === 3
        ? 'click 4th corner (or Close after 3+)'
        : 'click more corners or Close parcel';
    const closeBtn = pts.length >= 3 ? ' <button data-m="close">Close parcel</button>' : '';
    return `${modeBtns}<b>${pts.length || 0} corner${pts.length === 1 ? '' : 's'}</b> · ${hint}${closeBtn} · ${undoDone}`;
  }
  return `${modeBtns}<b>${fmtKm(lineLength(pts))}</b> straight-line · click to add points · ${undoDone}`;
}
function renderMeasure() {
  const pts = measure.pts;
  const feats = [];
  if (measure.mode === 'land' && measure.closed && pts.length >= 3) {
    const ring = [...pts, pts[0]];
    const M = ringMetrics(ring);
    feats.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
    pts.forEach((p, i) => feats.push({ type: 'Feature', properties: { label: i ? fmtM(M.sidesM[i - 1] || 0) : `${fmtAcres(M.acres)} ac` }, geometry: { type: 'Point', coordinates: p } }));
  } else {
    let run = 0;
    pts.forEach((p, i) => { if (i) run += km(pts[i - 1], p); feats.push({ type: 'Feature', properties: { label: i ? (measure.mode === 'land' ? fmtM(km(pts[i - 1], p) * 1000) : fmtKm(run)) : '1' }, geometry: { type: 'Point', coordinates: p } }); });
    if (pts.length > 1) feats.unshift({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
  }
  setMeasure({ type: 'FeatureCollection', features: feats });
  const chip = $('#measure-chip');
  if (chip) { chip.innerHTML = measureChipHTML(); chip.classList.toggle('show', measure.on); }
}
export function toggleMeasure(on = !measure.on, start, mode) {
  if (mode === 'land' || mode === 'distance') measure.mode = mode;
  measure.on = on;
  measure.closed = false;
  measure.pts = start ? [start] : on ? measure.pts : [];
  if (!on) measure.pts = [];
  app.map.getCanvas().style.cursor = on ? 'crosshair' : '';
  if (on) app.map.doubleClickZoom.disable(); else app.map.doubleClickZoom.enable();
  $('#btn-measure')?.classList.toggle('active', on);
  renderMeasure();
}
export function measureClick(pt) {
  if (measure.closed) { measure.closed = false; measure.pts = [pt]; renderMeasure(); return; }
  measure.pts.push(pt);
  if (measure.mode === 'land' && measure.pts.length === 4) measure.closed = true;
  renderMeasure();
}
function closeLandParcel() {
  if (measure.mode !== 'land' || measure.pts.length < 3) return;
  measure.closed = true;
  renderMeasure();
}

// ---------- context menu ----------
let ctxOpenedAt = 0;
function contextMenu(pt, x, y) {
  const m = $('#ctx');
  m.innerHTML = `
    <button data-c="copy"><b>${fmtLL(pt)}</b><small>Click to copy</small></button>
    <hr><button data-c="analyse">◎ Analyse this spot</button>
    <button data-c="save">＋ Save as candidate site</button>
    <button data-c="measure">📏 Measure land parcel from here</button>
    <button data-c="measure-dist">Straight-line distance from here</button>
    <button data-c="r25">◯ 25 km ring here</button>
    <button data-c="r75">◯ 75 km ring (cluster radius)</button>
    <hr><a href="${gdir(pt)}" target="_blank" rel="noopener">➜ Directions to here (Google Maps)</a>
    <a href="${gstreet(pt)}" target="_blank" rel="noopener">👁 Street View</a>
    <button data-c="center">⊕ Centre map here</button>`;
  const r = app.map.getContainer().getBoundingClientRect();
  m.style.left = Math.min(x, r.width - 260) + 'px'; m.style.top = Math.min(y, r.height - 330) + 'px';
  m.classList.add('show');
  ctxOpenedAt = Date.now();
  m.onclick = e => {
    const b = e.target.closest('[data-c],a'); if (!b) return; m.classList.remove('show');
    switch (b.dataset.c) {
      case 'copy': copy(fmtLL(pt)); break;
      case 'analyse': showPoint(pt); break;
      case 'save': { const n = prompt('Name this candidate site', 'New site'); if (n) {const f=addUserSite(pt,n);if(f)showFeature('sites',f);} break; }
      case 'measure': toggleMeasure(true, pt, 'land'); break;
      case 'measure-dist': toggleMeasure(true, pt, 'distance'); break;
      case 'r25': addRing(pt, 25); break;
      case 'r75': addRing(pt, 75, '#0b8043'); break;
      case 'center': app.map.easeTo({ center: pt }); break;
    }
  };
}

// ---------- help ----------
function showHelp() {
  modal(`<h2>CBG Siting Atlas</h2>
  <p>Gas buyers, GAIL injection points and registered CBG plants across Andhra Pradesh and Telangana, for siting CBG plants anywhere in the two states. Drop a pin anywhere, analyse it, and save it as a potential site.</p>
  <h3>Using the map</h3><ul>
    <li><b>Click empty map</b> to drop a pin and get a site analysis. Drag the pin to try nearby spots.</li>
    <li><b>Right-click</b> (or long-press) for coordinates, rings, land-parcel measure and Google Maps.</li>
    <li><b>Measure → Land</b> click four parcel corners for acres, hectares, side lengths and approximate length × width.</li>
    <li><b>While a site is open</b>, clicking nearby plants, wells or stations shows their details without replacing your pin. Minimize the left panel for a full-map radius workspace.</li>
    <li><b>Click a GAIL IP/SV</b> to see its 75 km radius and every registered plant in it.</li>
    <li><b>Layers</b> sets the base map, 3D terrain, filters and the opportunity surface.</li>
    <li><b>Import</b> or drag in a CSV (with lat/lon columns) or GeoJSON to add your own layer.</li></ul>
  <h3>Shortcuts</h3><p><kbd>/</kbd> search · <kbd>L</kbd> layers · <kbd>M</kbd> measure · <kbd>C</kbd> compare · <kbd>3</kbd> 3D terrain · <kbd>Esc</kbd> close</p>
  <h3>Data</h3><p class="hint">Station data comes from operator GIS and locators. IP/SVs and plants come from the GOBARdhan portal locator, downloaded 28 Nov 2026. Pipelines are drawn as straight lines between official valve points. Distances are straight-line, not by road. Exact precision for each point is on its card.</p>`);
}

// ---------- init ----------
export function initTools() {
  $('#btn-reset').onclick = resetPortalView;
  $('#btn-measure').onclick = () => toggleMeasure(undefined, undefined, measure.on ? measure.mode : 'land');
  $('#btn-compare').onclick = showCompare;
  $('#btn-help').onclick = showHelp;
  $('#btn-import').onclick = () => $('#file').click();
  $('#file').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };
  $('#btn-export').onclick = () => {
    modal(`<h2>Export</h2><p>Downloads what's visible now, with your filters applied.</p>
      <div class="row-btns"><button class="chip" data-x="csv">Visible points · CSV</button><button class="chip" data-x="geojson">Visible layers · GeoJSON</button></div>
      <h3>Saved sites</h3><p class="hint">Saved sites live in this browser. Export them to move them to another device, then use Import there.</p>
      <div class="row-btns"><button class="chip" data-x="sites">Saved sites · GeoJSON</button></div>`);
    $('#modal-body').onclick = e => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'sites') exportSavedSites(); else exportVisible(b.dataset.x); closeModal(); };
  };
  $('#modal-close').onclick = closeModal;
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  $('#measure-chip').addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    if (b.dataset.m === 'mode') { measure.mode = b.dataset.mode; measure.closed = false; measure.pts = []; renderMeasure(); return; }
    if (b.dataset.m === 'close') { closeLandParcel(); return; }
    if (b.dataset.m === 'clear') { measure.pts = []; measure.closed = false; renderMeasure(); return; }
    if (b.dataset.m === 'undo') {
      if (measure.closed) measure.closed = false;
      else measure.pts.pop();
      renderMeasure();
      return;
    }
    toggleMeasure(false);
  });

  // drag and drop import
  const drop = $('#drop');
  let depth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { depth++; drop.classList.add('show'); } });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop.classList.remove('show'); } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); depth = 0; drop.classList.remove('show'); if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });

  // context menu (right-click + long-press for touch / phone viewports without a second button)
  const map = app.map;
  map.on('contextmenu', e => { e.preventDefault?.(); contextMenu([e.lngLat.lng, e.lngLat.lat], e.point.x, e.point.y); });
  let pressTimer;
  const clearPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  cancelMapLongPress = () => {
    clearPress();
    document.getElementById('ctx')?.classList.remove('show');
  };
  document.addEventListener('cancel-map-long-press', cancelMapLongPress);
  const pressOnPin = (ev) => !!ev?.originalEvent?.target?.closest?.('.drop-pin, .maplibregl-marker');
  map.on('touchstart', e => {
    if (e.points.length !== 1) return;
    if (pressOnPin(e)) return;
    pressTimer = setTimeout(() => contextMenu([e.lngLat.lng, e.lngLat.lat], e.point.x, e.point.y), 600);
  });
  // Pointer long-press (mouse / pen) — same 600 ms as touch; cancel on drag.
  // Pin drags last longer than 600 ms on a slow pointer; opening the menu mid-drag
  // steals map mousemove and the drop-pin never leaves the original spot.
  map.on('mousedown', e => {
    if (e.originalEvent?.button !== 0) return;
    if (pressOnPin(e)) return;
    const start = e.point;
    clearPress();
    pressTimer = setTimeout(() => contextMenu([e.lngLat.lng, e.lngLat.lat], e.point.x, e.point.y), 600);
    const onMove = (ev) => {
      if (Math.hypot(ev.point.x - start.x, ev.point.y - start.y) > 8) {
        clearPress();
        map.off('mousemove', onMove);
        map.off('mouseup', onUp);
      }
    };
    const onUp = () => {
      clearPress();
      map.off('mousemove', onMove);
      map.off('mouseup', onUp);
    };
    map.on('mousemove', onMove);
    map.on('mouseup', onUp);
  });
  ['touchend', 'touchmove', 'movestart'].forEach(ev => map.on(ev, clearPress));
  window.addEventListener('pointermove', (ev) => {
    if (!pressTimer) return;
    if (Math.hypot(ev.movementX || 0, ev.movementY || 0) > 0) clearPress();
  });
  // Ignore the mouseup→click that ends a long-press so the menu is not instantly dismissed.
  document.addEventListener('click', e => {
    if (Date.now() - ctxOpenedAt < 450) return;
    if (!e.target.closest('#ctx')) $('#ctx').classList.remove('show');
  });
}
export { showCompare, showHelp };

export function resetPortalView(){
  closePanel();app.map.stop();clearRings();setOpportunity({type:'FeatureCollection',features:[]});
  app.facets={};app.range={};
  for(const id of app.order){applyFilters(id);setVisible(id,id==='sites');}
  setVisible('_opp',false);setVisible('_rings',true);
  if(measure.on)toggleMeasure(false);
  const q=$('#q');if(q){q.value='';q.dispatchEvent(new Event('input'));}
  app.map.dragPan.enable();app.map.scrollZoom.enable();app.map.doubleClickZoom.enable();
  changed();toast('Selection, rings and filters reset. Your saved sites are kept.');
}
