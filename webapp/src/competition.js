/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Feedstock competition from registered CBG plants (GOBARdhan locator). Pure functions.
// Model 8.9 Napier competition: plants within 100 km, demand = TPD × 28.6 × days × status × feed-overlap × (1 − km/100).
import { COMPETITION, OWN_PROJECT_IDS, COMPETITION_RADIUS_KM } from './config/model-config.js';
import { FEEDSTOCKS } from './engine.js';
import { km } from './lib/geo.js';

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const fin = Number.isFinite;

export const statusKey = s => String(s || 'unknown').toLowerCase().trim().replace(/[\s-]+/g, '_');

/** Model 8.9 status weights: operational 1 · under construction 0.7 · planned 0.3 · unknown 0.5. */
export function statusWeight(status, cfg = COMPETITION) {
  const k = statusKey(status);
  if (cfg.statusWeights && k in cfg.statusWeights) return cfg.statusWeights[k];
  const fallback = { operational: 1, commissioned: 1, under_construction: 0.7, planned: 0.3, registered: 0.3, unknown: 0.5 };
  return fallback[k] ?? 0.5;
}

/** Legacy per-feed keyword match (kept for non-Napier feeds and older tests). */
export function feedMatch(plantFeedText, feedId, cfg = COMPETITION) {
  const text = String(plantFeedText || '').trim();
  if (!text || new RegExp(cfg.genericCodes, 'i').test(text)) return 0.5;
  const pattern = cfg.feedKeywords[feedId];
  if (!pattern) return 0.5;
  return new RegExp(pattern, 'i').test(text) ? 1 : 0;
}

/**
 * Model 8.9 Napier feed-overlap weight.
 * Napier/energy grass 1 · crop residue/paddy straw 0.3 · mixed/unknown 0.5 · dung/press mud/MSW/industrial 0.
 */
export function napierFeedOverlap(plantFeedText, cfg = COMPETITION) {
  const text = String(plantFeedText || '').trim();
  if (!text) return 0.5;
  const ov = cfg.napierOverlap || {};
  if (new RegExp(ov.napier || 'napier|energy.?grass|energy crop', 'i').test(text)) return 1;
  if (new RegExp(ov.zero || 'dung|cattle|gobar|manure|press.?mud|municipal|msw|solid waste|ind.?effl|industrial|poultry|litter|palm|pome|efb', 'i').test(text)) return 0;
  if (new RegExp(ov.residue || 'paddy|straw|agri.?res|agr.?res|maize|stover|cane|crop.?residue|residue', 'i').test(text)) return 0.3;
  if (new RegExp(ov.mixed || '^(others?|mixed)$', 'i').test(text)) return 0.5;
  return 0.5;
}

/** Circle–circle intersection area as a share of circle 1 (radius R1), for centres d km apart. */
export function lensOverlap(R1, R2, d) {
  if (!(R1 > 0 && R2 > 0) || !Number.isFinite(d)) return 0;
  if (d >= R1 + R2) return 0;
  if (d <= Math.abs(R1 - R2)) return clamp(Math.min(R1, R2) ** 2 / R1 ** 2);
  const a = R1 ** 2 * Math.acos(clamp((d * d + R1 * R1 - R2 * R2) / (2 * d * R1), -1, 1));
  const b = R2 ** 2 * Math.acos(clamp((d * d + R2 * R2 - R1 * R1) / (2 * d * R2), -1, 1));
  const c = 0.5 * Math.sqrt(Math.max(0, (-d + R1 + R2) * (d + R1 - R2) * (d - R1 + R2) * (d + R1 + R2)));
  return clamp((a + b - c) / (Math.PI * R1 ** 2));
}

/** Distance weight for Model 8.9: 1 − km/R (0 at R km). */
export function distanceWeight(d, radiusKm = COMPETITION_RADIUS_KM) {
  if (!fin(d) || d < 0) return 0;
  if (d >= radiusKm) return 0;
  return 1 - d / radiusKm;
}

/** Tonnes of feedstock per TPD of CBG for one feed (Napier uses the plant's own ratio when given). */
export const tPerTpd = (feedId, I = {}) => feedId === 'napier' && I.napierRatio > 0 ? I.napierRatio : FEEDSTOCKS.find(f => f.id === feedId)?.t_per_tpd_cbg ?? 0;

/** Resolve own-project IDs: library default + pin overrides + legacy ownPlantId. */
export function ownProjectSet(I = {}, cfgIds = OWN_PROJECT_IDS) {
  const ids = new Set([...(cfgIds || [])]);
  if (Array.isArray(I.ownProjectIds)) I.ownProjectIds.filter(Boolean).forEach(id => ids.add(id));
  if (I.ownPlantId) ids.add(I.ownPlantId);
  // Per-pin toggles that mark a plant as "this is our project".
  if (Array.isArray(I.ownProjectExtraIds)) I.ownProjectExtraIds.filter(Boolean).forEach(id => ids.add(id));
  // Explicit re-include list clears default exclusion for those IDs.
  if (Array.isArray(I.ownProjectIncludeIds)) I.ownProjectIncludeIds.filter(Boolean).forEach(id => ids.delete(id));
  return ids;
}

/** Registered plants within the competition radius (default 100 km). Own projects stay in the list. */
export function competitorPlants(analysis, ownPlantId = '', radiusKm = COMPETITION_RADIUS_KM) {
  const fromCascade = (analysis?.cascadePlants || []).filter(p => fin(p.d) && p.d <= radiusKm).map(p => ({
    id: p.id, name: p.name, tpd: +p.tpd || 0, status: p.status, feedstock: p.feedstock,
    d: p.d, coords: fin(p.lon) && fin(p.lat) ? [p.lon, p.lat] : undefined,
  }));
  if (fromCascade.length) return fromCascade;
  return (analysis?.plants75 || []).filter(x => x?.f?.properties && fin(x.d) && x.d <= radiusKm).map(({ f, d }) => ({
    id: f.properties.id, name: f.properties.name, tpd: +f.properties.tpd || 0, status: f.properties.status, feedstock: f.properties.feedstock,
    d, coords: f.geometry?.coordinates,
  }));
}

/** Model 8.9 Napier plant rows: counted t/yr = TPD × ratio × days × status × overlap × distance. */
export function plantRows(feedId, pin, supplyRadiusKm, plants, I = {}, cfg = COMPETITION) {
  const days = I.days || 330, ratio = tPerTpd(feedId, I);
  const radiusKm = cfg.radiusKm ?? COMPETITION_RADIUS_KM;
  const own = ownProjectSet(I);
  // Legacy lens path retained only for non-Napier feeds.
  if (feedId !== 'napier') {
    return (plants || []).filter(p => !own.has(p.id)).map(p => {
      const d = Number.isFinite(p.d) ? p.d : pin && p.coords ? km(pin, p.coords) : NaN;
      const weight = statusWeight(p.status, cfg), match = feedMatch(p.feedstock, feedId, cfg);
      const overlap = lensOverlap(supplyRadiusKm, cfg.competitorRadiusKm ?? 25, d);
      return { feedId, id: p.id, name: p.name, d, tpd: p.tpd, status: p.status, statusWeight: weight, feedstock: p.feedstock || '', match, overlap, distanceWeight: overlap, counted: true, excluded: false, tonnes: (p.tpd || 0) * ratio * days * weight * match * overlap };
    }).filter(r => Number.isFinite(r.d));
  }
  return (plants || []).map(p => {
    const d = Number.isFinite(p.d) ? p.d : pin && p.coords ? km(pin, p.coords) : NaN;
    const excluded = own.has(p.id);
    const weight = statusWeight(p.status, cfg);
    const overlap = napierFeedOverlap(p.feedstock, cfg);
    const dw = distanceWeight(d, radiusKm);
    const counted = !excluded && dw > 0;
    const tonnes = counted ? (p.tpd || 0) * ratio * days * weight * overlap * dw : 0;
    return {
      feedId, id: p.id, name: p.name, d, tpd: p.tpd, status: p.status, statusWeight: weight,
      feedstock: p.feedstock || '', match: overlap, overlap, distanceWeight: dw,
      counted, excluded, tonnes,
    };
  }).filter(r => Number.isFinite(r.d) && r.d <= radiusKm);
}

/** Annual tonnes of one feed that registered plants are expected to buy (Model 8.9 for Napier). */
export function competingT(feedId, pin, supplyRadiusKm, plants, I = {}, cfg = COMPETITION) {
  return plantRows(feedId, pin, supplyRadiusKm, plants, I, cfg).reduce((s, r) => s + r.tonnes, 0);
}

/** Automatic competition share of gross/usable supply, capped. null when supply is unquantified. */
export function autoPct(competingTonnes, grossSupplyT, cfg = COMPETITION) {
  if (!(grossSupplyT > 0)) return competingTonnes > 0 ? null : 0;
  return Math.min(cfg.maxCompetitionPct, 100 * competingTonnes / grossSupplyT);
}

/** Competition per feed. For Napier, uses Model 8.9 100 km distance weights. */
export function feedCompetition(I, pin, plants, grossByFeed, cfg = COMPETITION) {
  const feeds = Object.entries(I.mix || {}).filter(([, v]) => v > 0).map(([id]) => id);
  const radiusKm = cfg.radiusKm ?? COMPETITION_RADIUS_KM;
  const byFeed = Object.fromEntries(feeds.map(id => {
    const rows = plantRows(id, pin, I.radius, plants, I, cfg);
    const tonnes = rows.reduce((s, r) => s + r.tonnes, 0);
    const gross = grossByFeed[id] ?? null;
    return [id, { competingT: tonnes, grossT: gross, autoPct: autoPct(tonnes, gross, cfg), rows }];
  }));
  const plantsUsed = (plants || []).map(p => {
    const rows = feeds.map(id => byFeed[id].rows.find(r => r.id === p.id)).filter(Boolean);
    if (!rows.length) return null;
    const countedT = rows.reduce((s, r) => s + r.tonnes, 0);
    return { ...p, rows, countedT, excluded: rows.some(r => r.excluded), counted: rows.some(r => r.counted) };
  }).filter(Boolean).sort((a, b) => (b.countedT - a.countedT) || (a.d - b.d));
  return {
    byFeed, plants: plantsUsed, radiusKm: I.radius, competitorRadiusKm: radiusKm,
    competitionRadiusKm: radiusKm, maxPct: cfg.maxCompetitionPct, model: '8.9',
  };
}
