// Land accounting inside a catchment radius (Model 8.1). Candidate land is cultivated agricultural land only:
// buildings, roads and industry (built area), water, trees, rangeland and bare ground are removed because the class map
// already separates them; what remains inside crop pixels but is not farmed (roads, tracks, canals, bunds, farmsteads,
// small industrial plots, fallow) is removed with the explicit priors in `land_accounting`. Areas are km2 per class.
import { LAND_ACCOUNTING, FOM_CROPLAND_PRIOR } from './config/model-config.js';

const ACRES_PER_KM2 = 247.10538;
export const LAND_GROUPS = [
  { id: 'crop', label: 'Cropland (class map)', classes: [40] },
  { id: 'built', label: 'Buildings, roads and industry (built area)', classes: [50] },
  { id: 'water', label: 'Water and flooded vegetation', classes: [80, 90] },
  { id: 'trees', label: 'Trees', classes: [10] },
  { id: 'unused', label: 'Rangeland and bare ground (unused / non-agricultural)', classes: [30, 20, 60] },
  { id: 'other', label: 'Snow, ice and other', classes: [70] },
];
const sum = (area, classes) => classes.reduce((s, c) => s + (area?.[c] || 0), 0);

/** Class areas at `radius` from the satellite rings that were delivered. A ring the provider failed to return (for example a timed-out
 * request) is interpolated between its neighbours by circle area; beyond the outer or inside the inner ring the nearest ring is scaled by r2.
 * Returns null when no ring exists. `source` is 'observed' or 'interpolated' (still satellite-derived, not a prior). */
export function landAreaAt(byRadius, radius) {
  const rs = Object.keys(byRadius || {}).map(Number).filter(k => Number.isFinite(k) && byRadius[k]).sort((a, b) => a - b);
  if (!rs.length || !(radius > 0)) return null;
  if (byRadius[radius]) return { area: byRadius[radius], source: 'observed', from: [radius, radius] };
  const lo = [...rs].reverse().find(k => k < radius), hi = rs.find(k => k > radius), area = {};
  const classes = new Set([lo, hi].filter(k => k != null).flatMap(k => Object.keys(byRadius[k])));
  for (const c of classes) {
    if (lo != null && hi != null) { const f = (radius ** 2 - lo ** 2) / (hi ** 2 - lo ** 2), a = byRadius[lo][c] || 0, b = byRadius[hi][c] || 0; area[c] = a + (b - a) * f; }
    else { const k = lo ?? hi; area[c] = (byRadius[k][c] || 0) * (radius / k) ** 2; }
  }
  return { area, source: 'interpolated', from: [lo ?? null, hi ?? null] };
}

/** Cultivated and interested land inside `radiusKm`. `area` is the class-to-km2 map for that radius (null when land cover is unavailable);
 * `interestedShare` is the share of cultivated land that could be procured for Napier (conv[40] / 100). */
export function landAccount(area, radiusKm, interestedShare, got = null) {
  const L = LAND_ACCOUNTING, observed = !!area, circleKm2 = Math.PI * radiusKm * radiusKm;
  const groups = Object.fromEntries(LAND_GROUPS.map(g => [g.id, observed ? sum(area, g.classes) : null]));
  const mapped = observed ? Object.values(area).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0) : null;
  const crop = observed ? groups.crop : circleKm2 * FOM_CROPLAND_PRIOR.value;
  const cropLow = observed ? crop : circleKm2 * FOM_CROPLAND_PRIOR.low, cropHigh = observed ? crop : circleKm2 * FOM_CROPLAND_PRIOR.high;
  const net = (km2, loss, share) => km2 * (1 - loss) * share;
  const cultivatedKm2 = {
    base: net(crop, L.subpixelLoss.base, L.cultivatedShare.base),
    low: net(cropLow, L.subpixelLoss.pessimistic, L.cultivatedShare.pessimistic),
    high: net(cropHigh, L.subpixelLoss.optimistic, L.cultivatedShare.optimistic),
  };
  const acres = k => cultivatedKm2[k] * ACRES_PER_KM2;
  const share = Number.isFinite(interestedShare) ? interestedShare : 0.05;
  const cultivatedAcres = { base: acres('base'), low: acres('low'), high: acres('high') };
  const interestedAcres = { base: cultivatedAcres.base * share, low: cultivatedAcres.low * share, high: cultivatedAcres.high * share };
  const excludedKm2 = observed ? groups.built + groups.water + groups.trees + groups.unused + groups.other + (groups.crop - cultivatedKm2.base) : null;
  const interpolated = got?.source === 'interpolated';
  return { observed, interpolated, interpolatedFrom: interpolated ? got.from : null, radiusKm, circleKm2, mappedKm2: mapped, groups, cropKm2: crop, cultivatedKm2, cultivatedAcres, interestedShare: share, interestedAcres, excludedKm2,
    ratioLow: interestedAcres.base > 0 ? interestedAcres.low / interestedAcres.base : 1, ratioHigh: interestedAcres.base > 0 ? interestedAcres.high / interestedAcres.base : 1,
    basis: observed ? `Satellite class areas within ${radiusKm} km${interpolated ? ` (interpolated from the ${got.from.filter(k => k != null).join(' and ')} km rings; that ring was not returned)` : ''}: cropland ${crop.toFixed(0)} km2 less ${Math.round(L.subpixelLoss.base * 100)}% roads, tracks, canals, bunds, farmsteads and small plots inside crop pixels and ${Math.round((1 - L.cultivatedShare.base) * 100)}% fallow or unused, giving ${cultivatedKm2.base.toFixed(0)} km2 cultivated; ${Math.round(share * 100)}% of it is the procurable share. Built area, water, trees, rangeland and bare ground are removed.`
      : `Land cover unavailable: cropland taken as ${Math.round(FOM_CROPLAND_PRIOR.value * 100)}% of the ${radiusKm} km circle (range ${Math.round(FOM_CROPLAND_PRIOR.low * 100)}–${Math.round(FOM_CROPLAND_PRIOR.high * 100)}%), then the same sub-pixel and fallow allowances; this is a prior and counts as unresolved.` };
}
