/**
 * PR T1 evidence shots — deployed preview only.
 * PREVIEW_URL='https://….vercel.app' npx playwright test e2e/pr-t1-preview-shots.spec.js
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { gotoDirectSite } from './direct-site-entry.js';

const PREVIEW = process.env.PREVIEW_URL || '';
const SHA = (process.env.GITHUB_SHA || 'local').slice(0, 12);
const SHOT_DIR = process.env.PR_T1_SHOT_DIR
  || '/cursor/stores/bc-791e37ff-a460-429b-ad9f-8a32caa09585/media/pr-t1';

const SITES = [
  { name: 'pin-a', q: '16.875506,80.222448' },
  { name: 'vijayawada-centre', q: '16.5062,80.6480' },
  { name: 'guntur-centre', q: '16.3067,80.4365' },
  { name: 'mumbai-outside', q: '19.0760,72.8777' },
];

function ensureDirs() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
}

async function waitVerdict(page, timeoutMs = 90_000) {
  await page.waitForFunction(() => {
    const body = document.querySelector('[data-analysis-view="decision"], .m88-shell')?.textContent || '';
    if (/outside coverage|Andhra Pradesh and Telangana/i.test(body)) return true;
    if (/Checking live sources/i.test(body)) return false;
    const gauge = document.querySelector('[data-feature="decision-gauge-score"]');
    const peek = document.querySelector('.m88-peek-score');
    const text = `${gauge?.textContent || ''} ${peek?.textContent || ''}`;
    if (gauge && /\d/.test(text)) return true;
    const t = document.querySelector('#verdict-title, #decision-title')?.textContent?.trim() || '';
    return !!t && !/checking live sources/i.test(t);
  }, null, { timeout: timeoutMs });
}

for (const site of SITES) {
  test(`T1 shot ${site.name}`, async ({ page }) => {
    test.skip(!PREVIEW, 'PREVIEW_URL required');
    ensureDirs();
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoDirectSite(page, PREVIEW, site.q);
    const maxWait = site.name === 'mumbai-outside' ? 8_000 : 90_000;
    try {
      await waitVerdict(page, maxWait);
    } catch {
      /* capture hang / outside coverage as-is */
    }
    const file = `pr-t1-${SHA}-${site.name}.png`;
    const dest = path.join(SHOT_DIR, file);
    await page.screenshot({ path: dest, fullPage: false });
    const footer = await page.locator('#app-build').textContent().catch(() => '');
    expect(footer || '').not.toMatch(/ca55f74/i);
    if (site.name !== 'mumbai-outside') {
      expect(footer || '').toMatch(/Data as of/);
    }
    if (site.name === 'vijayawada-centre' || site.name === 'guntur-centre') {
      const shell = await page.locator('.m88-shell').innerText().catch(() => '');
      expect(shell).not.toMatch(/Site · Strong/i);
      expect(shell).toMatch(/Not yet verified:|Not feasible/i);
    } else if (site.name === 'mumbai-outside') {
      const body = await page.locator('#panel, #feasibility-panel, body').innerText().catch(() => '');
      expect(body).toMatch(/outside coverage|Andhra Pradesh and Telangana/i);
    }
  });
}