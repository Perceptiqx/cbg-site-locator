import { expect } from '@playwright/test';

/** UI headline/gauge + engine snapshot from _lastScored (parity fields). */
export async function readUiAssessment(page) {
  return page.evaluate(({ partKeys }) => {
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim()
      || document.querySelector('.m88-peek-verdict')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim()
      || document.querySelector('.m88-peek-score')?.textContent?.trim() || '';
    const A = window.__atlas?._lastScored;
    const C = A?.basisEconomics || A?.economics;
    const V = A?.investment || {};
    const parts100 = {};
    for (const k of partKeys) {
      const p = A?.score?.parts?.[k];
      if (p) parts100[k] = Math.round((p.v ?? 0) * 100);
    }
    return {
      headline,
      gauge,
      engine: A ? {
        score: A.score?.score,
        verdict: A.decision?.feasibility?.outcome,
        marginKg: C?.marginKg,
        routeMode: A.score?.parts?.offtake?.gail?.mode || A.basisRoute?.mode,
        baseCover: V.baseDebtCover ?? V.scenarios?.base?.minDscr,
        badCover: V.badYearDebtCover ?? V.scenarios?.downside?.minDscrPostRamp,
        parts100,
      } : null,
    };
  }, { partKeys: ['economics', 'offtake', 'feedstock', 'water', 'power'] });
}

export function assertSnapshotParity(actual, expected, label) {
  const fields = ['score', 'marginKg', 'routeMode', 'baseCover', 'badCover'];
  for (const f of fields) {
    if (expected[f] == null) continue;
    if (f === 'marginKg' || f === 'baseCover' || f === 'badCover') {
      expect(Math.abs((actual[f] ?? 0) - expected[f]), `${label}.${f}`).toBeLessThan(0.02);
    } else {
      expect(actual[f], `${label}.${f}`).toBe(expected[f]);
    }
  }
  if (expected.parts100) {
    for (const [k, v] of Object.entries(expected.parts100)) {
      expect(actual.parts100?.[k], `${label}.parts100.${k}`).toBe(v);
    }
  }
}