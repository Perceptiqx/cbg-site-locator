/**
 * Vercel Deployment Protection bypass — same-origin only.
 *
 * Playwright `extraHTTPHeaders` attaches bypass headers to *every* request,
 * including fonts.gstatic / OpenFreeMap / open-meteo. Those hosts reject the
 * preflight (`x-vercel-*` not in Access-Control-Allow-Headers), which shows up
 * as console CORS errors and can block the liberty style fetch.
 *
 * Install on the Page (or BrowserContext) before navigation so only the
 * preview host gets the bypass headers.
 */
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
const PREVIEW = process.env.PREVIEW_URL || '';

function previewHost() {
  if (!PREVIEW) return '';
  try {
    return new URL(PREVIEW).host;
  } catch {
    return '';
  }
}

/** True when the request URL is the protected preview (or sibling *.vercel.app). */
export function isPreviewOrigin(url, host = previewHost()) {
  if (!host) return false;
  try {
    const u = new URL(url);
    return u.host === host || (u.hostname.endsWith('.vercel.app') && host.endsWith('.vercel.app'));
  } catch {
    return false;
  }
}

/**
 * @param {import('@playwright/test').Page | import('@playwright/test').BrowserContext} target
 */
export async function installSameOriginBypass(target) {
  if (!BYPASS || !PREVIEW) return;
  const host = previewHost();
  if (!host) return;
  await target.route('**/*', async (route) => {
    const req = route.request();
    if (!isPreviewOrigin(req.url(), host)) {
      await route.continue();
      return;
    }
    const headers = {
      ...req.headers(),
      'x-vercel-protection-bypass': BYPASS,
      'x-vercel-set-bypass-cookie': 'true',
    };
    await route.continue({ headers });
  });
}
