/**
 * Per-site Strong gate: would a successful source (vs current partial/failed state) change the score?
 */
import { evaluateSite } from '../assessment.js';
import { mergeUtilities } from '../live/industries.js';
import { osmAroundFromApiBody } from '../live/osm-api-transform.js';

const PARTS = ['economics', 'offtake', 'feedstock', 'water', 'power'];

/** Progress task id → counterfactual key and verdict label. */
const TASK_IMPACT = {
  place: { key: 'place', label: 'location' },
  land: { key: 'land', label: 'land cover' },
  osm: { key: 'osm', label: 'local map' },
  utilities: { key: 'utilities', label: 'utility GIS' },
  industries: { key: 'industries', label: 'industries' },
  rain: { key: 'rain', label: 'climate' },
  soil: { key: 'soil', label: 'soil' },
  flood: { key: 'flood', label: 'flood' },
  gw: { key: 'gw', label: 'groundwater' },
};

const UNSETTLED = new Set(['partial', 'unavailable']);

function parts100(A) {
  const o = {};
  for (const k of PARTS) o[k] = Math.round((A.score?.parts?.[k]?.v ?? 0) * 100);
  return o;
}

function roundedScore(A) {
  return Math.round(A.score?.score ?? 0);
}

/** @deprecated remove-only path; kept for tests that inspect failure simulation shape */
export function applySourceCounterfactual(live, sourceKey, opts = {}) {
  return { live: liveWithSuccessfulSource(live, null, sourceKey), analysis: opts.analysis };
}

/**
 * Merge one source from the success-reference bag onto current live (what score would be if this source succeeded).
 */
export function liveWithSuccessfulSource(live, successLive, sourceKey) {
  if (!successLive) return structuredClone(live);
  const L = structuredClone(live);
  const err = { ...(L.err || {}) };
  switch (sourceKey) {
    case 'place':
      if (successLive.place) {
        L.place = structuredClone(successLive.place);
        delete err.place;
      }
      break;
    case 'land':
      if (successLive.land) L.land = structuredClone(successLive.land);
      if (successLive.landcoverAtPin) L.landcoverAtPin = structuredClone(successLive.landcoverAtPin);
      delete err.land;
      break;
    case 'osm':
      if (successLive.osm) {
        L.osm = structuredClone(successLive.osm);
        delete err.osm;
      }
      break;
    case 'utilities':
      if (successLive.utilities) {
        L.utilities = structuredClone(successLive.utilities);
        if (L.osm && successLive.osm) L.osm = structuredClone(successLive.osm);
        else if (L.osm) L.osm = mergeUtilities(L.osm, L.utilities);
        delete err.utilities;
      }
      break;
    case 'industries':
      if (successLive.industries) {
        L.industries = structuredClone(successLive.industries);
        delete err.industries;
      }
      break;
    case 'rain':
      if (successLive.rain) {
        L.rain = structuredClone(successLive.rain);
        L.weather = structuredClone(successLive.weather || successLive.rain);
        delete err.rain;
      }
      break;
    case 'soil':
      if (successLive.soil) {
        L.soil = structuredClone(successLive.soil);
        delete err.soil;
      }
      break;
    case 'flood':
      if (successLive.flood) {
        L.flood = structuredClone(successLive.flood);
        delete err.flood;
      }
      break;
    case 'routes':
      if (successLive.routes) {
        L.routes = structuredClone(successLive.routes);
        delete err.routes;
      }
      break;
    case 'gw':
    case 'groundwater':
      if (successLive.gw) {
        L.gw = { ...structuredClone(successLive.gw), stations: successLive.gw.stations || L.gw?.stations };
        delete err.gw;
      }
      break;
    default:
      break;
  }
  L.err = Object.keys(err).length ? err : undefined;
  if (L.err && !Object.keys(L.err).length) delete L.err;
  return L;
}

/**
 * Current (degraded) score vs score if `successLive` supplied this source successfully.
 */
export function scoreImpactCounterfactual(live, analysis, rawInputs, sourceKey, opts = {}) {
  const successLive = opts.successLive;
  const base = evaluateSite(rawInputs, live, analysis, null, {});
  if (!successLive) {
    const b = roundedScore(base);
    return { delta: 0, parts: {}, wouldBlock: false, baseScore: b, counterScore: b, noReference: true };
  }
  const uplifted = liveWithSuccessfulSource(live, successLive, sourceKey);
  const uplift = evaluateSite(rawInputs, uplifted, analysis, null, {});
  const b = roundedScore(base);
  const u = roundedScore(uplift);
  const pb = parts100(base);
  const pu = parts100(uplift);
  const parts = {};
  for (const k of PARTS) parts[k] = pu[k] - pb[k];
  const delta = u - b;
  const partMove = PARTS.some((k) => Math.abs(parts[k]) >= 2);
  const wouldBlock = Math.abs(delta) >= 1 || partMove;
  return { delta, parts, wouldBlock, baseScore: b, counterScore: u };
}

/** Site-data refresh: analysis index drift (failed harvest or remount after update). */
export function scoreImpactAnalysisDrift(live, rawInputs, analysisCurrent, analysisOther) {
  if (!analysisOther) {
    return { delta: 0, parts: {}, wouldBlock: false, baseScore: 0, counterScore: 0, noReference: true };
  }
  const base = evaluateSite(rawInputs, live, analysisCurrent, null, {});
  const other = evaluateSite(rawInputs, live, analysisOther, null, {});
  const b = roundedScore(base);
  const o = roundedScore(other);
  const pb = parts100(base);
  const po = parts100(other);
  const parts = {};
  for (const k of PARTS) parts[k] = po[k] - pb[k];
  const delta = o - b;
  const partMove = PARTS.some((k) => Math.abs(parts[k]) >= 2);
  const wouldBlock = Math.abs(delta) >= 1 || partMove;
  return { delta, parts, wouldBlock, baseScore: b, counterScore: o };
}

function taskNeedsImpactCheck(task, live) {
  if (!task) return false;
  if (UNSETTLED.has(task.state)) return true;
  if (live?.err?.[task.id]) return true;
  return false;
}

/**
 * @param {{ progress?: object, successLive?: object, siteRefreshFailed?: boolean, analysis?: object, analysisBaseline?: object, successAnalysis?: object }} meta
 */
export function pendingSourceVerificationLabels(live, analysis, rawInputs, progress, meta = {}) {
  const out = [];
  const tasks = progress?.tasks || [];
  const successLive = meta.successLive;
  for (const [id, { key, label }] of Object.entries(TASK_IMPACT)) {
    const task = tasks.find((t) => t.id === id);
    if (!taskNeedsImpactCheck(task, live)) continue;
    const r = scoreImpactCounterfactual(live, analysis, rawInputs, key, { successLive });
    if (r.wouldBlock) out.push(label);
  }
  const refreshOther = meta.successAnalysis ?? meta.analysisBaseline;
  if ((meta.siteRefreshFailed || meta.analysisBaseline) && refreshOther) {
    const r = scoreImpactAnalysisDrift(live, rawInputs, analysis, refreshOther);
    if (r.wouldBlock) out.push('site data refresh');
  }
  return out;
}

/** Patch decision when score stays visible but Strong is not verified. */
export function applySourceVerificationToAssessment(A, labels) {
  if (!labels?.length || !A?.decision?.feasibility) return;
  const F = A.decision.feasibility;
  if (F.gateFail) return;
  if (F.outcome === 'Not feasible' || F.outcome === 'NOT FEASIBLE') return;
  if (/^Not yet verified:/i.test(F.outcome)) return;
  const name = labels[0];
  const outcome = `Not yet verified: ${name}`;
  F.outcome = outcome;
  F.headline = outcome;
  A.decision.investigate = outcome;
  A.decision.title = outcome;
  A.decision.tone = 'amber';
}

/** Update per-source success reference as live sources settle (for impact checks). */
export function captureSourceSuccessReference(ref, live, kind) {
  if (!ref || !live) return ref;
  const next = ref === live ? structuredClone(live) : ref;
  switch (kind) {
    case 'place':
      if (live.place) next.place = structuredClone(live.place);
      break;
    case 'land':
      if (live.land) next.land = structuredClone(live.land);
      if (live.landcoverAtPin) next.landcoverAtPin = structuredClone(live.landcoverAtPin);
      break;
    case 'osm':
      if (live.osm) next.osm = structuredClone(live.osm);
      break;
    case 'utilities':
      if (live.utilities) {
        next.utilities = structuredClone(live.utilities);
        if (live.osm) next.osm = structuredClone(live.osm);
      }
      break;
    case 'industries':
      if (live.industries) next.industries = structuredClone(live.industries);
      break;
    case 'rain':
      if (live.rain) {
        next.rain = structuredClone(live.rain);
        next.weather = structuredClone(live.weather || live.rain);
      }
      break;
    case 'soil':
      if (live.soil) next.soil = structuredClone(live.soil);
      break;
    case 'flood':
      if (live.flood) next.flood = structuredClone(live.flood);
      break;
    case 'routes':
      if (live.routes) next.routes = structuredClone(live.routes);
      break;
    case 'gw':
      if (live.gw) next.gw = structuredClone(live.gw);
      break;
    default:
      break;
  }
  return next;
}