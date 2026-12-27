/**
 * Wait until headline + gauge stop changing (not Provisional / Checking / Confirming).
 */
export async function waitAssessmentSettled(page, { stableMs = 2000, timeout = 180_000 } = {}) {
  await page.waitForFunction(({ stableMs: need }) => {
    const h = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const g = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    if (/Checking live sources|Confirming location|could not be confirmed/i.test(h)) {
      window.__assessSettle = null;
      return false;
    }
    if (/^Provisional\b/i.test(h)) {
      window.__assessSettle = null;
      return false;
    }
    if (!h.length) return false;
    const gateFail = /Not feasible/i.test(h);
    if (!gateFail && !/^\d+$/.test(g) && g !== '—') return false;
    const key = `${h}|${g}`;
    const now = Date.now();
    const prev = window.__assessSettle;
    if (!prev || prev.key !== key) {
      window.__assessSettle = { key, since: now };
      return false;
    }
    return now - prev.since >= need;
  }, { stableMs }, { timeout });
}