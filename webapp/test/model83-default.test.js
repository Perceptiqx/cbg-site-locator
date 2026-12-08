import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCORING_MODEL,
  MODEL_81_VERSION,
  MODEL_82_VERSION,
  MODEL_83_VERSION,
  SCORE_MODEL_73,
  SCORING_MODELS,
  activeModelVersion,
  dismissLegacyModelBanner,
  getScoringModel,
  isLegacyScoringModel,
  normaliseScoringModel,
  resetScoringModelOverride,
  setScoringModel,
  shouldShowLegacyModelBanner,
} from '../src/config/scoring-mode.js';
import { evaluateSite } from '../src/assessment.js';
import { store } from '../src/lib/store.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 17 + i * 0.01, lon: 80 + i * 0.01,
  latest: { depth: 6 + i * 0.2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * 0.2 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.6 }])) },
  gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } },
};
const analysis = {
  pt: [80.25026, 16.883361], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 0.9 },
  cascadeOutlets: Array.from({ length: 12 }, (_, i) => {
    const d = 3 + i;
    return { id: `o${i}`, d, name: `O${i}`, type: 'cng', absorptionKgDay: 1500, lon: 80.25026 + d / 105, lat: 16.883361 };
  }),
  cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 },
  cascadePlants: [
    { id: 'p1', lon: 80.25026, lat: 16.883361, tpd: 10, status: 'Under Construction', name: 'UC plant' },
    { id: 'p2', lon: 80.27, lat: 16.90, tpd: 10, status: 'Planned', name: 'Planned plant' },
    { id: 'p3', lon: 80.28, lat: 16.87, tpd: 10, status: 'Under Construction', name: 'UC plant 2' },
  ],
};

function freshStore() {
  const data = new Map();
  globalThis.localStorage = {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
  resetScoringModelOverride();
  store.del('scoringModel');
  store.del('legacyModelBannerDismissed');
}

test('Phase 1: fresh store defaults to Model 8.3 with 8.2 features active', () => {
  freshStore();
  assert.equal(DEFAULT_SCORING_MODEL, '8.4');
  assert.equal(MODEL_83_VERSION, '8.4');
  assert.equal(MODEL_82_VERSION, '8.4');
  assert.equal(MODEL_81_VERSION, '8.4');
  assert.equal(getScoringModel(), '8.4');
  assert.equal(activeModelVersion(), '8.4');
  assert.equal(SCORING_MODELS['7.3l'].id, '7.3l');
  assert.equal(SCORING_MODELS['7.3l'].label, '7.3l');
  assert.equal(normaliseScoringModel('7.3k'), '7.3l');
  assert.equal(normaliseScoringModel('8.1'), '8.4');
  assert.equal(normaliseScoringModel('8.2'), '8.4');
  assert.equal(shouldShowLegacyModelBanner(), false);

  const A = evaluateSite({ tpd: 15 }, live, analysis);
  assert.equal(A.score.modelVersion, '8.4');
  assert.equal(A.estimate.version, '8.4');
  // 8.2 features: competition, radius ladder and interim/trunk path are live on default.
  assert.ok((A.inputs.cascadePlan?.competitorsConsidered ?? 0) >= 1, 'competition active on default 8.3');
  assert.ok(Array.isArray(A.inputs.cascadePlan?.ladder) && A.inputs.cascadePlan.ladder.length > 0, 'radius ladder active');
  assert.equal(A.inputs.deliveryMode, 'interim');
  assert.ok(A.score.strategy?.routes?.some(r => r.mode === 'trunk') || A.score.strategy?.bestRoute);
});

test('Phase 1: stored 7.3k keeps legacy 7.3l and shows the switch banner once', () => {
  freshStore();
  store.set('scoringModel', '7.3k');
  assert.equal(getScoringModel(), '7.3l');
  assert.equal(activeModelVersion(), SCORE_MODEL_73);
  assert.equal(isLegacyScoringModel(), true);
  assert.equal(shouldShowLegacyModelBanner(), true);

  const legacy = evaluateSite({ tpd: 15, scoringModel: '7.3l' }, live, analysis);
  assert.equal(legacy.score.modelVersion, SCORE_MODEL_73);
  assert.equal(legacy.inputs.cascadePlan?.competitorsConsidered ?? 0, 0, '7.3l does not run cascade competition');

  dismissLegacyModelBanner();
  assert.equal(shouldShowLegacyModelBanner(), false);
  assert.equal(getScoringModel(), '7.3l', 'dismiss does not migrate the model');

  setScoringModel('8.3');
  assert.equal(getScoringModel(), '8.4');
  assert.equal(shouldShowLegacyModelBanner(), false);
});
