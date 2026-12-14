/**
 * Model 9.3 — human route labels for the SELECTED route (never basisRoute alone).
 * Pin A best: "Trunk + cascade (9 stations)".
 */
const fin = Number.isFinite;

/** Short pipe name for UI: Trunk / CGD. */
export function pipeShort(pipelineMode) {
  if (pipelineMode === 'cgd') return 'CGD';
  if (pipelineMode === 'trunk') return 'Trunk';
  return null;
}

/**
 * Display label for a route option / row.
 * Prefers selected route id / chosen blend; does not fall back to basisRoute.
 */
export function displayRouteLabel(opt) {
  if (!opt || typeof opt !== 'object') return null;
  const mode = opt.mode || opt.id;
  const k = fin(opt.cascadeStations) ? Math.round(opt.cascadeStations) : null;
  if (mode === 'blend' || String(opt.id || '').startsWith('blend-')) {
    const pipe = pipeShort(opt.pipelineMode) || (String(opt.id || '').includes('cgd') ? 'CGD' : 'Trunk');
    if (k != null && k > 0) return `${pipe} + cascade (${k} stations)`;
    return `${pipe} + cascade`;
  }
  if (mode === 'cascade' || opt.id === 'cascade') {
    if (k != null && k > 0) return `Cascade (${k} stations)`;
    return 'Cascade';
  }
  if (mode === 'trunk' || opt.id === 'trunk') return 'Trunk';
  if (mode === 'cgd' || opt.id === 'cgd') return 'CGD';
  if (opt.label && typeof opt.label === 'string') return opt.label;
  return mode || null;
}

/**
 * Resolve the selected route object from an assessment.
 * Order: I.route (if forced) → chosen / selectedRouteId → routePlan.chosen.
 */
export function selectedRouteOf(A) {
  if (!A) return null;
  const I = A.basisInputs || A.inputs || {};
  const rows = A.routes || [];
  const forced = I.route && I.route !== 'best' ? String(I.route) : null;
  if (forced) {
    const hit = rows.find(r => r.id === forced) || A.routePlan?.options?.find(o => o.id === forced);
    if (hit) return hit;
  }
  const id = A.selectedRouteId || rows.find(r => r.chosen)?.id || A.routePlan?.chosen?.id;
  if (id) {
    return rows.find(r => r.id === id)
      || A.routePlan?.options?.find(o => o.id === id)
      || null;
  }
  return rows.find(r => r.chosen) || A.routePlan?.chosen || null;
}

/** Selected-route display label for UI (Supply, Site, Decision, Compare). */
export function selectedRouteLabel(A) {
  return displayRouteLabel(selectedRouteOf(A));
}
