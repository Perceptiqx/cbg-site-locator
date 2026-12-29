/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {analysisProgress,progressHTML,sourceState} from './analysis-progress.js';
import {viewFor,applyAnalysisView} from './analysis-views.js';
import {analysisViewModel} from './ui/view-model.js';
import {shellTopBarHTML,tabsHTML,peekSummaryHTML,decisionHTML,ledgerHTML,moneyHTML,siteHTML,todoHTML,workingsHTML,sizesHTML,bestSizeHTML,whatIfHTML} from './ui/screens.js';
import {supplyHTML as napierSupplyHTML,insightsHTML,checksHTML,compareHTML,siteBriefHTML} from './ui/screens-pr3.js';
import {moneyWhatIf} from './ui/what-if.js';
import {saveProof,readProof} from './ui/local-proofs.js';
import {withConfirmedFactors} from './evidence-checks.js';
import {wireResponsiveShell,openSheet,raiseSheetForContent,enhanceTablesToCards} from './ui/responsive-shell.js';
import {defaultLoanStructure,evaluateLoanStructure,findPassingStructures} from './loan-structure.js';
// Feasibility section of the place card: plant size → feedstock and land need, land within
// 10/15/20/25/50 km (live satellite land cover), village setback, power, water, soil,
// nearby industries (live OSM + researched mills), revenue. Every input is editable and
// recalculates instantly; live data is fetched once per point and cached.
import { app, esc, copy } from './app.js';
import { normaliseInputs, needs, economics, supplyPlan, waterPlan, suggestMix, delivery } from './engine.js';
import { siteScenario, setDraft, persistScenario, savedLiveSnapshots } from './site-state.js';
import { getScoringModel, getRouteWeights, MODEL_85_VERSION } from './config/scoring-mode.js';
import { extractSiteLiveSnapshots, hydrateLiveFromSnapshots } from './live/site-snapshots.js';
import { evidenceHTML, supplyHTML, deliveryHTML, deliveryOverviewHTML, pinWaterHTML, farmsHTML, powerCostsHTML, economicsHTML } from './scenario-ui.js';
import { refreshUserSites } from './saved-sites.js';
import { toast } from './app.js';
import { store } from './lib/store.js';
import { km, fmtKm } from './lib/geo.js';
import { landStats, toAcres, WC_CLASSES } from './live/landcover.js';
import { osmAround, kvLabel } from './live/osm.js';
import { livestockAround } from './live/livestock.js';
import { loadSnapshot } from './live/snapshots.js';
import { censusFor } from './livestock-sites.js';
import { livestockHTML } from './livestock-ui.js';
import {osmDiagnostics} from './live/osm-diagnostics.js';
import {industryData,mergeUtilities,currentIndustryRows,industrySummary,industrySnapshot} from './live/industries.js';
import {industryHTML} from './industry-ui.js';
import { rainfall, soil, flood } from './live/env.js';
import { load, researchCached, researchReady, researchStatus } from './live.js';
import { investmentSummary } from './cashflow.js';
import { decisionBriefHTML, decisionSummaryHTML, strategyHTML, costBreakdownHTML, priceStackHTML, investmentHTML, loadTableHTML, connectionTableHTML, connectionCostDetailHTML, waterFactorsHTML, sensitivityHTML, briefMarkdown } from './summary-ui.js';
import { focusViewFromPrefs, getFocusPrefs, toggleFocusMaster } from './product-state.js';
import {evaluateSite} from './assessment.js';
import {scenarioTable} from './scenario-workbench-ui.js';
import {toCSV} from './lib/csv.js';
import {createLandExplorer,landExplorerHTML,landDetailHTML} from './land-explorer.js';
import {jumpToAnalysis,captureReadingPosition,restoreReadingPosition,siteLink} from './panel-navigation.js';
import {applyTabPreset} from './map-tab-presets.js';
import {paintDelta,getGhostPin} from './pin-compare.js';
import {syncAtlasState, parseAtlasState, pinsEqual} from './map-url-state.js';
import {setSiteRouteOverlay, stationsFromAnalysis, autoFrameSite, siteCameraMovedSinceFrame, applyRegistryVisibility, getMapMode, MAP_MODE} from './map-modes.js';
import {
  groundwaterEstimate,
  groundwaterScoreRejectReason,
  stationsUsableForGroundwaterScore,
  GW_SNAP_RADIUS_KM,
  GW_SCORE_MAX_AGE_DAYS,
} from './estimation.js';
import {parseFarmRecords} from './land-records.js';
import {procurementHTML,legacyNapierScoreHTML,landSourcesHTML,competitionHTML,lfomHTML,bookRows,napierVillagesCSV} from './procurement-ui.js';
import {napierGridForPin} from './napier-grid.js';
import {setNapierLandData,clearNapierLand,setNapierLandVisible,setFieldPlotsData} from './napier-map.js';
import {bindNapierSite,getNapierSiteToggle,setNapierSiteToggle,applyNapierLandVisibility,clearNapierSite} from './napier-visibility.js';
import {setVisible} from './mapcore.js';
import {parseFieldDataCSV,mergeFieldPlots,fieldPlotsGeoJSON} from './field-data.js';
import {napierBookFor} from './napier-book.js';
import {siteJob} from './lib/request-queue.js';
import {loadGwCategoryPack, resolvePinCategory} from './gw-category.js';
import {scoreInputsReady, moneyInputsFinal, stillLoadingLabels, hasCoreInputs, SCORE_DEADLINE_MS} from './lib/verdict-ready.js';
import { sourceFailureNote } from './lib/source-trust.js';
import {
  pendingSourceVerificationLabels,
  applySourceVerificationToAssessment,
  captureSourceSuccessReference,
} from './lib/source-score-impact.js';
import { peek as peekLiveCache } from './live.js';
import { mandalFeatureAt } from './mandal-tiles.js';
import { coverageRejectReason, OUTSIDE_MANDAL_MESSAGE } from './lib/aptg-coverage.js';
import { loadGwWellsSnapshot, gwFromSnapshot } from './lib/gw-wells-snapshot.js';
import { loadCropMix } from './crop-mix.js';
import { districtKeyFromPlace } from './lib/crop-mix-district.js';
import { provisionalSourceFailures, dataAsOfLabel } from './lib/source-trust.js';
import { dataDatesFromLive } from './build-info.js';
import {estimationHTML,automaticSection} from './estimation-ui.js';
import { gaFromPlace } from './analysis.js';
import { siteScore, decide, nearestGW, dryDepth, cleanAI, SITE_WEIGHTS, floodGate } from './sitescore.js';
import { attachObservedFlood } from './observed-flood.js';
import OBSERVED_FLOODS from '../public/data/observed_floods.json' with { type: 'json' };
import { HABITATION_SETBACK, FLOOD_MITIGATION } from './config/model-config.js';
import { showFocus, setFocusView, resetFocus, LAND_STYLE, landAcres, depthColor } from './sitemap.js';
import { researchHTML, runResearch, isRunning } from './fieldresearch.js';
const PRESS_MUD_T_PER_T_CBG = 25; // feedstock_library.json: press mud
const SUGAR_SEASON_DAYS = 150, PRESS_MUD_SHARE = 0.035; // 3.5% of cane crushed, 150-day season

export const RADII = [10, 15, 20, 25, 30, 40, 50];
export const feasInputs = () => normaliseInputs();
export { needs };
const clampRadius = km => Math.max(5, Math.min(75, Math.round(+km || 15)));

const n2 = v => Number.isFinite(v)?v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const n0 = v => Math.round(v).toLocaleString('en-IN');
const n1 = v => (Math.round(v * 10) / 10).toLocaleString('en-IN');
export const SRC_LABEL = { CGWB: 'CGWB', TGGWD: 'TG GWD telemetry', APGWD: 'AP GWD telemetry', APWRIMS: 'APWRIMS telemetry' };
const fmtDate = (t, short) => t ? new Date(String(t).slice(0, 10)).toLocaleDateString('en-IN', short ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }) : 'date unknown';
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


const TASK_MS = { place: 15000, land: 45000, gw: 12000, gwWellsSnap: 8000, rain: 30000, osm: 45000, livestock: 45000, utilities: 30000, soil: 30000, flood: 45000, industries: 30000, routes: 30000, napierGrid: 20000, gwCategory: 8000 };
const candidate = (stats, r, conv) => Object.entries(conv).reduce((s, [cls, pct]) => s + toAcres(stats.byRadius[r]?.[cls] || 0) * pct / 100, 0);

/**
 * Mounts the site analysis into `el` for point `pt`. opts.analysis: result of analyse(pt); opts.offtakeHTML: gas-offtake
 * detail; opts.reanalyse(gaCode, how, place): optional, returns { analysis, offtakeHTML } for a corrected GA.
 */
/** Last pin whose camera was auto-framed. Pin-drag remounts must not undo zoom. */
let framedPinKey = '';
function siteFrameKey(p) {
  return `${(+p[0]).toFixed(5)},${(+p[1]).toFixed(5)}`;
}

export function mountFeasibility(el, pt, opts = {}) {
  let I = siteScenario(pt,opts.siteId);
  const controller=new AbortController(), signal=controller.signal;
  const farmResults={},farmQueries=new Set();
  const landView={enabled:true,mode:'cover',selected:null,lastCounts:null};
  const landExplorer=createLandExplorer(app.map,pt,d=>{landView.selected=d;const b=el.querySelector('[data-land-detail]');if(b)b.innerHTML=landDetailHTML(d);});
  let renderTimer,aiTimer,workbenchTimer,workbenchEpoch=0,workbenchRows=null;
  let routeKey='';
  let estimates, lastA = opts.holdAssessment || null, mapFingerprint = '', autoKey = '';
  const impactPinKey = siteFrameKey(pt);
  let impactSuccessLive = opts.successLive || app._impactSuccessRef?.[impactPinKey] || null;
  const seedImpactSuccessFromCache = () => {
    let ref = impactSuccessLive;
    const place = peekLiveCache('place', pt);
    if (place) ref = captureSourceSuccessReference(ref || {}, { place }, 'place');
    const land = peekLiveCache('landcover', pt);
    if (land) ref = captureSourceSuccessReference(ref || {}, { land }, 'land');
    const gw = peekLiveCache('groundwater', pt);
    if (gw) ref = captureSourceSuccessReference(ref || {}, { gw }, 'gw');
    const osm = peekLiveCache('osm', pt);
    if (osm) ref = captureSourceSuccessReference(ref || {}, { osm }, 'osm');
    const rain = peekLiveCache('rain', pt);
    if (rain) ref = captureSourceSuccessReference(ref || {}, { rain, weather: rain }, 'rain');
    if (ref) impactSuccessLive = ref;
  };
  seedImpactSuccessFromCache();
  const noteSourceSuccess = (kind) => {
    impactSuccessLive = captureSourceSuccessReference(impactSuccessLive || {}, live, kind);
    app._impactSuccessRef = { ...(app._impactSuccessRef || {}), [impactPinKey]: impactSuccessLive };
  };
  const buildVerificationMeta = () => ({
    analysisBaseline: opts.analysisBaseline || null,
    successAnalysis: app._refreshSuccessAnalysis || null,
    siteRefreshFailed: !!(opts.siteRefreshFailed || app.siteRefreshFailed),
    successLive: impactSuccessLive,
  });
  const history=[];
  const progress=analysisProgress();
  const atlas = typeof location !== 'undefined' ? parseAtlasState(location.href) : {};
  const urlTabs = new Set(['decision', 'ledger', 'money', 'site', 'supply', 'insights', 'checks', 'compare', 'workings']);
  // Same-pin remounts (live GA / source refresh) must keep the tab the user opened.
  let selectedView = (atlas.pin && pinsEqual(atlas.pin, pt) && urlTabs.has(atlas.tab)) ? atlas.tab : 'decision';
  let vm, shocks={}, ledgerSort='lost', ledgerDetailId=null;
  let waterfallDetailId=null, compareLeft=null, compareRight=null;
  let compareSortKey='score', compareSortDir='desc';
  let loanState={ structure:null, result:null, passers:null, noneMessage:null };
  let unwireResponsive=null;
  const panelAlive=()=>el._token===token && el.isConnected;
  const isActive=()=>panelAlive() && !signal.aborted;
  let outsideMandalLocked = false;
  const industryFilter={category:'all',role:'all',sort:'km',dir:'asc'};
  /** Turn nested <details> into static blocks so Site/Workings fold depth stays ≤2. */
  const flattenFolds = html => String(html || '')
    .replace(/<details(\s[^>]*)?>/gi, '<div class="m88-unpacked"$1>')
    .replace(/<\/details>/gi, '</div>')
    .replace(/<summary(\s[^>]*)?>/gi, '<h4 class="m88-unpacked-title"$1>')
    .replace(/<\/summary>/gi, '</h4>');
  let rawOsm=null;const taskCtl=new Map(),taskEpoch={},viewScroll={};
  const live = { livestock:null, livestockCensus:null, industries:null,utilities:null,routes:null, land: null, osm: null, rain: null, soil: null, flood: null, gw: null, gwWells: null, gwWellsSnap: null, gwCategory: null, buildings: null, place: null, err: {}, openBuildings: null };
  /** @type {{ status: 'pending'|'inside'|'outside'|'unconfirmed', message?: string, error?: string }} */
  let mandalCoverage = { status: 'pending' };
  const clearOutsideSiteChrome = () => {
    try {
      clearNapierLand();
      clearNapierSite();
      setSiteRouteOverlay({ tapoff: null, stations: [], alternatives: [], substation: null, routeMode: null });
      setVisible('_rings', false);
    } catch { /* map / DOM stubs in unit tests */ }
  };
  const outside = coverageRejectReason(pt[0], pt[1]);
  if (outside) {
    clearOutsideSiteChrome();
    el.innerHTML = `<div class="m88-shell"><div class="m88-hero"><h1>${esc(outside)}</h1><p class="hint">This atlas scores CBG sites in Andhra Pradesh and Telangana only.</p></div></div>`;
    el._dispose = () => { el._token = null; };
    return;
  }
  hydrateLiveFromSnapshots(live, opts.liveSnapshots || savedLiveSnapshots(opts.siteId, pt));
  let cropMixReady = false;
  let cropMixArm = null;
  /** `__none__` = load started before district; else district manifest key. */
  let cropMixStartedKey = null;
  const cropMixDistrictKey = () => {
    if (!live.place?.district) return null;
    return districtKeyFromPlace(live.place.state, live.place.district);
  };
  const finishCropMixLoad = (t0) => {
    if (cropMixArm) clearTimeout(cropMixArm);
    cropMixArm = null;
    if (!isActive()) return;
    cropMixReady = true;
    if (typeof window !== 'undefined' && t0 != null) {
      window.__cropMixLoadMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    }
    queueRender();
  };
  const ensureCropMixLoading = () => {
    if (cropMixReady) return;
    const wantKey = cropMixDistrictKey();
    if (cropMixArm != null) {
      if (wantKey && cropMixStartedKey === '__none__') {
        cropMixStartedKey = wantKey;
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
        loadCropMix(fetch, live.place).finally(() => finishCropMixLoad(t0));
      }
      return;
    }
    if (!wantKey && cropMixStartedKey && cropMixStartedKey !== '__none__') return;
    cropMixStartedKey = wantKey || '__none__';
    cropMixArm = setTimeout(() => {
      if (!cropMixReady && isActive()) {
        cropMixReady = true;
        queueRender();
      }
    }, 45_000);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    loadCropMix(fetch, live.place).finally(() => finishCropMixLoad(t0));
  };
  let aiErr = '';
  const token = Symbol(); el._token = token;
  const onFocusPrefs = () => { applyFocusPrefs(); if (isActive()) updateMap(true); };
  const pinFrameKey = siteFrameKey(pt);
  // Same pin remount (drag re-score) keeps the user's zoom. New pin / first open frames once.
  let fitDone = framedPinKey === pinFrameKey && getMapMode() === MAP_MODE.site;
  // Radius change must reframe even if the camera already left the opening overview.
  let frameForced = false;
  const keepMovedCamera = () => !frameForced && siteCameraMovedSinceFrame();
  const markFramed = () => { fitDone = true; framedPinKey = pinFrameKey; frameForced = false; };
  const onCatchmentRadius=e=>{if(!isActive()||!(e.detail?.km>0))return;const next=clampRadius(e.detail.km);if(next===I.radius)return;landView.selected=null;I.radius=next;setDraft(pt,I,el._scenario?.snapshot);fitDone=false;framedPinKey='';frameForced=true;render();};
  el._dispose=()=>{if(cropMixArm)clearTimeout(cropMixArm);cropMixArm=null;unwireResponsive?.();unwireResponsive=null;progress.dispose();document.removeEventListener('analysis-navigate',navigateAnalysis);document.removeEventListener('focus-prefs-changed',onFocusPrefs);document.removeEventListener('catchment-radius',onCatchmentRadius);el.removeEventListener?.('pointerdown', holdPanelRender);document.removeEventListener('pointerup', releasePanelRenderSoon, true);document.removeEventListener('pointercancel', releasePointerHold, true);if(typeof window!=='undefined')window.removeEventListener('blur',releasePointerHold);if(pointerHoldTimer)clearTimeout(pointerHoldTimer);pointerHeld=false;renderPending=false;pointerHoldTimer=null;landExplorer.dispose();controller.abort();clearTimeout(renderTimer);clearTimeout(aiTimer);clearTimeout(workbenchTimer);workbenchEpoch++;el._token=null;clearNapierLand();document.removeEventListener('research-provider-changed',render);document.removeEventListener('research-unlocked',render);document.removeEventListener('scoring-model-changed',render);};
  document.addEventListener('catchment-radius',onCatchmentRadius);
  const open = new Set(store.get('feasOpen', ['verify']));open.add('land-intelligence');
  const view = { land: false, groups: new Set(['gas', 'plants', 'farms', 'grid']) };
  const applyFocusPrefs = () => {
    const fv = focusViewFromPrefs(getFocusPrefs());
    view.land = fv.land;
    view.groups = new Set(fv.groups);
  };
  applyFocusPrefs();
  let deadlinePassed = false;
  let earlyShown = false;
  let pointerHeld = false;
  let renderPending = false;
  let pointerHoldTimer = null;
  const releasePointerHold = () => {
    if (pointerHoldTimer) {
      clearTimeout(pointerHoldTimer);
      pointerHoldTimer = null;
    }
    if (!pointerHeld) return;
    pointerHeld = false;
    if (renderPending && isActive()) {
      renderPending = false;
      queueRender();
    }
  };
  const holdPanelRender = () => {
    pointerHeld = true;
    if (pointerHoldTimer) clearTimeout(pointerHoldTimer);
    // Lost pointerup (DOM swap after explore-rail / feature-card click) must not
    // leave Decision on "Checking live sources" indefinitely.
    pointerHoldTimer = setTimeout(releasePointerHold, 4000);
  };
  const releasePanelRenderSoon = () => { setTimeout(releasePointerHold, 0); };
  el.addEventListener('pointerdown', holdPanelRender);
  document.addEventListener('pointerup', releasePanelRenderSoon, true);
  document.addEventListener('pointercancel', releasePointerHold, true);
  if (typeof window !== 'undefined') window.addEventListener('blur', releasePointerHold);
  const paintOutsideMandal = () => {
    if (!panelAlive()) return;
    outsideMandalLocked = true;
    clearOutsideSiteChrome();
    const msg = mandalCoverage.message || OUTSIDE_MANDAL_MESSAGE;
    el.innerHTML = `<div class="m88-shell"><div class="m88-hero"><h1>${esc(msg)}</h1><p class="hint">This atlas scores CBG sites inside Andhra Pradesh and Telangana mandals only.</p></div></div>`;
  };
  const paintChecking = (peekVerdict = 'Checking live sources…') => {
    if (!isActive()) return;
    const checking = peekVerdict;
    const wait = '<p>Score, band and verdict appear when the score inputs are in.</p>';
    // Keep sheet chrome and every analysis tab while sources load. Entry paths
    // open Supply / Site / Compare before the score is in, and phone/tablet
    // must be able to raise the peek. Score stays hidden until score inputs are in.
    const radii = [10, 15, 20, 25, 30, 40, 50];
    const custom = Number.isFinite(I.radius) && !radii.includes(I.radius);
    const siteRadius = `<div class="m88-card m88-radius" data-feature="site-radius"><label>Catchment
    <select data-m88-radius aria-label="Catchment radius">${radii.map(r => `<option value="${r}"${r === I.radius ? ' selected' : ''}>${r} km</option>`).join('')}<option value="custom"${custom ? ' selected' : ''}>Custom</option></select></label></div>`;
    const supplyActions = `<div class="m88-actions" data-feature="supply-map-actions">
      <button type="button" class="m88-btn" data-m88-action="toggle-napier-land" data-feature="supply-napier-toggle">Napier land</button>
      <button type="button" class="m88-btn" data-fit-site data-m88-action="fit-site">Fit catchment</button>
      <button type="button" class="m88-btn" data-m88-action="map-layers">Map layers</button>
    </div>`;
    const panels = [
      ['decision', 'Decision', `<div data-feature="decision-verdict" class="m88-hero"><h1>${checking}</h1>${wait}</div>`],
      ['ledger', 'Score ledger', wait],
      ['money', 'Money', wait],
      ['site', 'Delivery & site', `${siteRadius}${wait}`],
      ['supply', 'Napier supply', `${supplyActions}${wait}`],
      ['insights', 'Insights', wait],
      ['checks', 'Checks & evidence', wait],
      ['compare', 'Compare', wait],
      ['workings', 'Show workings', wait],
    ];
    el.innerHTML = `<div class="m88-shell"><div class="m88-peek" data-feature="shell-peek" role="button" tabindex="0" aria-label="Expand analysis sheet"><div class="m88-peek-copy"><div class="m88-peek-verdict">${checking}</div><span class="m88-peek-score m88-num">—<small>/100</small></span></div></div>${tabsHTML(selectedView)}${panels.map(([id, label, body]) => `<section data-analysis-view="${id}" role="tabpanel" aria-label="${label}">${body}</section>`).join('')}</div>`;
    unwireResponsive?.();
    unwireResponsive = wireResponsiveShell(el);
    if (typeof document?.getElementById === 'function') openSheet(document.getElementById('panel'));
    applyAnalysisView(el, selectedView);
    syncAtlasState({pin:pt,tab:selectedView,route:I.deliveryMode||null,zoom:app.map?.getZoom?.()});
  };
  const paintHeldAssessment = () => {
    if (!isActive() || !lastA) return;
    const snap = progress.snapshot();
    vm = analysisViewModel(lastA, {
      place: live.place,
      live,
      progress: snap,
      history,
      workbenchRows,
      scoreReady: true,
      earlyEstimate: false,
      mandalGate: hasCoreInputs(live) ? mandalCoverage.status : 'unconfirmed',
      moneyFinal: moneyInputsFinal({ progress: snap, live }),
      stillLoading: stillLoadingLabels(snap, live),
    });
    const wait = '<p class="hint">Refreshing live sources… score above is from the last settled check.</p>';
    el.innerHTML = `<div class="m88-shell">${peekSummaryHTML(vm)}${tabsHTML(selectedView)}
      <section data-analysis-view="decision" role="tabpanel" aria-label="Decision">${decisionHTML(vm, lastA)}</section>
      <section data-analysis-view="ledger" role="tabpanel" aria-label="Score ledger">${wait}</section>
      <section data-analysis-view="money" role="tabpanel" aria-label="Money">${wait}</section>
      <section data-analysis-view="site" role="tabpanel" aria-label="Delivery & site">${wait}</section>
      <section data-analysis-view="supply" role="tabpanel" aria-label="Napier supply">${wait}</section>
      <section data-analysis-view="insights" role="tabpanel" aria-label="Insights">${wait}</section>
      <section data-analysis-view="checks" role="tabpanel" aria-label="Checks & evidence">${wait}</section>
      <section data-analysis-view="compare" role="tabpanel" aria-label="Compare">${wait}</section>
      <section data-analysis-view="workings" role="tabpanel" aria-label="Show workings">${wait}</section></div>`;
    unwireResponsive?.();
    unwireResponsive = wireResponsiveShell(el);
    if (typeof document?.getElementById === 'function') openSheet(document.getElementById('panel'));
    applyAnalysisView(el, selectedView);
    const progHost = el.querySelector('[data-analysis-progress]');
    if (progHost) progHost.innerHTML = progressHTML(snap);
  };
  const routesSettled = () => (!!live.routes || !!live.err.routes) && !['queued', 'loading'].includes(progress.snapshot().tasks.find(t => t.id === 'routes')?.state);
  // The farm zones are known once the grass grid, place and map are in. Start the road lookup then,
  // while the slower sources are still loading.
  let earlyRoutesDone = false;
  const requestRoutesEarly = () => {
    if (earlyRoutesDone || !live.napierGrid || !live.place || !live.osm) return;
    earlyRoutesDone = true;
    try {
      estimates = evaluateSite(withConfirmedFactors({ ...I, scoringModel: getScoringModel(), routeWeights: getRouteWeights() }), live, opts.analysis || {}, null).estimate;
      scheduleRoutes();
    } catch (e) { console.warn('Early road lookup skipped', e); }
  };
  const render = () => {
    if (outsideMandalLocked) {
      paintOutsideMandal();
      return;
    }
    if (!isActive()) return;
    // Live source ticks rewrite the panel HTML. Holding that rewrite until
    // pointerup keeps a Napier / tab click from landing on a replaced button.
    if (pointerHeld) {
      // The queued timer has already fired. Leaving renderTimer set would make
      // every later queueRender a no-op, so Decision would stay on
      // "Checking live sources" after the pointer is released.
      renderPending = true;
      clearTimeout(renderTimer);
      renderTimer = null;
      return;
    }
    clearTimeout(renderTimer);renderTimer=null;
    const mandalPendingMsg = 'Confirming location in Andhra Pradesh and Telangana mandal coverage…';
    if (mandalCoverage.status === 'pending') {
      const sourcesReady = scoreInputsReady({ progress: progress.snapshot(), live, deadlinePassed });
      paintChecking(sourcesReady ? mandalPendingMsg : 'Checking live sources…');
      return;
    }
    if (!scoreInputsReady({ progress: progress.snapshot(), live, deadlinePassed })) {
      requestRoutesEarly();
      if (lastA) {
        paintHeldAssessment();
        return;
      }
      paintChecking();
      return;
    }
    if (!cropMixReady && !deadlinePassed) {
      ensureCropMixLoading();
      paintChecking();
      return;
    } // No district (location lookup failed): there is no crop file to wait for.
    estimateFarms();
    const reading=captureReadingPosition(el);
    const activeInput=document.activeElement, activeKey=activeInput?.dataset?.k;
    const focusIndex=activeKey?[...el.querySelectorAll(`[data-k="${CSS.escape(activeKey)}"]`)].indexOf(activeInput):-1;
    if(opts.reanalyse && I.ownPlantId!==opts.excludedPlantId){Object.assign(opts,opts.reanalyse(opts.analysis?.ga?.code,opts.analysis?.ga?.how,live.place,I.ownPlantId));opts.excludedPlantId=I.ownPlantId;}
    const scoredI=withConfirmedFactors({...I,scoringModel:getScoringModel(),routeWeights:getRouteWeights()});
    const A = evaluateSite(scoredI, live, opts.analysis || {}, researchCached(pt, I.tpd), { withSensitivity: deadlinePassed || routesSettled() });
    const verifyLabels = pendingSourceVerificationLabels(live, opts.analysis || {}, scoredI, progress.snapshot(), buildVerificationMeta());
    applySourceVerificationToAssessment(A, verifyLabels);
    lastA = A;
    estimates = A.estimate;
    // Road distances depend on this first estimate and move the score by a few points:
    // ask for them now and show one settled number, not two.
    scheduleRoutes();
    if(!deadlinePassed&&!routesSettled()){
      if(lastA){paintHeldAssessment();return;}
      paintChecking();return;
    }
    const earlyEstimate=!scoreInputsReady({progress:progress.snapshot(),live})||!routesSettled();
    earlyShown=earlyEstimate;
    const scoreNow=A?.score?.score;
    opts.onScore?.(scoreNow);
    if(getGhostPin()?.score != null && scoreNow != null) paintDelta(scoreNow, pt);
    app._lastAnalysis=opts.analysis||app._lastAnalysis;
    app._lastScored=A;
    if (typeof window !== 'undefined' && (window.__ATLAS_DUMP_LIVE || window.__ATLAS_E2E)) {
      try {
        app._lastLive = JSON.parse(JSON.stringify(live));
      } catch { app._lastLive = null; }
    } else {
      app._lastLive = null;
    }
    document.dispatchEvent(new CustomEvent('atlas-data-as-of', { detail: { dates: dataDatesFromLive(live) } }));
    // Route overlay: numbered stations = chosen routes[] cascadeStations exactly.
    const tap=opts.analysis?.tapoff?.f;
    const routeMode=I.deliveryMode||A?.basisRoute||null;
    const stations=stationsFromAnalysis(opts.analysis,routeMode,A);
    const sub=opts.analysis?.power?.lead||A?.estimate?.power?.lead;
    setSiteRouteOverlay({
      tapoff:tap?{coordinates:tap.geometry.coordinates,label:tap.properties?.name||'Tap-off'}:null,
      stations,
      alternatives:[],
      substation:sub?.c||sub?.at?{coordinates:sub.c||sub.at,label:sub.name||'33 kV',fullName:sub.name||'33 kV substation'}:null,
      routeMode,
    });
    try{
      applyRegistryVisibility();
      // Frame once per pin (and after radius change). Live re-renders must not undo zoom/pan.
      // A zoom or pan that landed before this first render stays.
      if(!fitDone){if(!keepMovedCamera())autoFrameSite();markFramed();}
    }catch{/* map / DOM stubs in unit tests */}
    syncAtlasState({pin:pt,tab:selectedView,route:I.deliveryMode||A?.basisRoute||null,zoom:app.map?.getZoom?.()});
    // Keep proof map across normalise/estimate (evaluateSite returns a fresh inputs object).
    I={...A.inputs,evidenceFactorProofs:I.evidenceFactorProofs||A.inputs.evidenceFactorProofs||{},confirmedFactorIds:I.confirmedFactorIds||A.inputs.confirmedFactorIds||[]};
    progress.calculated();
    const N=A.needs,SI=A.scoreInputs,S=A.score,D=A.decision;
    workbenchRows=null;workbenchEpoch++;
    const reason=Object.entries(estimates.coverage).map(([k,v])=>`${k}: ${v}`).join(', ');
    if(history.at(-1)?.score!==S.score||history.at(-1)?.reason!==reason){history.push({score:S.score,reason,at:new Date().toISOString()});if(history.length>20)history.shift();}
    const safeSection = (id, fn) => {
      try { return fn(); } catch (e) {
        console.error(`Site section ${id} render failed`, e);
        return `<p class="validation">This section could not load.</p>`;
      }
    };
    const sec = (id, title, badgeHTML, body) => `<details class="sec m88-subfold" id="m88-detail-${id}" data-sec="${id}" ${open.has(id) ? 'open' : ''}><summary><span class="sec-t">${title}</span>${badgeHTML || ''}</summary><div class="sec-b">${flattenFolds(body)}</div></details>`;
    const partBadge = k => S.parts[k] ? `<span class="sec-s" style="color:${col(S.parts[k].v)}">${S.parts[k].status==='unknown'?'Unresolved':Math.round(S.parts[k].v * 100)+'/100'}</span>` : '';
    const basisC=A.basisEconomics||A.economics;
    const snap=progress.snapshot();
    const scoreLiveReady = scoreInputsReady({ progress: snap, live, deadlinePassed });
    vm=analysisViewModel(A,{place:live.place,live,progress:snap,history,workbenchRows,scoreReady:scoreLiveReady && hasCoreInputs(live),earlyEstimate,mandalGate:hasCoreInputs(live)?mandalCoverage.status:'unconfirmed',moneyFinal:moneyInputsFinal({progress:snap,live}),stillLoading:stillLoadingLabels(snap,live)});
    const details={
      gas: (opts.offtakeHTML ? sec('offtake','Gas offtake and injection',partBadge('offtake'),opts.offtakeHTML) : '')
        +sec('delivery','Cascade and pipeline delivery costs','',deliveryOverviewHTML(I)+automaticSection(deliveryHTML(I),'Routes, fleet and costs are planning estimates until verified.')),
      grass: mapCtlHTML(N)+sec('feed','Napier procurement and land',partBadge('feedstock'),feedHTML(N))
        +sec('dung','Cow dung: goshalas and dairy farms','',livestockHTML({live,estimates,I}))
        +sec('mix','Feedstock mix and seasonality','',automaticSection(supplyHTML(I),'Potential supply, purchase prices and haul costs are estimated from land cover and benchmarks.'))
        +sec('sources','Industries, residues and buyers','',sourcesHTML()+industryPanel())
        +sec('farms','Survey parcels and owner records','',farmsHTML(I,farmResults)),
      // Crop insights live on the Insights tab (UI 9.2 PR3); keep Site grass for procurement detail.
      water: sec('water','Water at the plant and farms',partBadge('water'),safeSection('water', () => waterFactorsHTML(estimates.water)+automaticSection(pinWaterHTML(I,estimates.weather),'Plant demand, drilling budget and Napier irrigation are calculated separately.')+`<div data-wells-strip">${wellsStrip()}</div>`+waterHTML(N))),
      power: sec('power','Power supply and connection',partBadge('power'),loadTableHTML(estimates.load,{kwhKg:I.kwhPerKg,kva:N.kva,kwhDay:N.kwhDay,averageKw:N.averageKw,peakKw:N.peakKw})+'<p class="hint">Energy budget ₹'+n2(N.powerCostCr)+' cr/year plus ₹'+n2(N.powerDemandCostCr)+' cr/year demand charges at '+(estimates.tariffVerified?'the verified tariff order':'planning rates (official tariff not verified here)')+' · '+n2(I.kwhPerKg)+' kWh/kg · '+n0(N.kva)+' kVA (same figures as Money).</p>'+powerHTML()+automaticSection(powerCostsHTML(I),'Connection budgets use eligible voltage-tagged assets or an explicit scenario; no feeder capacity is invented.')),
      plot: sec('land-intelligence','Land intelligence · spatial evidence','',landExplorerHTML(landView,live,landView.lastCounts||{},I.radius))
        +sec('checks','Habitation and site access',SI.villageKm!=null?badge(null,SI.villageKm>=I.setbackKm?'Verify edge':'Potential conflict'):'',setbackHTML()),
    };
    const estimated=estimationHTML(estimates,S,I,history);
    const workings={
      assumptions: flattenFolds(estimated.assumptions)
        +sec('lfom','Liquid manure mass balance','',lfomHTML(estimates.lfom,I))
        +sec('competition','Competing plants (100 km)','',competitionHTML(estimates.competition,I))
        +sec('legacy-napier','Legacy Napier suitability (not used in the score)','',legacyNapierScoreHTML(estimates,I))
        +sec('cost-inputs','Project cost, margin and risk','',economicsHTML(I))
        +sec('revenue','Revenue and assumptions','',revenueAssumptionsHTML(N))
        +sec('verdict-detail','Detailed verdict, checks and score factors','',verdictHTML(S,D,A)+decisionSummaryHTML(A,{pending:!vm.shell.sourceProgress.complete})+decisionBriefHTML(A,{pending:!vm.shell.sourceProgress.complete})+tilesHTML(S)+overviewMetrics(A)),
      pricing: sec('pricestack','Gas price and delivery payments','',priceStackHTML(basisC))
        +sec('cost-detail','Delivered cost breakdown','',commercialSummary(A)+costBreakdownHTML(basisC))
        +sec('sensitivity-detail','What moves the margin and score','',sensitivityHTML(A.sensitivity,S))
        +sec('investment-detail','Investment case and financing notes','',investmentHTML(A.investment)),
      strategy:sec('strategy','Cost & margin score by route',partBadge('economics'),strategyHTML(S)),
      monitoring: estimated.monitoring,
      confirmations: sec('evidence','Verification records','',evidenceHTML(I))+sec('decision-checks','Decision checks','',verifyHTML(D)),
      ai: aiCtaHTML()+sec('ai','Research findings and sources','','<div data-ai-box>'+researchHTML(pt,I.tpd,live.place,aiErr)+'</div>'),
      sources:`<div data-analysis-progress>${progressHTML(vm.shell.sourceProgress)}</div>`+flattenFolds(landSourcesHTML(live.place||{})),
    };
    const savedSites=store.get('userSites',[])||[];
    const checkProofs=I.evidenceFactorProofs||{};
    const exportMenuHTML=`<button type="button" class="m88-menu-item" data-m88-action="export-report" data-export-report>Full site report</button>
      <button type="button" class="m88-menu-item" data-export-brief>Feasibility brief</button>
      <button type="button" class="m88-menu-item" data-m88-action="export-site-brief-pdf" data-export-site-brief>Site brief (PDF)</button>
      <button type="button" class="m88-menu-item" data-act="analyse" data-pt="${pt}">Analyse pin again</button>
      <button type="button" class="m88-menu-item" data-act="copy" data-txt="${pt[1]}, ${pt[0]}">Copy coordinates</button>
      <button type="button" class="m88-menu-item" data-fit-site>Show radius on map</button>
      <button type="button" class="m88-menu-item" data-plant-boundary>Import plant boundary</button>
      <input type="file" data-plant-file accept=".geojson,.json" hidden>
      ${opts.siteId?'':'<p class="m88-hint" style="padding:6px 12px">Unsaved pin · saved only when you choose.</p>'}
      ${opts.siteTools||''}`;
    const workbench=sec('workbench','Compare all sizes and delivery routes','','<div data-workbench>'+scenarioTable(workbenchRows)+'</div>');
    if(!loanState.structure)loanState.structure=defaultLoanStructure(A.basisInputs||A.inputs||I);
    const whatIfState={...(Object.keys(shocks).length?moneyWhatIf(A,shocks):{}), waterfallDetailId, loanState};
    el.innerHTML=`<div class="m88-shell">${peekSummaryHTML(vm)}${shellTopBarHTML(vm,{pt,title:opts.title,saved:!!opts.siteId,exportMenuHTML})}${tabsHTML(selectedView,vm.todo.openCount)}
      <section data-analysis-view="decision" role="tabpanel" aria-label="Decision">${decisionHTML(vm,A)}</section>
      <section data-analysis-view="ledger" role="tabpanel" aria-label="Score ledger">${ledgerHTML(vm,A,{sort:ledgerSort,detailId:ledgerDetailId})}</section>
      <section data-analysis-view="money" role="tabpanel" aria-label="Money">${moneyHTML(vm,A,whatIfState,{workbench,loanState})}</section>
      <section data-analysis-view="site" role="tabpanel" aria-label="Delivery & site">${siteHTML(vm,A,details,{compareLeft,compareRight})}</section>
      <section data-analysis-view="supply" role="tabpanel" aria-label="Napier supply">${napierSupplyHTML(vm,A)}</section>
      <section data-analysis-view="insights" role="tabpanel" aria-label="Insights">${insightsHTML(vm,A)}</section>
      <section data-analysis-view="checks" role="tabpanel" aria-label="Checks & evidence">${checksHTML(vm,A,{proofs:checkProofs,todoHTML:todoHTML(vm,A)})}</section>
      <section data-analysis-view="compare" role="tabpanel" aria-label="Compare">${compareHTML(vm,A,{sites:savedSites,sortKey:compareSortKey,sortDir:compareSortDir})}</section>
      <section data-analysis-view="workings" role="tabpanel" aria-label="Show workings">${workingsHTML(vm,A,workings)}</section></div>`;
    unwireResponsive?.();
    unwireResponsive=wireResponsiveShell(el);
    // Preserve sheet snap across re-renders (search opens peek once via panel.openPanel).
    // Forcing peek here was resetting half/full after every source tick / tab switch.
    if(typeof document?.getElementById==='function')openSheet(document.getElementById('panel'));
    enhanceTablesToCards(el);
    const basisLoad=A.basisNeeds||A.needs;
    const snapshot={estimation:{version:estimates.version,procurement:estimates.procurement,records:estimates.records,groundwater:estimates.groundwater,coverage:estimates.coverage,warnings:estimates.warnings,history,scoreRange:S.range,unresolvedRange:S.unresolvedRange,load:estimates.load&&{kwhDay:basisLoad.kwhDay??estimates.load.kwhDay,kwhKg:estimates.load.kwhKg,kva:basisLoad.kva??estimates.load.kva,transformerKva:estimates.load.transformerKva,components:estimates.load.components.map(c=>({id:c.id,kwhKg:c.kwhKg}))},power:{selected:estimates.power.options?.selected||null,tariffVerified:estimates.tariffVerified},water:{value:estimates.water.value,status:estimates.water.status,factors:estimates.water.factors}},version:4,modelVersion:S.modelVersion,score:S.score,decision:D.title,investigate:D.investigate,confidence:D.confidence,evidenceIndex:D.evidence,constraints:D.constraints,strategy:S.strategy,basisRoute:A.basisRoute||null,sensitivity:A.sensitivity&&{rows:A.sensitivity.rows.map(({path,label,low,high,marginLow,marginHigh,swing,changesDecision})=>({path,label,low,high,marginLow,marginHigh,swing,changesDecision})),unresolved:A.sensitivity.unresolved},assessedAt:new Date().toISOString(),inputs:I,parts:S.parts,gates:S.gates,gaContext:opts.analysis?.ga,economics:basisC,planEconomics:A.economics,investment:investmentSummary(A.investment),sources:{land:live.land?.source,groundwater:live.gw?.sources,power:live.osm?.fetched,industry:live.industries?.sources,governmentUtilities:live.utilities?.sources},industrySummary:live.industries?.summary,gaps:D.gaps};
    const liveSnapshots=extractSiteLiveSnapshots(live);
    setDraft(pt,I,snapshot,liveSnapshots);
    el._scenario={inputs:I,snapshot,liveSnapshots};
    applyAnalysisView(el,selectedView);
    restoreReadingPosition(el,reading);
    if(focusIndex>=0)el.querySelectorAll(`[data-k="${CSS.escape(activeKey)}"]`)[focusIndex]?.focus({preventScroll:true});
    const landResult=landExplorer.update({gw:live.gw,land:live.land,soil:live.soil,osm:live.osm,farms:I.farmParcels},I.radius,landView.enabled,landView.mode);
    if(landResult?.counts)landView.lastCounts=landResult.counts;
    const landBox=el.querySelector('[data-land-summary]');if(landBox&&landResult&&landView.enabled)landBox.textContent=landResult.geojson.features.length+' screening cells / imported polygons · '+landResult.cellKm+' km grid · not available agricultural acreage. Land pixels: '+(live.land?.grid?'ready':live.err.land?'unavailable':live.land?'unavailable from provider':'loading')+'; soil pH: '+(live.soil?.phGrid?'ready':live.err.soil?'unavailable':'loading')+'; monitoring wells: '+(live.gw?.stations?.length||0)+'.';
    if(landView.selected)landView.selected=landResult?.details.get(landView.selected.id)||null;
    if(landView.selected){const b=el.querySelector('[data-land-detail]');if(b)b.innerHTML=landDetailHTML(landView.selected);}
    document.dispatchEvent(new CustomEvent('catchment-radius-sync',{detail:{km:I.radius}}));
    updateMap();
    scheduleAI();
    if(live.place||live.err.place)scheduleRoutes();
    scheduleWorkbench();
  };

  const col = v => (v >= 0.7 ? '#188038' : v >= 0.5 ? '#7cb342' : v >= 0.35 ? '#f9ab00' : '#e8710a');
  const TONE = { green: '#188038', lime: '#689f38', amber: '#e37400', red: '#d93025', grey: '#5f6368' };

  function verdictHTML(S, D, A = {}) {
    const p=progress.snapshot(),pending=!p.complete;const c = TONE[pending?'grey':D.tone];
    const V = A.investment, stress = V?.scenarios?.stress || V?.scenarios?.p90;
    const invLine = V?.ok ? `<p class="investment-case-line"><button type="button" class="text-action" data-goto="investment">Investment case</button>: equity IRR ${V.scenarios.base.equityIrr == null ? '–' : (V.scenarios.base.equityIrr * 100).toFixed(1) + '%'}, project IRR ${V.scenarios.base.projectIrr == null ? '–' : (V.scenarios.base.projectIrr * 100).toFixed(1) + '%'}, stress min post-ramp DSCR ${stress?.minDscrPostRamp == null ? '–' : stress.minDscrPostRamp.toFixed(2)}, <b class="${V.bankable ? 'pos' : 'neg'}">${esc(V.bankable ? 'bankable' : 'not bankable')}</b>${V.reasons?.length ? ` (${esc(V.reasons[0])})` : ''}.</p>` : '';
    return `<div class="verdict" style="--c:${c}">
      <button class="gauge big score-trigger" data-breakdown="all" aria-label="Explain site score ${S.score ?? 'pending'} out of 100" style="--v:${S.score ?? 0};--c:${c}"><span>${S.score ?? '–'}</span><small>/100 · explain</small></button>
      <div class="v-body"><div class="v-k">Site score · ${esc(dataAsOfLabel(live, S.modelVersion || MODEL_85_VERSION))}</div><div class="v-title">${pending?'Provisional site estimate':D.title}</div><div class="v-sub">${pending?(()=>{const f=provisionalSourceFailures(live);return f.length?`${f.join(', ')} unavailable — result not final.`: 'Source checks are still running. The score and cost range update as evidence arrives.';})():D.summary}</div>
        <div class="v-meta">${S.raw != null && S.raw !== S.score ? `<span class="pill warn">${S.have}/${S.of} parts available</span>` : ''}<span class="pill ${D.confidence === 'High' ? 'ok' : D.confidence === 'Medium' ? 'warn' : 'bad'}" title="${esc((D.evidence?.basis||'')+' '+D.gaps.join('; '))}">${D.evidence?'Evidence '+D.evidence.value+'/100 · ':''}${D.confidence} confidence</span><span class="muted">${S.range?`range ${S.range.join('–')} · `:''}${S.have}/${S.of} modelled parts · ${S.score==null?'score pending':'screening estimate'}</span></div>${invLine}</div>
    </div>
    ${S.caps.filter(c => c.cap < S.raw).length ? `<div class="blockers">${S.caps.filter(c => c.cap < S.raw).map(c => `<div>⚠ ${esc(c.text)}</div>`).join('')}</div>` : ''}
    ${S.caps.filter(c => c.cap >= S.raw).length ? `<div class="blockers caution">${S.caps.filter(c => c.cap >= S.raw).map(c => `<div>△ ${esc(c.text)} (not limiting the score at ${c.cap})</div>`).join('')}</div>` : ''}
    ${S.gates.filter(g=>g.ok===false).map(g=>`<div class="blockers">${esc(g.text)}</div>`).join('')}
    ${D.gaps.length ? `<details class="evidence-gaps"><summary>${D.gaps.length} evidence checks still to resolve</summary><ul>${D.gaps.map(g=>`<li>${esc(g)}</li>`).join('')}</ul></details>` : ''}`;
  }

  function tilesHTML(S) {
    const names = { economics: ['Cost & margin', 'economics'], offtake: ['Offtake & route', 'offtake'], feedstock: ['Feedstock & land', 'feed'], water: ['Water', 'water'], power: ['Power', 'power'] };
    const why = { feedstock: 'land', water: 'gw', power: 'osm' }, W = S.weights || SITE_WEIGHTS;
    return `<div class="tiles tiles-${Object.keys(W).length}">${Object.keys(W).map(k => {
      const p = S.parts[k], v = p ? Math.round(p.v * 100) : null;
      return `<button class="tile ${p?.status==='unknown'?'unresolved':''}" data-breakdown="${k}" style="--c:${p ? col(p.v) : '#bdc1c6'}">
        <span class="tile-h"><span>${names[k][0]}</span><small>${W[k]}% weight</small></span>
        <b>${p?.status==='unknown'?'Unresolved':v ?? (live.err[why[k]] ? '–' : '…')}<span class="out-of">/100</span></b>
        <span class="tile-bar"><i style="width:${v ?? 0}%"></i></span>
        <small class="tile-n" title="${p ? esc(p.note) : ''}">${p?.status==='unknown'?'Planning band '+Math.round((p.low||0)*100)+'–'+Math.round((p.high||1)*100)+' · assumptions in evidence':p ? esc(p.short || p.note) : live.err[why[k]] ? 'no data' : 'loading'}</small></button>`;
    }).join('')}</div>`;
  }

  function commercialSummary(A){
    const plan=A.economics,C=A.basisEconomics||plan,margin=C.marginKg,down=C.downsideMargin;
    const planDiffers=A.basisRoute&&A.inputs?.deliveryMode&&A.basisRoute!==A.inputs.deliveryMode;
    return '<article class="commercial-summary '+(margin<0?'at-risk':down<0?'sensitive':'positive')+'"><div><span>Commercial scenario</span><b>'+(margin<0?'Base case needs work':down<0?'Profitable base · downside at risk':'Positive modelled margin')+'</b></div><button data-goto="economics"><span>Base margin</span><strong>₹'+n2(margin)+'/kg</strong></button><button data-goto="economics"><span>Downside margin</span><strong>₹'+n2(down)+'/kg</strong></button>'+(planDiffers?`<p class="hint">Your plan (${esc(A.inputs.deliveryMode)}): base ₹${n2(plan.marginKg)} / downside ₹${n2(plan.downsideMargin)} per kg.</p>`:'')+'<p>After modelled costs and annualised capital on the score-basis route. These are planning scenarios, with quoted and assumed inputs shown in Evidence.</p></article>';
  }
  function overviewMetrics(A){
    const plan=A.economics,C=A.basisEconomics||plan,N=A.needs,coverage=A.supply.coverage;
    const cells=[['Full cost',`₹${n2(C.costKg)}`, '/kg CBG · score-basis route','economics'],['Margin after costs',`₹${n2(C.marginKg)}`,'/kg · after annualised capital','economics'],['Feedstock coverage',coverage==null?'Unquantified':`${n1(coverage)}×`,'after reserve · 1× meets recipe','feed'],['Plant water',`${n0(N.waterM3Day)}`,'m³/day · farm irrigation separate','water'],['Power connection',`${n0(N.kva)}`,'kVA estimated load · approval pending','power'],['Funding budget',`₹${n2(C.upfrontCr)}`,'crore · before subsidy release','economics']];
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
    const cover = estimates?.procurement.selected.coverage;
    const custom = !RADII.includes(r);
    return `<div class="mapctl">
      <div class="mc-land mc-land--facts">
        <span class="lg fact"><i style="background:${LAND_STYLE.farm.hex}"></i>Farmland <b>${la ? n0(la.farm) : '…'}</b> ac</span>
        <span class="lg fact"><i style="background:${LAND_STYLE.open.hex}"></i>Grass, scrub, fallow <b>${la ? n0(la.open) : '…'}</b> ac</span>
      </div>
      ${la ? `<p class="hint">Within ${r} km${la.source === 'interpolated' ? ' (interpolated between fetched rings)' : ''}${custom ? ' · custom radius' : ''}: Napier needs <b>${n0(N.acres)} acres</b>, ${la.farm > 0 ? n1(N.acres / la.farm * 100) + '% of the farmland' : 'farmland acres unavailable'}. ${cover != null ? `Water/competition-adjusted supply after reserve covers procurement need ${n1(cover)}×; ownership and farmer availability remain unconfirmed.` : ''}</p>` : ''}
      <p class="hint">Map overlays (land shade, wells, power, livestock, industries) are controlled from <b>Map layers</b> in the header — not here. Minimize the left panel to explore the radius full-screen; clicking nearby plants or wells keeps this site pinned.</p>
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
    return `<div class="m88-unpacked"><h4 class="m88-unpacked-title">Optional Napier assumptions</h4><div class="inputs">
        ${inp('tpd', 'Plant size, TPD CBG', I.tpd, 1, 1, 100)}
        <p class="hint">Napier contributes ${I.napierShare}% of gas output. Edit all shares in Feedstock mix.</p>
        ${inp('napierYield', 'Napier yield, t/acre/yr', I.napierYield, 5, 20, 250)}
        ${inp('napierRatio', 'Napier t per TPD', I.napierRatio, 1, 10, 40)}
      </div>
      </div><div class="need">
        <div><b>${n0(N.tDay)} t/day</b><small>Napier needed</small></div>
        <div><b>${n0(N.tYr)} t/yr</b><small>${I.days} operating days</small></div>
        <div><b>${n0(N.acres)} acres</b><small>incl. ${I.loss}% storage loss</small></div>
        <div><b>${N.trucks}/day</b><small>10 t tractor loads</small></div>
      </div>
      ${N.otherTpd > 0 ? `<p class="hint">The remaining ${n1(N.otherTpd)} TPD from other feedstocks would need about ${n0(N.otherTpd * 10 * I.days)} t/yr of paddy straw, or ${n0(N.otherTpd * 25 * I.days)} t/yr of press mud, or ${n0(N.otherTpd * 50 * I.days)} t/yr of cattle dung.</p>` : ''}
      <h4>Land within ${I.radius} km <span class="muted">change the radius above</span></h4>
      ${landHTML(N)}`;
  }

  function revenueAssumptionsHTML(N) {
    return `<p>Scenario revenue ≈ ₹${n1(N.priceKg)}/kg CBG at ₹${n0(I.priceMmbtu)}/mmBtu → <b>₹${n1(N.revenueCr)} cr/yr</b> at ${I.tpd} TPD and ${I.days} days (gas only; excludes FOM/LFOM sales).</p>
      <div class="inputs">
        ${inp('days', 'Operating days', I.days, 5, 200, 365)}
        ${inp('loss', 'Storage loss, %', I.loss, 1, 0, 40)}
        ${inp('setbackKm', 'Village setback, km', I.setbackKm, 0.1, 0, 5)}
        ${inp('priceMmbtu', 'CBG price, ₹/mmBtu', I.priceMmbtu, 10, 500, 4000)}
        ${inp('kwhPerKg', 'Power, kWh per kg (overrides load model)', I.kwhPerKg, 0.05, 0.2, 3)}
        ${inp('tariff', 'Tariff, ₹/kWh', I.tariff, 0.5, 1, 15)}
        ${inp('waterPerTpd', 'Water, m³/day per TPD', I.waterPerTpd, 1, 1, 50)}
        ${inp('conv.40', 'Cropland convertible, %', I.conv[40], 1, 0, 100)}
        ${inp('conv.30', 'Grassland convertible, %', I.conv[30], 5, 0, 100)}
        ${inp('conv.20', 'Shrubland convertible, %', I.conv[20], 5, 0, 100)}
        ${inp('conv.60', 'Bare/sparse convertible, %', I.conv[60], 5, 0, 100)}
      </div>
      <div class="row-btns"><button class="chip" data-reset>Reset to defaults</button></div>
      <p class="hint">Potential Napier land = cropland × convertible % (farmers willing to switch or lease) + grassland, shrubland and bare land × their %. Power comes from the component load model (feed preparation, digestion, upgrading, compression for the chosen delivery, water pumping, other) unless you override kWh/kg. Water ≈ 10 m³/day per TPD is a general value until the EPC mass balance is in. Price ₹/kg uses 1 kg CBG ≈ 0.0524 mmBtu.</p>`;
  }

  let lastPts = [];
  function updateMap(force = false) {
    applyFocusPrefs();
    setFocusView({ land: view.land, groups: [...view.groups] });
    const fingerprint = [live.livestock, live.industries, live.utilities, industryFilter.category, industryFilter.role, live.land, live.gw, live.osm, I.radius, JSON.stringify(I.farmParcels), JSON.stringify(I.plantParcel), view.land, [...view.groups].sort().join(',')];
    if (!force && mapFingerprint && fingerprint.every((v, i) => v === mapFingerprint[i])) return;
    mapFingerprint = fingerprint;
    const fit = !fitDone && !keepMovedCamera(); if (!fitDone) markFramed();
    showFocus(pt, I.radius, { industries: { records: currentIndustryRows(live, pt, I.radius).filter(r => (industryFilter.category === 'all' || r.profile.category === industryFilter.category) && (industryFilter.role === 'all' || r.profile.role === industryFilter.role)) }, utilities: live.utilities, livestock: live.livestock, land: live.land, gw: live.gw, osm: { ...live.osm, industries: [] }, farms: I.farmParcels, plantParcel: I.plantParcel }, { fit }).then(f => {
      if (el._token !== token || !f) return;
      const changed = f.length !== lastPts.length;
      lastPts = f;
      if (changed) { const box = el.querySelector('[data-wells-strip]'); if (box) box.innerHTML = wellsStrip(); }
      // showFocus paints gas/plants into ov-focus-pts — re-hide non-allow-listed layers
      // (statewide ipsv T glyphs + plant B must stay off on Site boards 9–10).
      applyRegistryVisibility();
    });
    setFocusView({ land: view.land, groups: [...view.groups] });
    applyRegistryVisibility();
  }


  function inp(key, label, val, step, min, max) {
    return `<label class="inp"><span>${label}</span><input type="number" data-k="${key}" value="${val}" step="${step}" min="${min}" max="${max}"></label>`;
  }

  function landHTML(N) {
    let status=live.land?`<p class="hint">Observed land source: ${esc(live.land.source)} · imagery ${esc(live.land.year||'2021')} · ${live.land.stale?'cached last-good data':'source checked'} ${esc(live.land.checked_at||'this session')}. Class statistics identify cover, not legal parcel boundaries.</p>`:`<p class="hint">${live.err.land?'Land observations could not be refreshed; the catchment calculation below uses conservative, labelled priors.':'Loading annual land statistics; a conservative catchment estimate is already calculated.'}</p>`;
    if(live.err.land||live.land?.providerFailures?.length)status+=`<div class="m88-unpacked"><h4 class="m88-unpacked-title">Land-source diagnostics and retry</h4><p>${esc(live.err.land||(live.land.providerFailures||[]).join('; '))}</p><button class="chip" data-retry-land>Retry land sources</button></div>`;
    return status+procurementHTML(estimates,I)+lfomHTML(estimates.lfom,I)+competitionHTML(estimates.competition,I);
  }

  function setbackHTML() {
    const out = [];
    const sb = I.setbackKm;
    if (live.buildings?.setback?.outsideRequiredWindow) {
      out.push(`<p><b>${esc(live.buildings.setback.text || 'Outside Open Buildings coverage: Andhra Pradesh and Telangana mandals only.')}</b></p>`);
    }
    const H = lastA?.scoreInputs?.habitation || lastA?.habitation;
    if (H?.km != null) {
      const label = H.basis === 'building' ? 'Building footprint'
        : H.basis === 'residential' ? 'Residential polygon'
          : H.basis === 'open_buildings' ? 'Open Buildings footprint'
            : H.basis === 'habitation_grid' ? 'Habitation cell'
              : 'Place node';
      out.push(`<p>${badge(H.km >= sb ? true : null, H.km >= sb ? 'Outside judgement buffer' : 'Review — material')} Nearest habitation (${esc(label)}): <b>${esc(H.name || 'Habitation')}</b> at ${fmtKm(H.km)}; judgement setback ≥ ${sb} km${HABITATION_SETBACK.regulatoryKm != null ? `; regulatory ${HABITATION_SETBACK.regulatoryKm} km` : ' (no regulatory km entered)'}.</p>`);
    }
    if (live.osm) {
      const v = live.osm.villages[0];
      out.push(v ? `<p class="hint">OSM place node: <b>${esc(v.name)}</b> (${esc(v.kind)}) at ${fmtKm(v.d)}.</p>`
        : `<p class="hint">No mapped village found within ${6} km on OpenStreetMap. Verify on the ground.</p>`);
      const res = live.osm.residential[0];
      if (res) out.push(`<p class="hint">Nearest mapped residential area: ${fmtKm(res.d)}.</p>`);
    } else if (live.err.osm) out.push(`<p class="muted">OpenStreetMap busy (${esc(live.err.osm)}). <button class="link" data-retry-osm>Retry</button></p>`);
    else out.push(spin('Checking villages and settlements (OpenStreetMap)…'));
    if (live.land && Number.isFinite(live.land.near1500Builtup)) {
      const bu = toAcres(live.land.near1500Builtup);
      out.push(`<p>${badge(bu < 10 ? true : bu < 40 ? null : false, bu < 10 ? 'Low' : bu < 40 ? 'Some' : 'High')} Built-up land within 1.5 km (satellite): <b>${n0(bu)} acres</b>.</p>`);
    }
    out.push(`<p class="hint">Setback: judgement ${sb} km from habitation edge (library habitation_setback, user-judgement). Prefer building footprint, then residential polygon, then place node. Below judgement only → review (material); below regulatory km → critical fail.</p>`);
    return out.join('');
  }

  function powerHTML() {
    const P=estimates.power,R=estimates.records,gov=live.utilities,osm=live.osm,diag=osmDiagnostics(osm,'power');
    const sel=P.options?.selected,assets=[...(osm?.substations||[]),...(osm?.lines||[])].filter(x=>Number.isFinite(x.d)).sort((a,b)=>a.d-b.d).slice(0,12);
    const state=live.place?.state||'jurisdiction pending',tariff=estimates.tariffVerified;
    return '<article class="power-plan '+(P.status==='unknown'?'unresolved':'')+'"><h4>'+(sel?'Planning connection: '+esc(sel.name)+', '+sel.kv+' kV '+sel.method:I.powerConfirmed?'User-confirmed connection scenario':'Connection evidence unresolved')+'</h4><p>'+esc(P.note)+'</p>'+
      (sel?'<p class="hint">'+esc(sel.why)+'. Plant jurisdiction: '+esc(state)+'.</p>':'<p>Plant jurisdiction: '+esc(state)+'. Missing or failed map records are not proof of unavailable electricity.</p>')+
      '<div class="power-facts"><div><span>Route used in costs</span><b>'+n1(I.connectionKm)+' km</b><small>'+n1(R.connectionKm.low)+'–'+n1(R.connectionKm.high)+' km planning band</small></div><div><span>Connection capital</span><b>₹'+n1(P.capitalLakh)+' lakh</b><small>'+(sel?'₹'+n0(sel.lowLakh)+'–'+n0(sel.highLakh)+' lakh incl. possible reinforcement':'Labelled planning scenario')+'</small></div><div><span>Lead time</span><b>'+(sel?sel.leadMonths.join('–')+' months':'–')+'</b><small>application to energisation, planning range</small></div></div>'+
      '<h4>Connection candidates compared</h4>'+connectionTableHTML(P.options)+connectionCostDetailHTML(sel)+
      '<p class="hint">Feeder headroom, route rights, bay availability, sanction and reinforcement remain unconfirmed. A line near a factory is a utility lead, not a right to tap private supply; private industrial premises are never treated as connection points.</p></article>'+
      (P.crossBorder.length?'<details><summary>'+P.crossBorder.length+' cross-border leads · excluded from automatic selection</summary>'+P.crossBorder.map(x=>'<p><b>'+esc(x.name)+'</b> · '+(x.voltageKv||'?')+' kV · '+n1(x.d)+' km · '+esc(x.state||'')+'. '+esc(x.reason||'Separate DISCOM and route approval needed.')+'</p>').join('')+'</details>':'')+
      (P.excluded?.length?'<details><summary>'+P.excluded.length+' mapped assets excluded</summary>'+P.excluded.map(x=>'<p><b>'+esc(x.name)+'</b>'+(Number.isFinite(x.d)?' · '+n1(x.d)+' km':'')+' · '+esc(x.reason||'Voltage not tagged; not inferred')+'</p>').join('')+'</details>':'')+
      '<details><summary>Mapped assets and source coverage</summary><p class="hint">Assets below may be outside the plant jurisdiction or at an unsuitable voltage. Only eligible 11/33 kV candidates above inform the costs.</p>'+assets.map(x=>'<p><b>'+esc(x.name||x.kind||'Power asset')+'</b> · '+esc(kvLabel(x.voltage))+' · '+n1(x.d)+' km<br><small>'+esc(x.operator||x.source||'OpenStreetMap')+'</small></p>').join('')+
      (diag.issue?'<p class="validation">OSM power source: '+esc(diag.state)+'. '+esc(diag.detail)+'</p>':'')+
      (live.err.osm?'<p class="validation">OSM lookup unavailable: '+esc(live.err.osm)+'</p>':'')+
      (gov?gov.sources.map(s=>'<p class="hint">'+esc(s.id)+' · '+esc(s.status)+' · '+s.records+' records'+(s.error?' · '+esc(s.error):'')+'</p>').join(''):'<p class="hint">Government utility lookup '+(live.err.utilities?'unavailable':'pending')+'.</p>')+'</details>'+
      '<details><summary>Tariff basis</summary><p>'+(tariff?'Verified HT tariff order applied: energy ₹'+n2(I.tariff)+'/kWh effective and ₹'+n0(I.demandChargeKvaMonth)+'/kVA/month demand. Source: '+esc(R.tariff.source||'')+'.':'Energy ₹'+I.tariff+'/kWh and demand ₹'+I.demandChargeKvaMonth+'/kVA/month are '+(R.tariff.manual?'your scenario overrides':'planning rates, not an official tariff order')+'.')+'</p><p><a href="https://tgerc.telangana.gov.in/" target="_blank" rel="noopener noreferrer">Telangana ERC tariff orders</a> · <a href="https://aperc.gov.in/page/Tariff_Orders" target="_blank" rel="noopener noreferrer">AP ERC tariff orders</a></p><p class="hint">Confirm the consumer category, voltage, kWh or kVAh billing, time-of-day rates, fuel and power purchase cost adjustments and electricity duty. No subsidy is assumed.</p></details>';
  }

  function waterHTML(N) {
    const out = [`<p>Plant process water ≈ <b>${n0(N.waterM3Day)} m³/day</b> (general value, ${I.waterPerTpd} m³ per TPD).</p>`];
    if (live.rain) {
      const R=live.rain,need=waterPlan(I,R).irrigationMm; // Sum dry-month deficits and include irrigation efficiency.
      out.push(`<p>Rainfall ${esc(R.years)}: <b>${n0(R.mean)} mm/yr</b> (range ${n0(R.min)}–${n0(R.max)}); reference evapotranspiration ≈ ${n0(R.et0)} mm/yr.
        Gross Napier irrigation (monthly balance) ≈ <b>${n0(need)} mm/yr</b> ≈ ${n0(need * 4.0469)} m³ per acre per year, so ${n0(need * 4.0469 * N.acres / 1e6 * 1000)} thousand m³/yr for ${n0(N.acres)} acres.</p>
        ${Array.isArray(R.monthly) && R.monthly.length ? `<div class="bars12">${R.monthly.map((m, i) => `<i style="height:${Math.min(100, m / 3)}%" title="${'JFMAMJJASOND'[i]}: ${n0(m)} mm"></i>`).join('')}</div>` : ''}`);
    } else if (live.err.rain) out.push(`<p class="muted">Rainfall unavailable: ${esc(live.err.rain)}</p>`);
    else out.push(spin('Fetching 10 years of rainfall (Open-Meteo)…'));
    if (live.soil) {
      const ph = Number.isFinite(live.soil.phh2o) && live.soil.phh2o > 0 ? live.soil.phh2o : null;
      out.push(`<p>Soil (SoilGrids modelled pH, 0–5 cm): <b>${esc(live.soil.texture)}</b>; clay ${Number.isFinite(live.soil.clay)?n0(live.soil.clay)+'%':'not fetched'}, sand ${Number.isFinite(live.soil.sand)?n0(live.soil.sand)+'%':'not fetched'}, pH ${ph!=null?n1(ph):'not covered (regional soil factor 1.0)'}.</p>`);
    }
    else if (live.err.soil) out.push(`<p class="muted">Soil data not available here (${esc(live.err.soil)}).</p>`);
    else out.push(live.err.soil?`<p class="validation">Soil source unavailable: ${esc(live.err.soil)}. Unknown soil is not scored as fertile.</p>`:spin('Fetching spatial soil pH (ISRIC WCS)…'));
    if (live.flood) {
      const F = attachObservedFlood({ ...live.flood, floodMitigation: I.floodMitigation === true }, pt, OBSERVED_FLOODS);
      const g = floodGate(F, I.evidence?.flood, undefined, { mitigation: I.floodMitigation === true, inputs: I });
      const obs = F.observedFlood;
      out.push(`<p>Flood screen: <b>${esc(g.screen)}</b>${g.status !== g.screen ? ` · field check <b>${esc(g.status)}</b> overrides` : ''}. Surface water at pin ${F.occurrencePct ?? '—'}% of 1984–2021 observations, max ${F.maxOccurrence500m ?? '—'}% within 500 m; height above nearest drainage ${F.hand ?? '—'} m (${esc(F.drainBasis || 'not computed')}, ${F.drainDistanceKm ?? '—'} km)${obs ? `; observed floods ${obs.hit ? 'HIT' : 'nearby'} ${(obs.events || []).join(', ') || 'none'} (${obs.nearestM ?? '—'} m)` : ''}${F.stale ? ' · last complete result' : ''}. <span class="hint">JRC Global Surface Water, Copernicus GLO-30 DEM and NRSC/APSAC observed extents; a screening proxy, not a flood-return-period study.</span></p>
        <p class="flood-mitigation"><label><input type="checkbox" data-input="floodMitigation" ${I.floodMitigation ? 'checked' : ''}/> Raise platform ${FLOOD_MITIGATION.platformRaiseM} m (≈ ₹${n0((I.floodMitigationCapexCr > 0 ? I.floodMitigationCapexCr : FLOOD_MITIGATION.platformRaiseM * FLOOD_MITIGATION.plantFootprintAcres * FLOOD_MITIGATION.fillLakhPerAcreMetre / 100) * 100)} lakh)</label>${I.floodMitigation ? ` · adds ₹${n2(I.floodMitigationCapexCr)} Cr fill (planning; confirm HFL on site)${g.mitigated ? ' · gate <b>review (mitigated)</b>' : ''}` : ' · turns a flood fail/review into review (mitigated) and adds fill capex to plant capital'}.</p>`);
    }
    else out.push(live.err.flood ? `<p class="validation">Flood screen unavailable: ${esc(live.err.flood)}. The flood gate stays pending, not passed.</p>` : spin('Screening flood exposure (JRC surface water, Copernicus DEM)…'));
    if (live.osm?.water?.length) out.push(`<p>Nearest mapped water: ${live.osm.water.slice(0, 3).map(w => `${esc(w.name)} (${esc(w.kind)}, ${fmtKm(w.d)})`).join(' · ')}</p>`);
    out.push(gwHTML());
    return out.join('');
  }

  function gwHTML() {
    if (live.err.gw && !live.gw) return `<p class="muted">Groundwater levels unavailable (${esc(live.err.gw)}).</p>`;
    if (!live.gw) return spin('Reading groundwater: CGWB wells, state telemetry piezometers, mandal category…');
    const wells = live.gwWells || live.gw;
    const N = needs(I), out = [gwCatHTML(live.gw.category, N)];
    if (!live.gwWells && (live.err.gw || live.gw?.stale)) out.push(`<p class="muted">Live well trend unavailable (${esc(live.err.gw || live.gw.error || 'timed out')}). The site score keeps the mandal category snapshot.</p>`);
    else if (!live.gwWells) out.push(spin('Live well trend is loading in the background (12 s deadline). The provisional score uses the mandal category snapshot.'));
    if(wells.errors?.length)out.push(`<p class="validation">Partial source coverage: ${esc(wells.errors.join('; '))}</p>`);
    const best = nearestGW(wells);
    const st = (wells.stations || []).filter(s => s.latest || s.qc).filter(s => s.d <= I.radius).slice(0, 10);
    if (best) {
      const dd = dryDepth(best), tr = best.trend30;
      out.push(`<div class="gwbest" style="--c:${depthColor(dd)}">
        <div class="gb-h">Best reading · <b>${esc(best.name)}</b> <span class="tag">${esc(SRC_LABEL[best.source] || best.source)}</span> <span class="muted">${fmtKm(best.d)}</span></div>
        <div class="gb-main"><b style="color:${depthColor(best.latest?.depth)}">${n1(best.latest?.depth)} m</b><span>below ground on ${fmtDate(best.latest?.t)} <small>(${ageTxt(best.age_days)})</small>${tr != null ? `<br><small class="${tr > 0.3 ? 'down' : tr < -0.3 ? 'up' : ''}">${tr > 0.3 ? `▼ fell ${n1(tr)} m` : tr < -0.3 ? `▲ rose ${n1(-tr)} m` : '≈ steady'} over 30 days</small>` : ''}</span>${spark(best.monthly)}</div>
        <div class="gb-range">${best.deepest && best.shallowest?.depth != null
          ? `Dry season <b>${n1(best.deepest.depth)} m</b> · wet season <b>${n1(best.shallowest.depth)} m</b> <small>(${best.monthly?.length || 0} months of readings)</small>`
          : best.deepest
            ? `Dry-season low <b>${n1(best.deepest.depth)} m</b> <small>(wet-season shallowest not in telemetry)</small>`
            : best.dry_est != null ? `Dry season ≈ <b>${n1(best.dry_est)} m</b> <small>(estimated: today + the ${n1(wells.seasonal_swing_m)} m typical seasonal drop at ${wells.seasonal_swing_n} nearby wells with a year of readings)</small>`
            : '<small>Single reading: no seasonal range.</small>'} ${badge(dd <= 15 ? true : dd <= 30 ? null : false, dd <= 15 ? 'Shallow' : dd <= 30 ? 'Moderate' : 'Deep')}</div>
        ${best.last_year && best.latest?.depth != null ? `<div class="gb-range">Same time last year: <b>${n1(best.last_year.depth)} m</b> <small class="${best.latest.depth - best.last_year.depth > 0.3 ? 'down' : ''}">(${best.latest.depth >= best.last_year.depth ? `${n1(best.latest.depth - best.last_year.depth)} m deeper now` : `${n1(best.last_year.depth - best.latest.depth)} m shallower now`})</small></div>` : ''}
        <div class="gb-range"><small>${esc(best.well_type || '')}${best.tehsil ? ` · ${esc(best.tehsil)} mandal` : ''}${best.agency ? ` · ${esc(best.agency)}` : ''}</small></div>
      </div>`);
    const yoy = (wells.stations || []).filter(s => s.latest && !s.qc && s.last_year && s.age_days <= 30 && s.d <= I.radius).map(s => s.latest.depth - s.last_year.depth);
    if (yoy.length >= 3) {
      const m = [...yoy].sort((a, b) => a - b)[Math.floor(yoy.length / 2)], deeper = yoy.filter(x => x > 0.3).length;
      out.push(`<p>Across ${yoy.length} wells within ${I.radius} km the water table is ${m >= 0 ? `<b>${n1(m)} m deeper</b>` : `<b>${n1(-m)} m shallower</b>`} than this time last year (median); ${deeper} of ${yoy.length} are more than 0.3 m deeper.</p>`);
    }
    } else if (live.gwWellsSnap?.fromSnapshot && stationsUsableForGroundwaterScore(wells.stations || []).length === 0) {
      const within = (wells.stations || []).filter((s) => Number.isFinite(s.d) && s.d <= GW_SNAP_RADIUS_KM);
      if (!within.length) {
        out.push(`<p class="muted">No well data within ${GW_SNAP_RADIUS_KM} km — regional estimate used (same rule as Strong cap when no scored wells).</p>`);
      } else {
        const reasons = [...new Set(within.map((s) => groundwaterScoreRejectReason(s)).filter(Boolean))];
        const detail = reasons.length === 1 ? reasons[0] : reasons.join('; ');
        out.push(`<p class="muted">${within.length} well(s) within ${GW_SNAP_RADIUS_KM} km but none pass scoring (≤${GW_SCORE_MAX_AGE_DAYS}-day readings, valid depth, no QC flag) — ${detail}. Regional estimate used; Strong is capped.</p>`);
      }
    } else if (live.gwWells) out.push(`<p class="muted">No groundwater station with a usable reading within ${wells.radius_km || I.radius} km.</p>`);
    if (st.length) out.push(`<table class="cmp mini gwt"><thead><tr><th>Station</th><th>km</th><th>Now, m</th><th>Date</th><th title="▼ deeper (falling water table), ▲ shallower; over 30 days, or against the same date last year (1 y)">Change</th></tr></thead><tbody>
      ${st.map(s => s.latest ? `<tr class="${s === best ? 'sel' : ''} ${s.age_days > 120 || s.qc ? 'stale' : ''}" title="${esc(s.qc || (s.shallowest ? `Range ${n1(s.shallowest.depth)}–${n1(s.deepest.depth)} m over ${s.monthly?.length || 0} months` : ''))}"><th>${esc(s.name)}<small> ${esc(SRC_LABEL[s.source] || s.source)}${s.qc ? ' · ⚠ noisy' : ''}</small></th><td>${n1(s.d)}</td><td><b style="color:${depthColor(s.latest.depth)}">${n1(s.latest.depth)}</b></td><td>${fmtDate(s.latest.t, true)}</td><td>${chg(s)}</td></tr>`
        : `<tr class="stale"><th>${esc(s.name)}<small> ${esc(SRC_LABEL[s.source] || s.source)} · ⚠ ${esc(s.qc)}</small></th><td>${n1(s.d)}</td><td colspan="3">readings rejected</td></tr>`).join('')}</tbody></table>`);
    if (live.gwWellsSnap?.snapshotStale) {
      out.push(`<p class="validation">Groundwater wells snapshot is ${live.gwWellsSnap.snapshotAgeDays ?? '60+'} days old (as of ${esc(String(live.gwWellsSnap.asOf || '').slice(0, 10))}). Scores use that dated pack, not today’s telemetry.</p>`);
    }
    if (live.gwWells) out.push(`<p class="hint">Depth to water at government monitoring wells within ${I.radius} km: ${(wells.sources || []).map(s => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a>`).join(' · ')}. Telemetry readings are cleaned (spikes and sign errors removed; “now” is the median of the last 3 days). The highlighted station is selected by distance and age. Live wells update this Water detail panel and the final water score when they return.</p>`);
    return out.join('');
  }

  function gwCatHTML(c, N) {
    const ds = c?.district_summary;
    const distTxt = ds ? `${esc(ds.district)} district: ${ds.safe} of ${ds.units} units safe${ds.semi_critical ? `, ${ds.semi_critical} semi-critical` : ''}${ds.critical ? `, ${ds.critical} critical` : ''}${ds.over_exploited ? `, ${ds.over_exploited} over-exploited` : ''}${ds.saline ? `, ${ds.saline} saline` : ''}; ${n1(ds.stage_pct)}% extracted district-wide.` : '';
    if (!c?.category) return `<div class="gwcat" style="--c:#9aa0a6"><p><b>Mandal groundwater category unavailable</b> (the CGWB assessment server did not answer). ${distTxt}</p>${ds ? `<p class="hint">Confirm the mandal's category with the state Ground Water Department. <a class="src" href="${esc(ds.source_url)}" target="_blank" rel="noopener">${esc(ds.source)} ↗</a></p>` : ''}</div>`;
    const label = c.displayCategory || c.category;
    const k = String(c.category).toLowerCase().replace(/\s+/g, '-');
    const color = { safe: '#188038', 'semi-critical': '#f9ab00', critical: '#e8710a', 'over-exploited': '#d93025', saline: '#8e24aa' }[k] || '#5f6368';
    const unused = (c.available_ham ?? 0) - (c.draft_ham ?? 0);
    const plantHam = N.waterM3Day * I.days / 1e4;
    const irrHam=live.rain?waterPlan(I,live.rain).irrigationYr/1e4:null; // m³ → hectare-metres, using the same monthly balance.
    return `<div class="gwcat" style="--c:${color}">
      <div class="gc-h"><span class="gc-badge">${esc(label)}</span><span>${c.from_district ? `<b>Every unit in ${esc(c.district)} district</b> is safe, so this mandal is too` : `<b>${esc(c.unit)}</b> mandal, ${esc(c.district)}`} · CGWB ${c.year} assessment${c.listed === false ? ' · not listed in Annexure IV(A) — verify' : ''}</span></div>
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
    const g = nearestGW(live.gw); if (g) out.push(`Best groundwater station: ${g.name} (${SRC_LABEL[g.source] || g.source}), ${g.d} km, ${g.latest.depth} m on ${g.latest.t ? String(g.latest.t).slice(0, 10) : 'undated'}${g.deepest ? `, dry-season ${g.deepest.depth} m` : ''}`);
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
    if(k==='route'){
      // Shell route select: map onto deliveryMode when a concrete route id is chosen.
      I.route=v;
      if(v&&v!=='best'){I.deliveryMode=v;I.manualOverrides={...I.manualOverrides,deliveryMode:true,route:true};}
      else I.manualOverrides={...I.manualOverrides,route:true};
      I=normaliseInputs(I);setDraft(pt,I,null);
      progress.calculating();paintProgress();
      clearTimeout(renderTimer);renderTimer=setTimeout(()=>{
        render();
        document.dispatchEvent(new CustomEvent('route-changed',{detail:{route:I.deliveryMode||v}}));
      },0);
      return;
    }
    setPath(k,v);I.manualOverrides={...I.manualOverrides,[k]:true};I=normaliseInputs(I);setDraft(pt,I,null);
    clearTimeout(renderTimer);renderTimer=setTimeout(render,t.type==='checkbox'||t.tagName==='SELECT'?0:250);
  };
  function paintWhatIf() {
    const box=el.querySelector('#m88-money-what-if');
    if(!box)return;
    const state=Object.keys(shocks).length?moneyWhatIf(lastA,shocks):{};
    const template=document.createElement('template');
    template.innerHTML=whatIfHTML(vm,state);
    // Keep the active range element in the DOM throughout pointer and keyboard drags.
    for(const input of box.querySelectorAll('[data-m88-whatif]')){
      const next=template.content.querySelector(`[data-m88-whatif="${input.dataset.m88Whatif}"]`);
      if(input.type==='checkbox')input.checked=next.checked;
      else {input.value=next.value;input.previousElementSibling.innerHTML=next.previousElementSibling.innerHTML;}
    }
    box.querySelector('.m88-result').replaceWith(template.content.querySelector('.m88-result'));
  }
  function changeShock(input) {
    if(shocks.badYear){
      const {price,grass,out}=moneyWhatIf(lastA,shocks);
      shocks={price,grass,out};
    }
    shocks[input.dataset.m88Whatif]=input.type==='checkbox'?input.checked:Number(input.value);
    paintWhatIf();
  }
  function recordTodo(id,patch) {
    I.evidence.todos={...I.evidence.todos,[id]:{...I.evidence.todos?.[id],...patch}};
    render();
  }
  el.oninput=e=>{if(e.target.dataset.m88Whatif)changeShock(e.target);else changeInput(e);};
  el.onchange=async e=>{
    const t=e.target, d=t.dataset;
    if(d.m88Whatif){changeShock(t);return;}
    if(d.m88OwnProject){
      const id=d.m88OwnProject;
      const extra=new Set(I.ownProjectExtraIds||[]);
      const include=new Set(I.ownProjectIncludeIds||[]);
      if(t.checked){extra.add(id);include.delete(id);}
      else{extra.delete(id);include.add(id);}
      I.ownProjectExtraIds=[...extra];
      I.ownProjectIncludeIds=[...include];
      I.manualOverrides={...I.manualOverrides,ownProjectExtraIds:true,ownProjectIncludeIds:true};
      I=normaliseInputs(I);setDraft(pt,I,null);render();
      return;
    }
    if(d.m88Todo){recordTodo(d.m88Todo,{done:t.checked});return;}
    if(d.m88Proof){
      const file=t.files?.[0];if(!file)return;
      try {const ref=await saveProof(file);if(isActive())recordTodo(d.m88Proof,ref);}
      catch{if(isActive())toast('The proof file could not be stored in this browser.');}
      return;
    }
    if(d.m88CheckProof){
      const file=t.files?.[0];if(!file)return;
      const factorId=d.m88CheckProof;
      try{
        const ref=await saveProof(file);
        if(!isActive())return;
        I.evidenceFactorProofs={
          ...(I.evidenceFactorProofs||{}),
          [factorId]:{...ref,status:'Confirmed',addedAt:new Date().toISOString()},
        };
        I=withConfirmedFactors(I);
        setDraft(pt,I,el._scenario?.snapshot);
        render();
        toast(`Confirmed ${factorId.split(':').pop()}`);
      }catch{if(isActive())toast('The proof file could not be stored in this browser.');}
      return;
    }
    if(t.hasAttribute('data-industry-category')){industryFilter.category=t.value;render();return;}
    if(t.hasAttribute('data-industry-role')){industryFilter.role=t.value;render();return;}
    if(t.hasAttribute('data-land-mode')){landView.mode=t.value;landView.selected=null;render();return;}
    if(t.hasAttribute('data-m88-radius')&&t.value==='custom'){
      const label=el.querySelector('.m88-custom');label.hidden=false;label.querySelector('input').focus();return;
    }
    if(t.hasAttribute('data-rad-custom')||t.hasAttribute('data-m88-radius')){
      landView.selected=null;I.radius=clampRadius(t.value);setDraft(pt,I,el._scenario?.snapshot);fitDone=false;framedPinKey='';frameForced=true;render();return;
    }
    if(t.dataset.m88Compare){
      if(t.dataset.m88Compare==='left')compareLeft=t.value;
      else compareRight=t.value;
      const panel=el.querySelector('[data-analysis-view="site"]');
      if(panel&&vm&&lastA)panel.innerHTML=siteHTML(vm,lastA,{}, {compareLeft,compareRight});
      applyAnalysisView(el,'site');
      return;
    }
    if(d.k)changeInput(e);
  };
  el.addEventListener('toggle', e => {
    const d = e.target; if (!d.matches?.('details[data-sec]')) return;
    d.open ? open.add(d.dataset.sec) : open.delete(d.dataset.sec);
    store.set('feasOpen', [...open]);
    if(d.dataset.sec==='workbench'&&d.open)scheduleWorkbench();
  }, true);
  el.onclick = e => {
    const stepBtn = e.target.closest?.('[data-m88-tpd-step]');
    // Require a real step control (harness stubs often return the same node from closest()).
    if (stepBtn && stepBtn.dataset?.m88TpdStep != null && stepBtn.dataset.m88TpdStep !== '') {
      e.preventDefault?.();
      const delta = Number(stepBtn.dataset.m88TpdStep) || 0;
      const input = el.querySelector('input[data-k="tpd"]');
      const next = Math.max(1, Math.min(100, Math.round((Number(input?.value) || I.tpd || 15) + delta)));
      I = normaliseInputs({ ...I, tpd: next });
      setDraft(pt, I, el._scenario?.snapshot);
      render();
      return;
    }
    const ledgerRow = e.target.closest?.('[data-m88-ledger-row]');
    if (ledgerRow?.dataset?.m88LedgerRow) {
      e.preventDefault?.();
      ledgerDetailId = ledgerRow.dataset.m88LedgerRow;
      const panel = el.querySelector('[data-analysis-view="ledger"]');
      if (panel) panel.innerHTML = ledgerHTML(vm, lastA, { sort: ledgerSort, detailId: ledgerDetailId });
      applyAnalysisView(el, 'ledger');
      selectedView = 'ledger';
      el.querySelector('#m88-ledger-detail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const b = e.target.closest('button, [data-m88-jump], [data-m88-tab]'); if (!b || b.dataset.act) return;
    const {m88Tab:tab,m88Jump:jump,m88Action:action,m88Preset:preset,m88DownloadProof:proofId,m88LedgerSort:ledgerSortBtn,m88LedgerClose:ledgerClose}=b.dataset;
    if (ledgerSortBtn) {
      ledgerSort = ledgerSortBtn;
      const panel = el.querySelector('[data-analysis-view="ledger"]');
      if (panel) panel.innerHTML = ledgerHTML(vm, lastA, { sort: ledgerSort, detailId: ledgerDetailId });
      return;
    }
    if (b.hasAttribute('data-m88-ledger-close')) {
      ledgerDetailId = null;
      const panel = el.querySelector('[data-analysis-view="ledger"]');
      if (panel) panel.innerHTML = ledgerHTML(vm, lastA, { sort: ledgerSort, detailId: null });
      return;
    }
    const moneyRow = e.target.closest?.('[data-m88-money-row]');
    const paintMoney = () => {
      const panel = el.querySelector('[data-analysis-view="money"]');
      if (!panel || !vm || !lastA) return;
      const whatIfState = { ...(Object.keys(shocks).length ? moneyWhatIf(lastA, shocks) : {}), waterfallDetailId, loanState };
      panel.innerHTML = moneyHTML(vm, lastA, whatIfState, { loanState });
    };
    const readLoanForm = () => {
      const s = { ...(loanState.structure || defaultLoanStructure(lastA?.basisInputs || lastA?.inputs || I)) };
      for (const input of el.querySelectorAll('[data-m88-loan]')) {
        const key = input.dataset.m88Loan;
        if (key === 'repayment') s.repayment = input.value === 'sculpted' ? 'sculpted' : 'equal';
        else if (input.value !== '') s[key] = Number(input.value);
      }
      return s;
    };
    if (moneyRow?.dataset?.m88MoneyRow) {
      e.preventDefault?.();
      waterfallDetailId = moneyRow.dataset.m88MoneyRow;
      paintMoney();
      applyAnalysisView(el, 'money');
      selectedView = 'money';
      return;
    }
    if (b.hasAttribute('data-m88-money-row-close')) {
      waterfallDetailId = null;
      paintMoney();
      return;
    }
    if (b.hasAttribute('data-m88-loan-rerun')) {
      e.preventDefault?.();
      const structure = readLoanForm();
      const result = evaluateLoanStructure(lastA?.basisInputs || lastA?.inputs || I, structure);
      loanState = { structure, result, passers: null, noneMessage: null, ...result };
      paintMoney();
      return;
    }
    if (b.hasAttribute('data-m88-loan-find')) {
      e.preventDefault?.();
      toast('Searching loan structures…');
      const found = findPassingStructures(lastA?.basisInputs || lastA?.inputs || I);
      loanState = {
        structure: loanState.structure || defaultLoanStructure(lastA?.basisInputs || lastA?.inputs || I),
        result: found.baseline,
        passers: found.passers,
        noneMessage: found.message,
        ...found.baseline,
      };
      paintMoney();
      toast(found.none ? 'None in range' : `Found ${found.passers.length} structure(s) that pass`);
      return;
    }
    if (b.hasAttribute('data-m88-loan-reset')) {
      e.preventDefault?.();
      const structure = defaultLoanStructure(lastA?.basisInputs || lastA?.inputs || I);
      loanState = { structure, result: null, passers: null, noneMessage: null };
      paintMoney();
      return;
    }
    if (b.dataset.m88LoanApply != null) {
      e.preventDefault?.();
      const idx = Number(b.dataset.m88LoanApply);
      const pick = loanState.passers?.[idx];
      if (pick) {
        loanState = { structure: pick.structure, result: pick, passers: loanState.passers, noneMessage: null, ...pick };
        paintMoney();
      }
      return;
    }
    if (action === 'export-bank-pack-pdf') {
      if (!vm || !lastA || vm.decision?.moneyFinal === false) return;
      import('./bank-pack.js').then(({ downloadBankPackPdf }) => {
        if (!downloadBankPackPdf(vm, lastA, { loanState, live })) toast('Allow pop-ups to export the bank pack');
      });
      return;
    }
    if (action === 'export-bank-pack-xlsx') {
      if (!vm || !lastA || vm.decision?.moneyFinal === false) return;
      import('./bank-pack.js').then(({ downloadBankPackExcel }) => {
        downloadBankPackExcel(vm, lastA, { loanState, live });
        toast('Bank pack Excel downloaded');
      });
      return;
    }
    if (b.dataset.m88RouteShow) {
      e.preventDefault?.();
      I.route = b.dataset.m88RouteShow;
      I.manualOverrides = { ...I.manualOverrides, route: true };
      I = normaliseInputs(I);
      setDraft(pt, I, null);
      render();
      return;
    }
    if(tab||jump){
      e.preventDefault();
      const restored=switchView(tab||viewFor(jump));
      if(jump)jumpToAnalysis(jump);
      else if(!restored)el.closest?.('#panel-body')?.scrollTo({top:0,behavior:'instant'});
      return;
    }
    if(preset){
      shocks=preset==='bad-year'?{badYear:true}:preset==='price-drop'?{price:-10}:{};
      paintWhatIf();return;
    }
    if(action==='copy-link'){copy(siteLink(pt,location.href));return;}
    if(action==='map-layers'){document.getElementById('btn-layers')?.click();return;}
    if(proofId){
      const ref=I.evidence.todos?.[proofId];
      readProof(ref?.proofId).then(file=>{
        if(!isActive())return;
        if(file)download(file.name,file);
        else toast('This file is not available in this browser.');
      }).catch(()=>toast('This file is not available in this browser.'));
      return;
    }
    if(renderTimer&&(action==='save'||action==='export-inputs'||b.hasAttribute('data-save-scenario')||b.hasAttribute('data-export-report')||b.hasAttribute('data-export-brief')))render();
    if(action==='export-inputs'){
      downloadCSV('cbg-site-inputs.csv',toCSV(vm.workings.records,['field','value','unit','low','high','manual','confidence','method','source','dataDate']));return;
    }
    if (action==='save'&&!opts.siteId)opts.saveSite?.(pt);
    else if (action==='save'||b.hasAttribute('data-save-scenario')) {if(persistScenario(opts.siteId,I,el._scenario?.snapshot,el._scenario?.liveSnapshots)){refreshUserSites();toast('Scenario saved in this browser');}else toast('Scenario could not be saved');}
    else if(b.dataset.applyScenario){const row=workbenchRows?.find(r=>r.id===b.dataset.applyScenario);if(!row)return;I=normaliseInputs(structuredClone(row.inputs));render();toast(`Applied ${row.tpd} TPD / ${row.mode}; save explicitly to keep it.`);}
    else if(b.hasAttribute('data-export-scenarios')){if(!workbenchRows)return;const rows=workbenchRows.map(({inputs,warnings,resetQuotes,...r})=>({...r,warnings:warnings.join('; '),resetQuotes:resetQuotes.join('; ')}));downloadCSV('cbg-capacity-delivery-scenarios.csv',toCSV(rows,Object.keys(rows[0])));}
    else if(b.hasAttribute('data-export-napier-book')){const {rows,columns}=bookRows(napierBookFor(I,estimates.procurement));downloadCSV('napier-operating-book.csv',toCSV(rows,columns));}
    else if(b.hasAttribute('data-export-napier-villages')){downloadCSV('napier-start-here-villages.csv',napierVillagesCSV(estimates.napierGrid));}
    else if(b.hasAttribute('data-field-csv-pick')){el.querySelector('#field-csv-input')?.click();}
    else if(b.hasAttribute('data-field-csv-clear')){I.fieldPlots=[];setFieldPlotsData({type:'FeatureCollection',features:[]});setDraft(pt,I,el._scenario?.snapshot);render();toast('Field plots cleared');}
    else if(b.hasAttribute('data-use-actual-yield')){const y=+b.getAttribute('data-use-actual-yield');if(y>0){I.napierYield=y;I.manualOverrides={...I.manualOverrides,napierYield:true};setDraft(pt,I,el._scenario?.snapshot);render();toast(`Using actual yield ${y.toFixed(1)} t/acre`);}}
    else if (b.hasAttribute('data-export-report')) exportReport();
    else if (b.hasAttribute('data-export-brief')) exportBrief();
    else if (action==='export-site-brief-pdf'||b.hasAttribute('data-export-site-brief')) {
      if(!lastA||!vm)return;
      const html=siteBriefHTML(vm,lastA,{proofs:I.evidenceFactorProofs||{}});
      const w=window.open('','_blank');
      if(w){w.document.write(html);w.document.close();}
      else toast('Allow pop-ups to export the site brief');
      return;
    }
    else if (action==='toggle-napier-land') {
      const on = setNapierSiteToggle(!getNapierSiteToggle());
      applyNapierLandVisibility((desired) => setNapierLandVisible(desired));
      toast(on ? 'Napier land on' : 'Napier land off');
      render();
      return;
    }
    else if (b.dataset.m88CompareSort) {
      const key=b.dataset.m88CompareSort;
      if(compareSortKey===key)compareSortDir=compareSortDir==='asc'?'desc':'asc';
      else{compareSortKey=key;compareSortDir=key==='name'?'asc':'desc';}
      const panel=el.querySelector('[data-analysis-view="compare"]');
      if(panel&&vm&&lastA)panel.innerHTML=compareHTML(vm,lastA,{sites:store.get('userSites',[])||[],sortKey:compareSortKey,sortDir:compareSortDir});
      applyAnalysisView(el,'compare');
      return;
    }
    else if (b.dataset.m88DownloadCheckProof) {
      const id=b.dataset.m88DownloadCheckProof;
      const ref=I.evidenceFactorProofs?.[id];
      readProof(ref?.proofId).then(file=>{
        if(!isActive())return;
        if(file)download(file.name,file);
        else toast('This file is not available in this browser.');
      }).catch(()=>toast('This file is not available in this browser.'));
      return;
    }
    else if(b.hasAttribute('data-plant-boundary'))el.querySelector('[data-plant-file]').click();
    else if (b.hasAttribute('data-fit-site')) {showFocus(pt,I.radius,{...live,farms:I.farmParcels,plantParcel:I.plantParcel},{fit:true});}
    else if (b.hasAttribute('data-suggest-mix')) {const result=suggestMix(I);if(result.feasible){I.mix=result.mix;I=normaliseInputs(I);render();}toast(result.reason,6000);}
    else if (b.hasAttribute('data-add-farm')) {const name=prompt('Farm name');if(!name)return;const ll=prompt('Farm coordinates: latitude, longitude');if(!ll)return;const [lat,lon]=ll.split(',').map(Number);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<5||lat>38||lon<66||lon>99)return toast('Enter valid India coordinates');const acres=Number(prompt('Farm acres'));if(!(acres>0))return;I.farmParcels.push({name,lat,lon,acres,irrigableAcres:0});render();}
    else if (b.hasAttribute('data-import-farms')) el.querySelector('[data-farms-file]').click();
    else if (b.dataset.removeFarm!=null) {I.farmParcels.splice(+b.dataset.removeFarm,1);render();}
    else if (b.dataset.farmGw!=null) {const index=+b.dataset.farmGw,p=I.farmParcels[index];farmResults[index]='Loading…';render();load('groundwater',[+p.lon,+p.lat],{signal}).then(g=>{if(!isActive())return;const well=nearestGW(g);farmResults[index]=well?`${well.latest.depth.toFixed(1)} m below ground at ${well.name}, ${well.d.toFixed(1)} km away, dated ${well.latest.t.slice(0,10)}. Farm yield not established.`:'No usable monitoring well found.';render();}).catch(e=>{if(isActive()){farmResults[index]=e.message;render();}});}
    else if (b.dataset.rad) { landView.selected=null; I.radius = clampRadius(b.dataset.rad); setDraft(pt,I,el._scenario?.snapshot); fitDone = false; framedPinKey=''; frameForced = true; render(); }
    else if(b.hasAttribute('data-land-explorer')){landView.enabled=!landView.enabled;landView.selected=null;render();}
    else if(b.dataset.breakdown){
      switchView('workings');
      const proof=el.querySelector('details[data-score-proof]');if(proof){proof.open=true;el.querySelectorAll('[data-score-part]').forEach(n=>n.classList.toggle('highlighted',n.dataset.scorePart===b.dataset.breakdown));jumpToAnalysis('score-proof');}
    }
    else if (b.dataset.goto) {jumpToAnalysis(b.dataset.goto);}
    else if (b.hasAttribute('data-auto-reset')) {I.manualOverrides={};I.estimationVersion='reset';render();}
    else if (b.hasAttribute('data-reset')) { I = normaliseInputs(); render(); }
    else if (b.hasAttribute('data-retry-land')) {delete live.err.land;RETRY.land();render();}
    else if (b.dataset.retrySource&&RETRY[b.dataset.retrySource]) {delete live.err[b.dataset.retrySource];RETRY[b.dataset.retrySource]();paintProgress();}
    else if (b.hasAttribute('data-cancel-sources')) cancelSources();
    else     if (b.hasAttribute('data-industry-sort')) {
      industryFilter.sort = b.dataset.industrySort || 'km';
      industryFilter.dir = b.dataset.industryDir || 'asc';
      render(); return;
    }
    else if (b.hasAttribute('data-industry-map')) { toggleFocusMaster('focusIndustry', true); toast('Pin industries overlay on — toggle from Map layers'); }
    else if (b.hasAttribute('data-industry-refresh')) {loadIndustries(true);loadUtilities(true);}
    else if (b.hasAttribute('data-industry-export')) {const rows=currentIndustryRows(live,pt,I.radius).map(r=>({name:r.name,category:r.profile.label,role:r.profile.role,lat:r.point?.[1],lon:r.point?.[0],distance_km:r.distanceKm,status:r.status,activity:r.activity,potential_residues:r.profile.residues,source:r.sourceUrl,source_date:r.sourceDate,location_precision:r.locationPrecision}));downloadCSV('industry-leads.csv',toCSV(rows,['name','category','role','lat','lon','distance_km','status','activity','potential_residues','source','source_date','location_precision']));}
    else if (b.hasAttribute('data-retry-osm')) { delete live.err.osm; render(); loadOsm(true); }
    else if (b.hasAttribute('data-ai')) {
      open.add('ai');
      runResearch(pt, I.tpd, live.place, context(), (e = '') => { aiErr = e; if (isActive()) render(); },signal);
      if(action==='research')jumpToAnalysis('ai');
    }
  };

  function switchView(next){
    // UI 9.4-S: To-do merged into Checks.
    if(next==='todo')next='checks';
    const root=el.closest?.('#panel-body'),changed=next!==selectedView;
    if(root)viewScroll[selectedView]=root.scrollTop;
    selectedView=next;applyAnalysisView(el,next);
    // Phone peek hides tab bodies — raise to half so Ledger/Checks content is visible.
    raiseSheetForContent('half');
    if(changed){
      applyTabPreset(next);
      syncAtlasState({pin:pt,tab:next,route:I.deliveryMode||lastA?.basisRoute||null,zoom:app.map?.getZoom?.()});
    }
    if(changed&&next==='money')scheduleWorkbench();
    if(changed&&root&&viewScroll[next]>0){root.scrollTop=viewScroll[next];return true;}
    return false;
  }
  // Initial site-mode map preset for Decision.
  applyTabPreset(selectedView);
  function navigateAnalysis(e){if(!isActive())return;const restored=switchView(viewFor(e.detail?.section||'overview'));if(restored&&e.detail?.tab)e.detail.restored=true;}
  document.addEventListener('analysis-navigate',navigateAnalysis);
  function paintProgress(){if(!isActive())return;const host=el.querySelector('[data-analysis-progress]');if(host){const expanded=host.querySelector?.('details')?.open;host.innerHTML=progressHTML(progress.snapshot());if(expanded){const d=host.querySelector('details');if(d)d.open=true;}}}
  // Each source check has its own abort signal, a timeout and an epoch. A retry or forced refresh
  // supersedes the older request, whose late answer is discarded instead of overwriting newer data.
  const SCORING_RETRY_ATTEMPTS = 3;
  function trackedRetry(kind, work, opts = {}) {
    const extra = SCORING_RETRY_ATTEMPTS - 1;
    const budgetMs = TASK_MS[kind] || 90000;
    const deadline = Date.now() + budgetMs;
    const attempt = async (n) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw Object.assign(new Error(`Source check timed out after ${Math.round(budgetMs / 1000)} s`), { name: 'TimeoutError' });
      }
      try {
        return await tracked(kind, work, { ...opts, maxMs: remaining });
      } catch (e) {
        if (n < extra && e?.name !== 'AbortError' && e?.name !== 'CancelledError' && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, Math.min(400 * (n + 1), deadline - Date.now())));
          return attempt(n + 1);
        }
        throw e;
      }
    };
    return attempt(0);
  }
  function tracked(kind,work,{queue=true,maxMs=null}={}){
    taskCtl.get(kind)?.abort(new DOMException('Superseded by a newer request','AbortError'));
    const ctl=new AbortController(),epoch=taskEpoch[kind]=(taskEpoch[kind]||0)+1,current=()=>taskEpoch[kind]===epoch;
    taskCtl.set(kind,ctl);
    const onMain=()=>ctl.abort(signal.reason);signal.addEventListener('abort',onMain,{once:true});
    const limitMs = (maxMs ?? TASK_MS[kind]) || 90000;
    const timer=setTimeout(()=>ctl.abort(Object.assign(new Error('Source check timed out after '+Math.round(limitMs/1000)+' s'),{name:'TimeoutError'})),limitMs);
    const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',onMain);if(taskCtl.get(kind)===ctl)taskCtl.delete(kind);};
    const run=async()=>{progress.start(kind);paintProgress();return work(ctl.signal);};
    const job=queue?siteJob(run,ctl.signal):run();
    return job.then(value=>{
      cleanup();if(!current())throw new DOMException('Superseded by a newer request','AbortError');
      progress.calculating();progress.settle(kind,sourceState(value));paintProgress();return value;
    },e=>{
      cleanup();const reason=ctl.signal.aborted?ctl.signal.reason:e,err=reason instanceof Error?reason:e;
      if(current()&&!signal.aborted&&err?.name!=='AbortError'){progress.calculating();progress.settle(kind,err.name==='CancelledError'?'skipped':'unavailable',err.message||'Unavailable');paintProgress();}
      throw err;
    });
  }
  const allScoreInputsIn=()=>scoreInputsReady({progress:progress.snapshot(),live})&&routesSettled();
  // On a slow network the user sees one early estimate, then the final score: not a number that
  // creeps with every late source.
  const queueRender=()=>{if(!isActive()||renderTimer)return;if(earlyShown&&!allScoreInputsIn()){paintProgress();return;}if(pointerHeld){renderPending=true;return;}renderTimer=setTimeout(render,lastA?400:60);};
  const failed=(k,e)=>{if(!isActive()||e?.name==='AbortError')return;if(live[k]?.fromSnapshot){live[k]={...live[k],stale:true,error:e.message||String(e)};}else{live.err[k]=e.message||String(e);}queueRender();};
  // ---- live data ----
  const done = (k, p) => p.then(v => { if(!isActive())return;live[k] = v;delete live.err[k]; noteSourceSuccess(k); queueRender(); }).catch(e=>failed(k,e));
  // One bounded server query reports partial failures; retry is user-controlled.
  const loadOsm = (force=false) => trackedRetry('osm',s=>osmAround(pt,{signal:s,force})).then(v=>{if(!isActive())return;rawOsm=v;live.osm=mergeUtilities(v,live.utilities);delete live.err.osm;noteSourceSuccess('osm');queueRender();}).catch(e=>failed('osm',e));
  const loadLivestock=(force=false)=>tracked('livestock',s=>livestockAround(pt,{signal:s,force})).then(v=>{if(!isActive())return;live.livestock=v;delete live.err.livestock;queueRender();}).catch(e=>failed('livestock',e));
  const loadCensus=()=>loadSnapshot('livestock').then(e=>{if(!isActive())return;live.livestockCensus=censusFor(e?.data,live.place);queueRender();}).catch(()=>{});
  const loadIndustries=(force=false)=>tracked('industries',s=>industryData('industries',pt,{radius:50,state:live.place?.state||'',district:live.place?.district||'',signal:s,force})).then(d=>{document.dispatchEvent(new CustomEvent('industry-records',{detail:{records:d?.records||[]}}));if(isActive()){live.industries={...d,origin:'live'};delete live.err.industries;noteSourceSuccess('industries');queueRender();}}).catch(e=>failed('industries',e));
  const loadUtilities=(force=false)=>tracked('utilities',s=>industryData('industry-utilities',pt,{radius:50,signal:s,force})).then(d=>{if(isActive()){live.utilities=d;live.osm=mergeUtilities(rawOsm,d);delete live.err.utilities;noteSourceSuccess('utilities');queueRender();}}).catch(e=>failed('utilities',e));
  const loadPlace=()=>trackedRetry('place',s=>load('place',pt,{signal:s})).then(p => {
    if(!isActive())return;
    live.place = p;delete live.err.place;noteSourceSuccess('place');loadCensus();
    ensureCropMixLoading();
    loadIndustries();
    const g = opts.reanalyse && gaFromPlace(p, pt);
    if (g && el._token === token) Object.assign(opts, opts.reanalyse(g.code, g.how, p,I.ownPlantId));
    queueRender();
  }).catch(e => { if(isActive()&&e?.name!=='AbortError'){live.err.place = e.message || String(e); loadIndustries();queueRender();} });
  const loadWells=(force=false)=>tracked('gw',s=>load('groundwater',pt,{signal:s,force})).then(g=>{if(!isActive())return;live.gwWells=g;live.gw={...(live.gw||{}),...g,stations:live.gw?.stations||g.stations};delete live.err.gw;noteSourceSuccess('gw');queueRender();}).catch(e=>failed('gw',e));
  const RETRY={place:loadPlace,land:()=>done('land',tracked('land',s=>landStats(pt,{radii:RADII,signal:s,force:true}))),gw:()=>loadWells(true),rain:()=>done('rain',tracked('rain',s=>rainfall(pt,{signal:s}))),flood:()=>done('flood',tracked('flood',s=>flood(pt,{signal:s}))),soil:()=>done('soil',tracked('soil',s=>soil(pt,{signal:s}))),osm:()=>loadOsm(true),livestock:()=>loadLivestock(true),utilities:()=>loadUtilities(true),industries:()=>loadIndustries(true),routes:()=>{routeKey='';scheduleRoutes();}};
  function cancelSources(){for(const [kind,ctl] of [...taskCtl])ctl.abort(Object.assign(new Error('Cancelled. Retry this source when needed.'),{name:'CancelledError'}));}
  function exportBrief(){
    if(!lastA)return;
    const md=briefMarkdown(lastA,{site:{lat:pt[1],lon:pt[0],label:live.place?.display||''},sources:el._scenario?.snapshot?.sources||{},live});
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([md],{type:'text/markdown'}));a.download='cbg-feasibility-brief.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  function exportReport(){
    const srcNote = sourceFailureNote(live);
    const report={site:{lat:pt[1],lon:pt[0]},...el._scenario,generatedAt:new Date().toISOString(),notice:'Screening assessment. Unknown inputs are not approvals. GA residual capacity caps GAIL offtake on the CGD and cascade routes only.',...(srcNote ? { sourceGaps: srcNote } : {})};
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));a.download='cbg-site-assessment.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  el.addEventListener('change',async e=>{
    const t=e.target;
    if(t.dataset.guaranteeStatus){
      I.guaranteeStatus={...(I.guaranteeStatus||{}),[t.dataset.guaranteeStatus]:t.value};
      setDraft(pt,I,el._scenario?.snapshot);render();return;
    }
    if(t.id==='field-csv-input'||t.hasAttribute('data-import-field-csv')){
      try{
        const file=t.files?.[0];if(!file)return;
        if(file.size>2e6)throw new Error('Field CSV exceeds 2 MB');
        const parsed=parseFieldDataCSV(await file.text());
        I.fieldPlots=mergeFieldPlots(I.fieldPlots||[],parsed.plots);
        setFieldPlotsData(fieldPlotsGeoJSON(I.fieldPlots));
        setDraft(pt,I,el._scenario?.snapshot);render();
        toast(`Imported ${parsed.plots.length} field plots${parsed.errors.length?`; ${parsed.errors.length} row warnings`:''}`);
      }catch(err){toast(err.message,5000);}
      t.value='';return;
    }
    if(t.hasAttribute('data-plant-file')){try{const file=t.files[0];if(!file)return;if(file.size>2e6)throw new Error('Boundary exceeds 2 MB');const j=JSON.parse(await file.text()),g=j.geometry||j.features?.[0]?.geometry||j;if(g.type!=='Polygon'||!g.coordinates?.[0]?.every(c=>c.length>=2&&c.every(Number.isFinite)&&Math.abs(c[0])<=180&&Math.abs(c[1])<=90))throw new Error('Import a WGS84 GeoJSON Polygon');I.plantParcel=g;render();}catch(err){toast(err.message,5000);}return;}
    if(!t.hasAttribute('data-farms-file'))return;
    try{const file=t.files[0];if(!file)return;if(file.size>2e6)throw new Error('Farm import exceeds 2 MB');const parcels=parseFarmRecords(JSON.parse(await file.text()));I=normaliseInputs({...I,farmParcels:[...I.farmParcels,...parcels]});render();toast(`Imported ${parcels.length} farm parcels; verify area and irrigation.`);}catch(err){toast(err.message,5000);}
  });
  document.addEventListener('research-provider-changed',render);
  document.addEventListener('research-unlocked',render);
  document.addEventListener('scoring-model-changed',render);
  document.addEventListener('focus-prefs-changed',onFocusPrefs);
  function estimateFarms(){
    if(!live.gwWells&&!live.gw&&!live.err.gw)return;
    for(const p of I.farmParcels){
      const key=`${p.lon},${p.lat}`;if(farmQueries.has(key))continue;farmQueries.add(key);
      const apply=(g,label)=>{if(!isActive())return;const index=I.farmParcels.findIndex(f=>`${f.lon},${f.lat}`===key);if(index<0)return;
        const current=I.farmParcels[index],G=groundwaterEstimate(g);
        if(!I.manualOverrides?.[`farmParcels.${index}.waterLevelM`])current.waterLevelM=G.depth;
        if(!I.manualOverrides?.[`farmParcels.${index}.boreYieldLpm`])current.boreYieldLpm=100;
        if(!I.manualOverrides?.[`farmParcels.${index}.irrigableAcres`]&&!current.irrigableAcres)current.irrigableAcres=Math.round(current.acres*.65);
        current.waterEstimate={...G,scope:label};farmResults[index]=`${label}: estimated level ${G.depth} m (${G.low}–${G.high}), ${G.n} wells. Irrigable area and 100 L/min discharge are untested planning scenarios.`;
      };
      const wellSrc=live.gwWells||live.gw;
      apply({stations:(wellSrc?.stations||[]).filter(s=>Number.isFinite(s.lon)&&Number.isFinite(s.lat)).map(s=>({...s,d:km([+p.lon,+p.lat],[s.lon,s.lat])}))},'Regional fallback at farm coordinates');
      if((wellSrc?.stations||[]).filter(s=>s.latest&&!s.qc&&Number.isFinite(s.lon)&&Number.isFinite(s.lat)&&km([+p.lon,+p.lat],[s.lon,s.lat])<20).length>=3)continue;
      siteJob(()=>load('groundwater',[+p.lon,+p.lat],{signal}),signal).then(g=>{apply(g,'Farm-coordinate monitoring estimate');if(isActive())render();}).catch(e=>{if(isActive()){const index=I.farmParcels.findIndex(f=>`${f.lon},${f.lat}`===key);if(index>=0)farmResults[index]+=` Lookup unavailable: ${e.message}`;render();}});
    }
  }
  function download(name,blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
  function downloadCSV(name,text){download(name,new Blob([text],{type:'text/csv'}));}
  function scheduleWorkbench(){
    if((selectedView!=='money'&&!open.has('workbench'))||!isActive()||workbenchRows)return;
    clearTimeout(workbenchTimer);const epoch=++workbenchEpoch;
    workbenchTimer=setTimeout(async()=>{
      try{const {buildScenarioRows,scenarioSummaries}=await import('./scenario-workbench.js');if(!isActive()||epoch!==workbenchEpoch)return;
        const rows=await buildScenarioRows(structuredClone(I),{...live},{...opts.analysis},researchCached(pt,I.tpd),{signal,current:()=>isActive()&&epoch===workbenchEpoch});
        if(!rows||!isActive()||epoch!==workbenchEpoch)return;workbenchRows=rows;
        const box=el.querySelector('[data-workbench]');if(box)box.innerHTML=scenarioTable(rows);
        vm=analysisViewModel(lastA,{place:live.place,progress:progress.snapshot(),history,workbenchRows});
        const sizes=el.querySelector('[data-m88-sizes]');if(sizes)sizes.innerHTML=sizesHTML(vm);
        const best=el.querySelector('#m88-money-best-size');if(best)best.outerHTML=bestSizeHTML(vm);
        if(el._scenario?.snapshot)el._scenario.snapshot.scenarios={assessedAt:new Date().toISOString(),model:estimates.version,rows:scenarioSummaries(rows)};
      }catch(e){if(isActive()&&epoch===workbenchEpoch){for(const box of el.querySelectorAll?.('[data-workbench], [data-m88-sizes], #m88-money-best-size')||[])box.innerHTML=`<p class="err">${esc(e.message)}</p>`;}}
    },200);
  }
  function scheduleRoutes(){
    if(!estimates||signal.aborted)return;
    const gas=opts.analysis?.cng?.f?.geometry?.coordinates;
    const destinations=[...(gas?[{id:'gas-cng',at:gas}]:[]),...estimates.procurement.zones.map(z=>({id:z.id,at:z.at}))].slice(0,24);
    const key=JSON.stringify(destinations);if(key===routeKey)return;routeKey=key;
    tracked('routes',async s=>{const r=await fetch('api/routes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({origin:pt,destinations}),signal:s});const d=await r.json();if(!r.ok)throw new Error(d.error||'Route matrix unavailable');return d;}).then(d=>{if(isActive()&&routeKey===key){live.routes=d;delete live.err.routes;noteSourceSuccess('routes');queueRender();}}).catch(e=>{if(routeKey===key)failed('routes',e);});
  }
  function scheduleAI(){clearTimeout(aiTimer); /* Paid research requires an explicit Run click. */}
  fetch('api/research-session',{signal}).then(r=>r.json()).then(d=>{if(d.unlocked&&isActive())document.dispatchEvent(new CustomEvent('research-unlocked',{detail:true}));}).catch(()=>{});

  function bootLiveSources() {
  // Start live lookups before the first full score render so a warm reopen is not
  // blocked behind evaluateSite + tab HTML. Score still waits for the same inputs.
  industrySnapshot({signal}).then(d=>{if(isActive()&&live.industries?.origin!=='live'){live.industries=d;queueRender();}}).catch(()=>{});
  // Static snapshot first: score can use mandal category without waiting for India-WRIS.
  trackedRetry('gwCategory', async () => {
    await loadGwCategoryPack(fetch);
    const category = await resolvePinCategory(pt, fetch);
    if (!category?.category) throw new Error('Groundwater category not resolved for this pin');
    return { category };
  }, { queue: false }).then(v => {
    if(!isActive())return;
    live.gwCategory=v.category;
    live.gw={...(live.gw||{}),category:v.category};
    delete live.err.gwCategory;
    queueRender();
  }).catch(e=>{if(isActive()){live.err.gwCategory=e.message||String(e);live.gw=live.gw||{category:null};queueRender();}});
  trackedRetry('gwWellsSnap',async()=>loadGwWellsSnapshot(),{queue:false}).then(pack=>{
    if(!isActive())return;
    const snap=gwFromSnapshot(pt,pack);
    live.gwWellsSnap={...snap,fromSnapshot:true,asOf:pack?.asOf||null,snapshotStale:snap.snapshotStale,snapshotAgeDays:snap.snapshotAgeDays};
    live.gw={...(live.gw||{}),stations:snap.stations,fromSnapshot:true,snapshotAsOf:pack?.asOf||null};
    delete live.err.gwWellsSnap;
    queueRender();
  }).catch(e=>{if(isActive()){live.err.gwWellsSnap=e.message||String(e);queueRender();}});
  // Prompt B: Napier tiles start at pin open and never wait in the live-API queue.
  bindNapierSite(pt);
  trackedRetry('napierGrid',()=>napierGridForPin(pt,{...I,napierLossPct:I.napierLossPct??10,signUpCapPct:I.signUpCapPct??15},opts.analysis||{}),{queue:false})
    .then(g=>{
      if(!isActive())return;
      live.napierGrid=g;live.napierCells=g.cells;delete live.err.napierGrid;
      setNapierLandData(g.geojson,g.zoneGeoJSON);
      applyNapierLandVisibility((desired) => setNapierLandVisible(desired));
      if(Array.isArray(I.fieldPlots)&&I.fieldPlots.length)setFieldPlotsData(fieldPlotsGeoJSON(I.fieldPlots));
      queueRender();
    }).catch(e=>failed('napierGrid',e));
  // Wells start after place so a 12 s India-WRIS lookup cannot occupy the
  // shared upstream slots that reverse-geocode needs for the provisional score.
  loadPlace().finally(() => { if (isActive()) loadWells(); });
  loadUtilities();
  loadOsm();
  loadLivestock();
  done('land',trackedRetry('land',s=>landStats(pt,{radii:RADII,signal:s})));
  done('rain',tracked('rain',s=>rainfall(pt,{signal:s})));
  done('soil',tracked('soil',s=>soil(pt,{signal:s})));
  done('flood',tracked('flood',s=>flood(pt,{signal:s})));
  if(Array.isArray(I.fieldPlots)&&I.fieldPlots.length)setFieldPlotsData(fieldPlotsGeoJSON(I.fieldPlots));
  render();
  }

  bootLiveSources();
  // One small tile answers "is this pin in AP or Telangana?". If it cannot load, the bounding box
  // already checked at entry is enough: a failed file must not block the score.
  mandalFeatureAt(pt, { pad: 0 }).then(({ feature }) => {
    if (!panelAlive()) return;
    if (!feature) {
      mandalCoverage = { status: 'outside', message: OUTSIDE_MANDAL_MESSAGE };
      paintOutsideMandal();
      controller.abort();
      return;
    }
    mandalCoverage = { status: 'inside' };
    if (isActive()) queueRender();
  }).catch(() => {
    if (!panelAlive()) return;
    mandalCoverage = { status: 'inside' };
    if (isActive()) queueRender();
  });
  const deadlineTimer = setTimeout(() => { if (isActive()) { deadlinePassed = true; mandalCoverage = mandalCoverage.status === 'pending' ? { status: 'inside' } : mandalCoverage; queueRender(); } }, SCORE_DEADLINE_MS);
  signal.addEventListener('abort', () => clearTimeout(deadlineTimer), { once: true });
}

export const SRC_COL = { sugar_mill: '#a142f4', palm_mill: '#e8710a', distillery: '#c5221f', dairy: '#1e8e3e', substation: '#f9ab00', irrigation: '#12b5cb' };
