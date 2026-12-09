import { json } from './_lib/util.js';

/**
 * GET /api/config — research/industry flags.
 * Model 8.5.2: health lives here (Hobby ≤12 functions).
 *   GET /api/config?health=1         — snapshot ages
 *   GET /api/config?health=1&live=1  — parallel per-source probes (8 s each)
 *
 * Live probes HTTP-fetch sibling routes (see site-health-probes.js) so NFT never
 * bundles osm/landcover/groundwater/tiles into this function. Plain /api/config
 * must stay a light cold start — a 1.5 MB geotiff graph previously timed out at 60 s.
 */
export async function GET(req) {
  const url = new URL(req?.url || 'http://localhost/api/config', 'http://localhost');
  if (url.searchParams.get('health') === '1' || url.searchParams.get('health') === 'true') {
    const live = url.searchParams.get('live') === '1';
    // Dynamic import: health modules stay out of the plain-config evaluate path.
    // Probes are HTTP-only so NFT cannot pull geotiff/osm/tiles into this bundle.
    const { healthReport } = await import('./_lib/site-health.js');
    const report = await healthReport({ live });
    // Live probes hard-stop at 40 s and always return HTTP 200 with completed + "timed out".
    return json(report, { status: live || report.ok ? 200 : 503, cache: live ? 60 : 300 });
  }
  return json({
    research: {
      openai: !!process.env.OPENAI_API_KEY,
      anthropic: !!process.env.ANTHROPIC_API_KEY,
      passcode: !!process.env.RESEARCH_PASSCODE,
    },
    refresh: { gobardhan: true, gobardhanKvks: true, megha: true },
    industry: {
      tgrac: true, apiic: true, ocmms: 'public-report',
      udyam: !!process.env.DATA_GOV_API_KEY,
      fssai: !!process.env.FSSAI_INDUSTRY_FEED_URL,
      disclosures: !!process.env.INDUSTRY_DISCLOSURES_FEED_URL,
    },
    health: {
      path: '/api/config?health=1',
      livePath: '/api/config?health=1&live=1',
      pins: ['A', 'B', 'C'],
      model: '8.6',
      liveBudgetMs: 40000,
    },
    keysStored: 'server-environment-only',
  });
}

export default GET;
