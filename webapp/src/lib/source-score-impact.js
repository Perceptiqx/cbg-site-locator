/**
 * Per-site counterfactual: would dropping/failing this source change the settled score?
 * Used to gate Strong → "Not yet verified" without a static exempt source list.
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
  routes: { key: 'routes', label: 'road routes' },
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

/** Remove or fail one source the way sensitivity / UI partial states do. */
export function applySourceCounterfactual(live, sourceKey, { analysis = null, analysisBaseline = null } = {}) {
  const L = structuredClone(live);
  if (sourceKey === 'siteRefresh' && analysisBaseline) {
    return { live: L, analysis: structuredClone(analysisBaseline) };
  }
  switch (sourceKey) {
    case 'utilities':
      delete L.utilities;
      L.err = { ...(L.err || {}), utilities: 'counterfactual unavailable' };
      if (L.osm) {
        L.osm = mergeUtilities(
          osmAroundFromApiBody({
            roads: L.osm.roads || [],
            lines: L.osm.lines || [],
            substations: (L.osm.substations || []).filter(() => false),
          }),
          null,
        );
      }
      break;
    case 'industries':
      delete L.industries;
      L.err = { ...(L.err || {}), industries: 'counterfactual unavailable' };
      break;
    case 'place':
      delete L.place;
      L.err = { ...(L.err || {}), place: 'counterfactual unavailable' };
      break;
    case 'land':
      delete L.land;
      delete L.landcoverAtPin;
      L.err = { ...(L.err || {}), land: 'counterfactual unavailable' };
      break;
    case 'osm':
      delete L.osm;
      L.err = { ...(L.err || {}), osm: 'counterfactual unavailable' };
      break;
    case 'gw':
    case 'groundwater':
      L.err = { ...(L.err || {}), gw: 'counterfactual timeout' };
      L.gwWells = null;
      if (L.gwWellsSnap?.stations?.length) {
        L.gw = {
          ...(L.gw || {}),
          stations: L.gwWellsSnap.stations,
          fromSnapshot: true,
        };
      } else {
        L.gw = { ...(L.gw || {}), stations: [] };
      }
      break;
    case 'gwWellsSnap':
      L.err = { ...(L.err || {}), gwWellsSnap: 'counterfactual missing' };
      delete L.gwWellsSnap;
      break;
    case 'flood':
      delete L.flood;
      L.err = { ...(L.err || {}), flood: 'counterfactual unavailable' };
      break;
    case 'soil':
      delete L.soil;
      L.err = { ...(L.err || {}), soil: 'counterfactual unavailable' };
      break;
    case 'rain':
      delete L.rain;
      L.err = { ...(L.err || {}), rain: 'counterfactual unavailable' };
      break;
    case 'routes':
      delete L.routes;
      L.err = { ...(L.err || {}), routes: 'counterfactual unavailable' };
      break;
    default:
      break;
  }
  return { live: L, analysis };
}

/**
 * @param {object} rawInputs evaluateSite inputs
 * @returns {{ delta: number, parts: Record<string, number>, wouldBlock: boolean }}
 */
export function scoreImpactCounterfactual(live, analysis, rawInputs, sourceKey, opts = {}) {
  const base = evaluateSite(rawInputs, live, analysis, null, {});
  const cfBag = applySourceCounterfactual(live, sourceKey, {
    analysis,
    analysisBaseline: opts.analysisBaseline,
  });
  const cf = evaluateSite(rawInputs, cfBag.live, cfBag.analysis ?? analysis, null, {});
  const b = roundedScore(base);
  const c = roundedScore(cf);
  const pb = parts100(base);
  const pc = parts100(cf);
  const parts = {};
  for (const k of PARTS) parts[k] = pc[k] - pb[k];
  const delta = c - b;
  const partMove = PARTS.some((k) => Math.abs(parts[k]) >= 2);
  const wouldBlock = Math.abs(delta) >= 1 || partMove;
  return { delta, parts, wouldBlock, baseScore: b, counterScore: c };
}

function taskNeedsImpactCheck(task, live) {
  if (!task) return false;
  if (UNSETTLED.has(task.state)) return true;
  if (live?.err?.[task.id]) return true;
  return false;
}

/**
 * Labels for sources whose partial/failure could change this pin's score (per-site, not a static list).
 * @param {{ progress?: object, siteRefreshFailed?: boolean, analysis?: object, analysisBaseline?: object }} meta
 */
export function pendingSourceVerificationLabels(live, analysis, rawInputs, progress, meta = {}) {
  const out = [];
  const tasks = progress?.tasks || [];
  for (const [id, { key, label }] of Object.entries(TASK_IMPACT)) {
    const task = tasks.find((t) => t.id === id);
    if (!taskNeedsImpactCheck(task, live)) continue;
    const r = scoreImpactCounterfactual(live, analysis, rawInputs, key);
    if (r.wouldBlock) out.push(label);
  }
  if (meta.siteRefreshFailed && meta.analysisBaseline) {
    const r = scoreImpactCounterfactual(live, analysis, rawInputs, 'siteRefresh', {
      analysisBaseline: meta.analysisBaseline,
    });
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