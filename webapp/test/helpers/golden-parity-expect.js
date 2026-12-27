/**
 * T1.1 3b — exact Node evaluateSite outcomes (fixtures + snapshots). Update only if product changes.
 */
/** Node api-replay stack (evaluateGoldenWithApiReplay) — UI parity target; not fixture-only GOLDEN_PARITY. */
export const REPLAY_PARITY = {
  A: {
    score: 84,
    verdict: 'Strong',
    marginKg: 24.11132684011283,
    baseCover: 1.62,
    badCover: 0.78,
    routeMode: 'trunk',
    parts100: { economics: 68, offtake: 88, feedstock: 98, water: 84, power: 80 },
  },
  Kondapalli: {
    score: 88,
    verdict: 'Strong',
    marginKg: 25.675880966824927,
    baseCover: 1.61,
    badCover: 0.78,
    routeMode: 'trunk',
    parts100: { economics: 86, offtake: 82, feedstock: 97, water: 84, power: 95 },
  },
  Guntur_centre: {
    score: 87,
    verdict: 'Feasible with conditions',
    marginKg: 25.327444170504684,
    baseCover: 1.68,
    badCover: 0.83,
    routeMode: 'cascade',
    parts100: { economics: 83, offtake: 80, feedstock: 97, water: 84, power: 100 },
  },
  Kolleru: {
    score: 63,
    verdict: 'Not feasible',
    marginKg: 20.63332395674731,
    baseCover: 1.18,
    badCover: 0.46,
    routeMode: 'trunk',
    parts100: { economics: 36, offtake: 82, feedstock: 63, water: 84, power: 70 },
  },
};

export const GOLDEN_PARITY = {
  A: {
    score: 87,
    vmScore: 87,
    verdict: 'Strong',
    marginKg: 25.383138946595174,
    baseCover: 1.67,
    badCover: 0.86,
    routeMode: 'trunk',
    parts100: { economics: 81, offtake: 87, feedstock: 98, water: 84, power: 80 },
  },
  Guntur_centre: {
    score: 87,
    vmScore: 87,
    verdict: 'Feasible with conditions',
    marginKg: 25.323355566376456,
    baseCover: 1.68,
    badCover: 0.83,
    routeMode: 'cascade',
    parts100: { economics: 82, offtake: 80, feedstock: 96, water: 84, power: 100 },
  },
  Kolleru: {
    score: 63,
    vmScore: null,
    verdict: 'Not feasible',
    marginKg: 20.682092871796378,
    baseCover: 1.18,
    badCover: 0.47,
    routeMode: 'trunk',
    parts100: { economics: 37, offtake: 82, feedstock: 63, water: 84, power: 70 },
  },
  Kondapalli: {
    score: 90,
    vmScore: 90,
    verdict: 'Strong',
    marginKg: 26.578976341289383,
    baseCover: 1.65,
    badCover: 0.85,
    routeMode: 'trunk',
    parts100: { economics: 94, offtake: 82, feedstock: 97, water: 84, power: 95 },
  },
};

export function partScores100(scoreParts) {
  const keys = ['economics', 'offtake', 'feedstock', 'water', 'power'];
  const out = {};
  for (const k of keys) out[k] = Math.round((scoreParts?.[k]?.v ?? 0) * 100);
  return out;
}

export function snapshotAssessment(A) {
  const C = A.basisEconomics || A.economics;
  const V = A.investment || {};
  return {
    score: A.score?.score,
    verdict: A.decision?.feasibility?.outcome,
    marginKg: C?.marginKg,
    baseCover: V.baseDebtCover ?? V.scenarios?.base?.minDscr,
    badCover: V.badYearDebtCover ?? V.scenarios?.downside?.minDscrPostRamp,
    routeMode: A.score?.parts?.offtake?.gail?.mode,
    parts100: partScores100(A.score?.parts),
  };
}