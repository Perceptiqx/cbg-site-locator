/**
 * T1.1 3d — one live source off at a time; blocked request, UI names source, gate/part not falsely passed.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes, killLiveSourceRoutes, killBuildingsRoutes } from './helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';
import { ENGINE_SOURCES } from '../src/lib/source-trust.js';

const SOURCES = ENGINE_SOURCES.map((s) => ({ errKey: s.errKey, label: s.label }));

async function readSourceStatus(page) {
  return page.evaluate(() => {
    const checks = document.querySelector('[data-feature="decision-checks"], [data-feature="source-checks"]');
    const rows = checks ? [...checks.querySelectorAll('tbody tr, .source-row')].map((el) => el.textContent?.trim() || '') : [];
    const panel = document.getElementById('panel')?.innerText || '';
    return { rows, panel };
  });
}

for (const src of SOURCES) {
  test(`kill-switch ${src.errKey}`, async ({ page }) => {
    const blocked = [];
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (/\/api\/|\/data\//.test(u)) blocked.push(req.url());
    });
    page.on('response', (res) => {
      const u = res.url();
      if (res.status() >= 500 && /\/api\/|\/data\//.test(u)) blocked.push(`${res.status()} ${u}`);
    });

    await installGoldenFixtureRoutes(page, 'A');
    if (src.errKey === 'buildings') await killBuildingsRoutes(page);
    else await killLiveSourceRoutes(page, src.errKey);

    await gotoDirectSite(page, process.env.PREVIEW_URL || '', '16.875506,80.222448');
    await waitAssessmentSettled(page, { timeout: 240_000 }).catch(() => {});

    expect(blocked.length, `${src.errKey}: expect a blocked /api or /data request`).toBeGreaterThan(0);

    const { rows, panel } = await readSourceStatus(page);
    const blob = `${rows.join('\n')}\n${panel}`;
    expect(blob, `${src.label} unavailable in UI`).toMatch(new RegExp(`${src.label}|unavailable|could not`, 'i'));
    expect(blob).not.toMatch(/Checking live sources/i);

    if (src.errKey === 'routes') {
      expect(blob).not.toMatch(/Road routes.*\bpass\b/i);
    }
    if (src.errKey === 'buildings') {
      const gates = await page.evaluate(() => [...document.querySelectorAll('[data-feature="decision-gates"] tbody tr')].map((tr) => tr.textContent?.trim() || ''));
      const setback = gates.find((g) => /setback/i.test(g));
      if (setback) expect(setback).not.toMatch(/\bpass\b/i);
    }
  });
}