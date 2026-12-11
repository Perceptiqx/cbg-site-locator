/**
 * Theil–Sen median slope estimator.
 * For groundwater: x = year, y = pre-monsoon depth (m bgl); positive slope = declining table.
 */
export function theilSenSlope(points = []) {
  const pts = points
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  if (pts.length < 2) return null;
  const slopes = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j].x - pts[i].x;
      if (dx === 0) continue;
      slopes.push((pts[j].y - pts[i].y) / dx);
    }
  }
  if (!slopes.length) return null;
  slopes.sort((a, b) => a - b);
  const m = slopes.length;
  return m % 2 ? slopes[(m - 1) / 2] : (slopes[m / 2 - 1] + slopes[m / 2]) / 2;
}

/** Pre-monsoon window: April–June (months 4–6). */
export function preMonsoonPoints(readings = [], { minYear = null, maxYear = null } = {}) {
  const byYear = new Map();
  for (const r of readings) {
    const t = Date.parse(r.t || r.date || '');
    if (!Number.isFinite(t) || !Number.isFinite(r.depth)) continue;
    const d = new Date(t);
    const month = d.getUTCMonth() + 1;
    if (month < 4 || month > 6) continue;
    const year = d.getUTCFullYear();
    if (minYear != null && year < minYear) continue;
    if (maxYear != null && year > maxYear) continue;
    const bucket = byYear.get(year) || [];
    bucket.push(r.depth);
    byYear.set(year, bucket);
  }
  const median = a => {
    const s = [...a].sort((x, y) => x - y);
    const n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  };
  return [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, depths]) => ({ x: year, y: median(depths) }));
}

/**
 * Theil–Sen slope (m/yr) from same-season pre-monsoon readings.
 * Requires ≥5 distinct years; otherwise returns null (trend unknown).
 */
export function preMonsoonTheilSen(readings = [], opts = {}) {
  const nowY = new Date().getUTCFullYear();
  const points = preMonsoonPoints(readings, {
    minYear: opts.minYear ?? nowY - 9,
    maxYear: opts.maxYear ?? nowY,
  });
  if (points.length < 5) return { slopeMYr: null, years: points.length, points };
  const slope = theilSenSlope(points);
  return {
    slopeMYr: slope == null ? null : Math.round(slope * 1000) / 1000,
    years: points.length,
    points,
  };
}
