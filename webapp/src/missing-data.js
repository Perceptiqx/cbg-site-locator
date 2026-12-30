/**
 * Model 8.5.1 — missing inputs become regional estimates (never low defaults);
 * decisive gaps block FEASIBLE via CAN'T DECIDE YET.
 */
import { assessmentField } from './assessment-field.js';

const fin = v => Number.isFinite(v);

/** Same empty shape for API error and empty/missing payloads. */
export function emptyLive(err = null) {
  return {
    place: null,
    land: null,
    gw: { stations: [], category: null, error: err || null },
    osm: { roads: [], lines: [], substations: [], error: err || null },
    flood: null,
    routes: null,
    soil: null,
    _empty: true,
    _error: err || null,
  };
}

/** Normalise failed fetch and empty body to the same structure. */
export function normaliseLivePayload(live, { error = null } = {}) {
  if (error || live == null || live === false) return emptyLive(error || 'fetch_failed');
  if (live._empty) return live;
  const landEmpty = !live.land || (!live.land.byRadius && !live.land.grid);
  const gwEmpty = !Array.isArray(live.gw?.stations) || live.gw.stations.length === 0;
  if (landEmpty && gwEmpty && !live.place && !live.osm) return emptyLive(live.error || 'empty');
  return live;
}

/** Regional Napier coverage prior when land cover is unavailable (mid-corridor irrigated). */
export const REGIONAL_NAPIER_COVERAGE = { value: 1.6, low: 1.0, high: 2.4, unit: '×', source: 'Regional irrigated-corridor prior (NTR/Krishna median planning)' };

/** Nearest-CGS × 1.35 regional cascade when no outlets and no injection. */
export function regionalCascadeKm(analysis, { detour = 1.35 } = {}) {
  const cgs = analysis?.cgs?.d;
  const cng = analysis?.cng?.d;
  const mother = analysis?.mother?.d;
  const base = fin(cgs) ? cgs : fin(cng) ? cng : fin(mother) ? mother : null;
  if (!fin(base)) {
    return assessmentField({
      value: 40 * detour, unit: 'km', low: 25, high: 80,
      source: 'Regional cascade prior (no CGS/CNG listed)', step: 'estimate',
      fetchedAt: new Date().toISOString(),
    });
  }
  const km = Math.max(0.1, base * detour);
  return assessmentField({
    value: km, unit: 'km', low: km / 1.35, high: km * 1.5,
    source: `Regional cascade: nearest ${fin(cgs) ? 'CGS' : 'CNG/mother'} ${base.toFixed(1)} km × ${detour}`,
    step: 'estimate', fetchedAt: new Date().toISOString(),
  });
}

/** Inputs that must be real/cache/snapshot (not pure estimate) before FEASIBLE is allowed. */
export function decisiveMissing(I, S) {
  const missing = [];
  const P = I?.estimates?.procurement?.selected;
  const landStep = I?.estimates?.coverage?.land || I?.landDataStep;
  const hasCoverage = fin(P?.coverage) && landStep && landStep !== 'estimate' && landStep !== 'unavailable';
  // Explicit regional-only coverage still counts as missing for the verdict.
  if (!hasCoverage && !(fin(I?.feedCoverage) && I?.feedCoverageSource === 'entered')) {
    if (!fin(P?.coverage) && !fin(I?.feedCoverage)) missing.push('Napier coverage');
    else if (landStep === 'estimate' || !landStep) missing.push('Napier coverage (estimated only)');
  }

  const A = I?.analysis || {};
  const hasInj = fin(A.tapoff?.d) || fin(A.cgs?.d);
  const hasOutlets = Array.isArray(A.cascadeOutlets) && A.cascadeOutlets.length > 0;
  const hasCng = fin(A.cng?.d) || fin(A.mother?.d);
  if (!hasInj && !hasOutlets && !hasCng) missing.push('injection/cascade access');

  const C = I?.basisEconomics || I?.economics || S?.strategy;
  const margin = C?.marginKg;
  if (!fin(margin)) missing.push('margin');

  return missing;
}

export function cantDecideVerdict(missing) {
  const list = missing.join(', ');
  return {
    outcome: 'CAN\'T DECIDE YET',
    headline: `CAN'T DECIDE YET — missing ${list}`,
    tone: 'amber',
    summary: `Coverage, offtake access or margin could not be taken from live/cache/snapshot data (${list}). Score uses regional estimates with a wider range — not a feasibility decision.`,
    missing,
  };
}
