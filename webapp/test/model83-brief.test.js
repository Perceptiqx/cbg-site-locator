import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { briefMarkdown, formatSourceLine } from '../src/summary-ui.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 16.88 + i * 0.01, lon: 80.25 + i * 0.01,
  latest: { depth: 6 + i * 0.2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * 0.2 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR', display: 'Subbayagudem' },
  land: {
    source: { title: 'ESA WorldCover', status: 'ok', date: '2021', url: 'https://esa-worldcover.org/en/data-access' },
    byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.6 }])),
  },
  gw: { stations: wells, category: { category: 'safe', year: 2025, source: 'CGWB', available_ham: 5000, draft_ham: 2500 }, sources: { title: 'CGWB wells', status: 'ok', date: '2026-11-25' } },
};
const analysis = {
  pt: [80.25026, 16.883361], score: 70, cng: { d: 4 }, cgs: { d: 30 },
  tapoff: { d: 0.9, f: { properties: { status: 'planned', name: 'MLV-7' } } },
  cascadeOutlets: Array.from({ length: 12 }, (_, i) => ({ d: 3 + i, name: `O${i}`, type: 'cng', absorptionKgDay: 1500, operator: 'BGL' })),
  cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 },
  villageKm: 1.2, habitation: { km: 1.2, basis: 'place' },
  flood: { handM: 0.1, drainDistanceKm: 1.78, waterBased: true, status: 'review', basis: 'water-HAND' },
};

test('Phase 10: formatSourceLine is readable without JSON dumps', () => {
  assert.equal(formatSourceLine('land', { title: 'ESA', status: 'ok', date: '2021', url: 'https://example.com' }),
    '- ESA · status ok · 2021 · https://example.com');
  assert.equal(formatSourceLine('note', 'plain text'), '- note: plain text');
  const nested = formatSourceLine('gw', [{ name: 'Well A', status: 'ok' }, { name: 'Well B', date: '2026-01-01' }]);
  assert.ok(!nested.includes('{'));
  assert.match(nested, /Well A/);
});

test('Phase 10: reference-site brief snapshot — investment, gates, power unresolved, sources', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5', villageKm: 1.2, setbackBasis: 'place' }, live, analysis, null, { withSensitivity: true });
  // Force power unknown for the unresolved wording check when the fixture has no OSM lead.
  if (A.score.parts.power) {
    A.score.parts.power.status = 'unknown';
    A.score.parts.power.low = 0.05;
    A.score.parts.power.high = 0.95;
  }
  const md = briefMarkdown(A, {
    site: { lat: 16.883361, lon: 80.250260, label: 'Subbayagudem' },
    generatedAt: '2026-12-08T12:00:00+05:30',
    sources: {
      land: live.land.source,
      groundwater: live.gw.sources,
      messy: { nested: { should: 'not appear as JSON blob dump of everything' }, title: 'Industry layer', status: 'partial', date: '2026-11-30' },
    },
    live,
  });

  assert.match(md, /modelVersion 9\.1\.1/);
  assert.match(md, /## Investment case/);
  assert.match(md, /Equity IRR \(base\)/);
  assert.match(md, /## Evidence that triggered gates/);
  assert.match(md, /## Sources and dates/);
  assert.match(md, /ESA WorldCover · status ok · 2021/);
  assert.doesNotMatch(md, /"nested"/);
  assert.doesNotMatch(md, /JSON\.stringify/);
  assert.match(md, /Unresolved \(planning 5–95\)/);
  assert.match(md, /Power access score: Unresolved \(planning 5–95\)/);
  // Stable header for snapshot-ish regression
  assert.match(md, /Location: Subbayagudem \(16\.88336, 80\.25026\)/);
  assert.match(md, /Generated: 2026-12-08T12:00:00\+05:30 · modelVersion 9\.1\.1/);
});
