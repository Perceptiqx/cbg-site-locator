/**
 * Model 8.5 assessment fields — every scored/checked parameter carries provenance.
 * Shape: { value, unit, low, high, source, step: "live"|"cache"|"snapshot"|"estimate", fetchedAt, url }
 * NO SILENT GAPS: unknown is never scored as 0; estimates widen the range and label "estimated".
 */

export const SOURCE_STEPS = ['live', 'cache', 'snapshot', 'estimate'];
const CACHE_MAX_DAYS = 30;

const fin = v => Number.isFinite(v);
const iso = d => (d instanceof Date ? d : new Date(d || Date.now())).toISOString();

/** Build a rule-5 assessment field. Missing numeric values stay null (never coerced to 0). */
export function assessmentField({
  value = null,
  unit = '',
  low = null,
  high = null,
  source = '',
  step = 'estimate',
  fetchedAt = null,
  url = '',
  estimated = false,
} = {}) {
  const s = SOURCE_STEPS.includes(step) ? step : 'estimate';
  const v = fin(value) ? value : null;
  let lo = fin(low) ? low : v;
  let hi = fin(high) ? high : v;
  // Regional / planning estimates widen the band when bounds are missing.
  if ((s === 'estimate' || estimated) && fin(v)) {
    if (!fin(low)) lo = v * (v >= 0 ? 0.7 : 1.3);
    if (!fin(high)) hi = v * (v >= 0 ? 1.3 : 0.7);
  }
  if (fin(lo) && fin(hi) && lo > hi) [lo, hi] = [hi, lo];
  return {
    value: v,
    unit: unit || '',
    low: fin(lo) ? lo : null,
    high: fin(hi) ? hi : null,
    source: source || (s === 'estimate' ? 'Regional planning estimate' : ''),
    step: s,
    // Stable stamp when caller omits fetchedAt — avoids flaky deep-equal on pending gates.
    fetchedAt: fetchedAt != null ? iso(fetchedAt) : null,
    url: url || '',
    ...(estimated || s === 'estimate' ? { estimated: true } : {}),
  };
}

/** Age of a fetchedAt / checked_at stamp in days; null when unknown. */
export function fieldAgeDays(field, now = Date.now()) {
  const raw = field?.fetchedAt ?? field?.checked_at ?? field?.asOf;
  const t = typeof raw === 'number' && Number.isFinite(raw) ? raw : Date.parse(raw || '');
  return Number.isFinite(t) ? (now - t) / 864e5 : null;
}

/**
 * Resolve live → cache (≤ 30 d) → dated snapshot → regional estimate.
 * Each candidate is { value, unit?, low?, high?, source?, fetchedAt?, url?, step? }.
 * Returns an assessmentField; never invents a numeric 0 for a missing value unless estimateFn does.
 */
export function resolveFallbackChain(candidates = [], {
  estimateFn = null,
  unit = '',
  now = Date.now(),
  cacheMaxDays = CACHE_MAX_DAYS,
} = {}) {
  const list = (Array.isArray(candidates) ? candidates : []).filter(Boolean);

  const live = list.find(c => (c.step === 'live' || c.status === 'live' || c.status === 'updated') && fin(c.value));
  if (live) {
    return assessmentField({
      value: live.value, unit: live.unit || unit, low: live.low, high: live.high,
      source: live.source || 'Live upstream', step: 'live', fetchedAt: live.fetchedAt || now, url: live.url || '',
    });
  }

  const cache = list.find(c => {
    if (!(c.step === 'cache' || c.status === 'cached' || c.cached)) return false;
    if (!fin(c.value)) return false;
    const age = fieldAgeDays(c, now);
    return age == null || age <= cacheMaxDays;
  });
  if (cache) {
    return assessmentField({
      value: cache.value, unit: cache.unit || unit, low: cache.low, high: cache.high,
      source: cache.source || 'Last-good cache', step: 'cache', fetchedAt: cache.fetchedAt || now, url: cache.url || '',
    });
  }

  const snap = list.find(c => (c.step === 'snapshot' || c.status === 'snapshot' || c.snapshot) && fin(c.value));
  if (snap) {
    return assessmentField({
      value: snap.value, unit: snap.unit || unit, low: snap.low, high: snap.high,
      source: snap.source || `Dated snapshot${snap.snapshotDate ? ` (${snap.snapshotDate})` : ''}`,
      step: 'snapshot', fetchedAt: snap.fetchedAt || snap.snapshotDate || now, url: snap.url || '',
    });
  }

  if (typeof estimateFn === 'function') {
    const est = estimateFn() || {};
    return assessmentField({
      value: est.value ?? null, unit: est.unit || unit, low: est.low, high: est.high,
      source: est.source || 'Regional planning estimate (documented method)',
      step: 'estimate', fetchedAt: est.fetchedAt || now, url: est.url || '', estimated: true,
    });
  }

  // No value at any step — still return a labelled estimate shell (never score as 0 by implication).
  return assessmentField({
    value: null, unit, source: 'No live, cache or snapshot value; estimate unavailable',
    step: 'estimate', fetchedAt: now, estimated: true,
  });
}

/** True when a field has a usable numeric value (any step). */
export function hasUsableValue(field) {
  return fin(field?.value);
}

/** Source-panel label: never "No usable answer" when a value exists. */
export function fieldPanelLabel(field) {
  if (!field) return 'unavailable (unknown)';
  if (hasUsableValue(field)) {
    if (field.step === 'live') return `live${field.source ? ` · ${field.source}` : ''}`;
    if (field.step === 'cache') return `cached${field.fetchedAt ? ` · ${String(field.fetchedAt).slice(0, 10)}` : ''}`;
    if (field.step === 'snapshot') return `snapshot (${String(field.fetchedAt || field.source || 'dated').slice(0, 10)})`;
    return `estimated${field.source ? ` · ${field.source}` : ''}`;
  }
  return `unavailable (${field.source || 'no value'})`;
}

/** Enforce min p10↔p90 span (₹/kg). Widens the worse end. */
export function enforceMinSpan(p10, p90, minSpan = 0) {
  if (!fin(p10) || !fin(p90) || !(minSpan > 0)) return { p10, p90 };
  const invert = p10 > p90;
  const span = Math.abs(p90 - p10);
  if (span >= minSpan) return { p10, p90 };
  if (invert) return { p10, p90: p10 - minSpan };
  return { p10, p90: p10 + minSpan };
}

/** TPD band key for Location-cost scales: ≤8 / 8–20 / >20. */
export function tpdScaleBand(tpd) {
  const t = +tpd || 15;
  if (t <= 8) return 'lte8';
  if (t <= 20) return 'mid8to20';
  return 'gt20';
}

/** Resolve Location-cost ₹/kg band for this TPD, applying minSpan only when p10 ≠ p90. */
export function locationCostScale(scales, key, tpd) {
  const bandKey = tpdScaleBand(tpd);
  const fromBand = scales?.byTpd?.[bandKey]?.[key];
  const base = fromBand || scales?.[key];
  if (!base) return null;
  const flat = fin(base.p10) && fin(base.p90) && base.p10 === base.p90;
  // Flat calibration bands stay flat (no invented span) so scoring can drop them.
  if (flat) return { p10: base.p10, p90: base.p90, band: bandKey, key, flat: true };
  const minSpan = scales?.minSpan?.[key] ?? 0;
  return { ...enforceMinSpan(base.p10, base.p90, minSpan), band: bandKey, key, flat: false };
}

/** Map a linear value onto [0,1] using calibrated p10 (→1) and p90 (→0). Higher-is-better when invert. */
export function scaleByPercentiles(x, p10, p90, { invert = false, minSpan = 0 } = {}) {
  const band = enforceMinSpan(p10, p90, minSpan);
  p10 = band.p10; p90 = band.p90;
  if (!fin(x) || !fin(p10) || !fin(p90) || p10 === p90) return { value: 0.5, known: false };
  const lo = Math.min(p10, p90), hi = Math.max(p10, p90);
  let t = (x - lo) / (hi - lo);
  t = Math.max(0, Math.min(1, t));
  // Default: p10 scores 100, p90 scores 0 → lower x is better when p10 < p90.
  const betterLow = p10 < p90;
  let v = betterLow ? 1 - t : t;
  if (invert) v = 1 - v;
  return { value: v, known: true };
}
