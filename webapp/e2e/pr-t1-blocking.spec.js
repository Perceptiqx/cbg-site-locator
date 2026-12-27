/**
 * Blocking browser checks: a site shows one score, on time, and it does not move afterwards.
 * Runs on the local build for every push; three of these sites also run on the live preview
 * when the PR is labelled ready-for-review.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';

const PREVIEW = process.env.PREVIEW_URL || '';
const FIRST_SCORE_MS = 15_000; // hard limit for the first number, early estimate included
const SETTLED_MS = 60_000;

const SITES = [
  { name: 'pin-a', q: '16.875506,80.222448' },
  { name: 'kondapalli', q: '16.668135,80.544983' },
  { name: 'vijayawada-centre', q: '16.5062,80.6480', neverStrong: true },
  { name: 'tz-gw-178900', q: '17.6500,78.9000' },
];

const read = page => page.evaluate(() => ({
  score: document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '',
  headline: document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '',
  settled: [...document.querySelectorAll('.progress-sources [data-status]')].filter(n => !['queued', 'loading'].includes(n.dataset.status)).length,
  total: document.querySelectorAll('.progress-sources [data-status]').length,
}));

for (const site of SITES) {
  test(`${site.name}: one score, on time, that stays put`, async ({ page }) => {
    test.setTimeout(150_000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await gotoDirectSite(page, `${PREVIEW || ''}/?site=${site.q}`);
    const t0 = Date.now();
    await expect.poll(async () => { const r = await read(page); return /\d/.test(r.score) || /Not feasible|could not be loaded/.test(r.headline); },
      { timeout: FIRST_SCORE_MS, message: 'a score or a plain reason within the limit' }).toBe(true);
    const seen = [];
    const end = Date.now() + SETTLED_MS;
    let last;
    while (Date.now() < end) {
      last = await read(page);
      const final = !/Early estimate/.test(last.headline);
      if (final && last.score && seen.at(-1) !== last.score) seen.push(last.score);
      if (last.total && last.settled === last.total && final) break;
      await page.waitForTimeout(250);
    }
    console.log(`${site.name}: ${JSON.stringify(last)} final scores seen ${seen.join(',')} · ${Date.now() - t0} ms`);
    expect(seen.length, `final score changed: ${seen.join(' → ')}`).toBeLessThanOrEqual(1);
    if (site.neverStrong) expect(last.headline).not.toMatch(/^Strong/);
    expect(errors).toEqual([]);
  });
}
