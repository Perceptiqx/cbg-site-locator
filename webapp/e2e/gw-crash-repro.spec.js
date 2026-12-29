/**
 * GW panel page-error check at fixed TZ coords (item 2).
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';

const SITES = [
  { name: 'tz-178900', q: '17.6500,78.9000' },
  { name: 'tz-174312', q: '17.4312,79.1123' },
  { name: 'tz-188271', q: '18.8210,78.7110' },
];

for (const s of SITES) {
  test(`GW settle ${s.name}`, async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', s.q);
    await page.waitForFunction(() => {
      const body = document.getElementById('panel')?.innerText || '';
      if (/outside coverage/i.test(body)) return true;
      return !/Checking live sources/i.test(body) && /Water|Decision|Not feasible|Strong|Feasible/i.test(body);
    }, null, { timeout: 180_000 });
    expect(pageErrors, pageErrors.join(' | ')).toEqual([]);
  });
}