/**
 * Model 8.5.2 — dedicated health route (config maxDuration 10 was too short for live probes).
 * GET /api/health — snapshot ages. GET /api/health?live=1 — parallel per-source probes (8 s each).
 */
import { healthReport } from './_lib/site-health.js';
import { json } from './_lib/util.js';

export async function GET(req) {
  const url = new URL(req?.url || 'http://localhost/api/health', 'http://localhost');
  const live = url.searchParams.get('live') === '1';
  const report = await healthReport({ live });
  return json(report, { status: report.ok ? 200 : 503, cache: live ? 60 : 300 });
}

export default GET;
