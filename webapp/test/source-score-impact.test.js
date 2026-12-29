import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApiReplayLiveBag } from './helpers/golden-eval-api-replay.mjs';
import {
  scoreImpactCounterfactual,
  scoreImpactAnalysisDrift,
  applySourceVerificationToAssessment,
  pendingSourceVerificationLabels,
} from '../src/lib/source-score-impact.js';
import { evaluateSite } from '../src/assessment.js';
import { mergeUtilities } from '../src/live/industries.js';
import { osmAroundFromApiBody } from '../src/live/osm-api-transform.js';
import { resetSubstationsCatalogForTests, setSubstationsCatalog } from '../src/power-substations.js';
import { km } from '../src/lib/geo.js';

const RAW = { tpd: 15, scoringModel: '9.3.1' };

function progressPartial(...ids) {
  return {
    tasks: ids.map((id) => ({ id, state: 'partial' })),
  };
}

test('pin A / Kondapalli: partial utilities and industries do not block Strong with success reference', async () => {
  for (const id of ['A', 'Kondapalli']) {
    const { live: successLive, analysis } = await buildApiReplayLiveBag(id);
    const live = structuredClone(successLive);
  const progress = progressPartial('utilities', 'industries');
    const labels = pendingSourceVerificationLabels(live, analysis, RAW, progress, { successLive });
    assert.deepEqual(labels, [], `${id} labels`);
    for (const key of ['utilities', 'industries']) {
      const r = scoreImpactCounterfactual(live, analysis, RAW, key, { successLive });
      assert.equal(r.wouldBlock, false, `${id} ${key} delta=${r.delta}`);
    }
  }
});

test('pin A / Kondapalli: failed place blocks as location with score unchanged in assessment patch', async () => {
  for (const id of ['A', 'Kondapalli']) {
    const { live: successLive, analysis } = await buildApiReplayLiveBag(id);
    const failed = structuredClone(successLive);
    delete failed.place;
    failed.err = { place: 'HTTP 503' };
    const progress = { tasks: [{ id: 'place', state: 'unavailable' }] };
    const labels = pendingSourceVerificationLabels(failed, analysis, RAW, progress, { successLive });
    assert.deepEqual(labels, ['location'], id);
    const A = evaluateSite(RAW, failed, analysis, null, {});
    const before = Math.round(A.score?.score ?? 0);
    applySourceVerificationToAssessment(A, labels);
    assert.match(A.decision.feasibility.outcome, /Not yet verified: location/);
    assert.equal(Math.round(A.score?.score ?? 0), before, `${id} score visible`);
  }
});

test('GW live timeout with snapshot stations: success reference keeps score — no block', async () => {
  const { live: successLive, analysis } = await buildApiReplayLiveBag('A');
  const live = structuredClone(successLive);
  live.gw = {
    ...(live.gw || {}),
    stations: live.gwWellsSnap?.stations || live.gw?.stations,
    fromSnapshot: true,
  };
  delete live.gwWells;
  live.err = { ...(live.err || {}), gw: 'Source check timed out after 12 s' };
  const progress = { tasks: [{ id: 'gw', state: 'unavailable' }] };
  const r = scoreImpactCounterfactual(live, analysis, RAW, 'gw', { successLive });
  assert.equal(r.delta, 0);
  assert.equal(r.wouldBlock, false);
  const labels = pendingSourceVerificationLabels(live, analysis, RAW, progress, { successLive });
  assert.deepEqual(labels, []);
});

test('H04: empty partial utilities vs filled utilities blocks via success reference', async () => {
  resetSubstationsCatalogForTests();
  setSubstationsCatalog({ type: 'FeatureCollection', features: [] });
  const { live: successLive, analysis, pt } = await buildApiReplayLiveBag('H04');
  const [lon, lat] = pt;
  const strip = structuredClone(successLive);
  strip.osm = osmAroundFromApiBody({
    roads: strip.osm?.roads || [],
    substations: [],
    lines: [],
    water: strip.osm?.water || [],
  });
  delete strip.utilities;
  strip.routes = null;
  const at = [lon + 0.03, lat];
  const uSS = {
    id: 'u1',
    name: 'Util SS',
    lat: at[1],
    lon: at[0],
    kv: 33,
    d: km(pt, at),
    kind: 'substation',
    voltage_kv: 33,
    voltages_kv: [33],
    at,
  };
  const withUtil = structuredClone(strip);
  withUtil.utilities = { substations: [uSS], lines: [], sources: [{ status: 'partial' }] };
  withUtil.osm = mergeUtilities(strip.osm, withUtil.utilities);
  withUtil.osm.substations = withUtil.osm.substations.map((s) => ({
    ...s,
    d: s.d ?? km(pt, s.at || [s.lon, s.lat]),
    kind: 'substation',
    voltage_kv: s.kv || s.voltage_kv || 33,
  }));

  const emptyPartial = {
    ...strip,
    utilities: { substations: [], sources: [{ status: 'partial' }] },
  };
  const progress = progressPartial('utilities');
  const labels = pendingSourceVerificationLabels(emptyPartial, analysis, RAW, progress, { successLive: withUtil });
  assert.ok(labels.includes('utility GIS'));
  const r = scoreImpactCounterfactual(emptyPartial, analysis, RAW, 'utilities', { successLive: withUtil });
  assert.equal(r.wouldBlock, true);
});

test('site refresh: analysis drift vs baseline blocks when GA index would move score', async () => {
  const { live, analysis } = await buildApiReplayLiveBag('A');
  const baseline = structuredClone(analysis);
  const shifted = structuredClone(analysis);
  if (shifted.ga?.code) shifted.ga.code = shifted.ga.code === '5.06' ? '9.68' : '5.06';
  const r = scoreImpactAnalysisDrift(live, RAW, shifted, baseline);
  if (Math.abs(r.delta) >= 1) {
    const labels = pendingSourceVerificationLabels(live, shifted, RAW, { tasks: [] }, {
      analysisBaseline: baseline,
    });
    assert.ok(labels.includes('site data refresh'));
  }
});

test('failed refresh with identical analysis index does not block', async () => {
  const { live, analysis } = await buildApiReplayLiveBag('A');
  const labels = pendingSourceVerificationLabels(live, analysis, RAW, { tasks: [] }, {
    siteRefreshFailed: true,
    successAnalysis: structuredClone(analysis),
  });
  assert.deepEqual(labels, []);
});

test('pin A recorded replay rounded score unchanged vs success overlay remove-path regression', async () => {
  const { live: successLive, analysis } = await buildApiReplayLiveBag('A');
  const r = scoreImpactCounterfactual(successLive, analysis, RAW, 'place', { successLive });
  assert.equal(r.delta, 0);
  assert.equal(r.wouldBlock, false);
});