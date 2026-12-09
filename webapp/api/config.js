import { json } from './_lib/util.js';

/**
 * GET /api/config — research/industry flags.
 * Model 8.5.2: health lives here (Hobby ≤12 functions).
 *   GET /api/config?health=1         — snapshot ages
 *   GET /api/config?health=1&live=1  — parallel per-source probes (8 s each)
 *
 * Named GET export only — do not also default-export the handler. A default
 * Web Response return is treated as Node (req,res) and ignored, which hung
 * this function until the 60s maxDuration.
 *
 * Live probes dynamically import sibling handlers only when ?live=1.
 */
export async function GET(req) {
  const url = new URL(req?.url || 'http://localhost/api/config', 'http://localhost');
  if (url.searchParams.get('health') === '1' || url.searchParams.get('health') === 'true') {
    const live = url.searchParams.get('live') === '1';
    const { healthReport } = await import('./_lib/site-health.js');
    const report = await healthReport({ live });
    return json(report, { status: live || report.ok ? 200 : 503, cache: live ? 60 : 300 });
  }
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA
    || process.env.GITHUB_SHA
    || '').slice(0, 7) || 'local';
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
    version: {
      app: '1.0.0',
      model: '8.6',
      commit: sha,
      env: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
    },
    keysStored: 'server-environment-only',
  });
}
