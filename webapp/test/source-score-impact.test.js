import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApiReplayLiveBag } from './helpers/golden-eval-api-replay.mjs';
import {
  scoreImpactCounterfactual,
  applySourceCounterfactual,
  pendingSourceVerificationLabels,
} from '../src/lib/source-score-impact.js';
import { evaluateSite } from '../src/assessment.js';
import { mergeUtilities } from '../src/live/industries.js';
import { osmAroundFromApiBody } from '../src/live/osm-api-transform.js';
import { resetSubstationsCatalogForTests, setSubstationsCatalog } from '../src/power-substations.js';
import { km } from '../src/lib/geo.js';

const RAW = { tpd: 15, scoringModel: '9.3.1' };

test('pin A / Kondapalli: partial utilities and industries do not change rounded score', async () => {
  for (const id of ['A', 'Kondapalli']) {
    const { live, analysis } = await buildApiReplayLiveBag(id);
    for (const key of ['utilities', 'industries']) {
      const r = scoreImpactCounterfactual(live, analysis, RAW, key);
      assert.equal(r.wouldBlock, false, `${id} ${key} delta=${r.delta}`);
      assert.equal(r.delta, 0, `${id} ${key}`);
    }
  }
});

test('pin A: place failure moves economics and blocks under impact rule', async () => {
  const { live, analysis } = await buildApiReplayLiveBag('A');
  const r = scoreImpactCounterfactual(live, analysis, RAW, 'place');
  assert.equal(r.delta, -2);
  assert.ok(r.parts.economics <= -8);
  assert.equal(r.wouldBlock, true);
});

test('production GW timeout counterfactual keeps snap stations on live.gw — no score change', async () => {
  const { live, analysis } = await buildApiReplayLiveBag('A');
  const { live: cf } = applySourceCounterfactual(live, 'gw');
  assert.ok(cf.gwWellsSnap?.stations?.length);
  assert.equal(cf.gw.stations?.length, cf.gwWellsSnap.stations.length);
  const r = scoreImpactCounterfactual(live, analysis, RAW, 'gw');
  assert.equal(r.delta, 0);
  assert.equal(r.wouldBlock, false);
});

test('H04 synthetic: partial utilities empty vs sole mapped SS moves score (fixture)', async () => {
  resetSubstationsCatalogForTests();
  setSubstationsCatalog({ type: 'FeatureCollection', features: [] });
  const { live, analysis, pt } = await buildApiReplayLiveBag('H04');
  const [lon, lat] = pt;
  const strip = structuredClone(live);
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
  const base = evaluateSite(RAW, emptyPartial, analysis, null, {});
  const full = evaluateSite(RAW, withUtil, analysis, null, {});
  const delta = Math.round(full.score.score) - Math.round(base.score.score);
  assert.ok(delta >= 1, `expected utilities SS to move score, got ${delta}`);
  const r = scoreImpactCounterfactual(withUtil, analysis, RAW, 'utilities');
  assert.equal(r.wouldBlock, true);
});

test('siteRefresh counterfactual replaces analysis with pre-refresh baseline', () => {
  const analysis = { ga: { code: '5.06' } };
  const baseline = { ga: { code: '9.68' } };
  const bag = applySourceCounterfactual({}, 'siteRefresh', { analysis, analysisBaseline: baseline });
  assert.equal(bag.analysis.ga.code, '9.68');
});

test('pin A recorded replay: failed refresh flag alone does not block without analysis drift', async () => {
  const { live, analysis } = await buildApiReplayLiveBag('A');
  const RAW_A = { tpd: 15, scoringModel: '9.3.1' };
  if (live.landcoverAtPin?.class != null) RAW_A.pinLandClass = live.landcoverAtPin.class;
  const labels = pendingSourceVerificationLabels(live, analysis, RAW_A, { tasks: [] }, {
    siteRefreshFailed: true,
    analysisBaseline: structuredClone(analysis),
  });
  assert.deepEqual(labels, []);
});