// Feedstock competition from registered CBG plants (GOBARdhan locator). Pure functions.
// A plant's demand counts against our supply in proportion to how much of our supply circle its
// procurement circle covers, its build status and whether its registered feedstock matches ours.
import { COMPETITION } from './config/model-config.js';
import { FEEDSTOCKS } from './engine.js';
import { km } from './lib/geo.js';

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

export const statusKey = s => String(s || 'unknown').toLowerCase().trim().replace(/[\s-]+/g, '_');
export const statusWeight = (status, cfg = COMPETITION) => cfg.statusWeights[statusKey(status)] ?? cfg.statusWeights.unknown;

/** 1 = registered feedstock matches this feed, 0 = stated and different, 0.5 = missing or generic (OTHERS/MIXED). */
export function feedMatch(plantFeedText, feedId, cfg = COMPETITION) {
  const text = String(plantFeedText || '').trim();
  if (!text || new RegExp(cfg.genericCodes, 'i').test(text)) return 0.5;
  const pattern = cfg.feedKeywords[feedId];
  if (!pattern) return 0.5;
  return new RegExp(pattern, 'i').test(text) ? 1 : 0;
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

/** Tonnes of feedstock per TPD of CBG for one feed (Napier uses the plant's own ratio when given). */
export const tPerTpd = (feedId, I = {}) => feedId === 'napier' && I.napierRatio > 0 ? I.napierRatio : FEEDSTOCKS.find(f => f.id === feedId)?.t_per_tpd_cbg ?? 0;

/** Registered plants from analyse() (plants75 rows) without our own registration. */
export function competitorPlants(analysis, ownPlantId = '') {
  return (analysis?.plants75 || []).filter(x => x?.f?.properties && x.f.properties.id !== ownPlantId).map(({ f, d }) => ({
    id: f.properties.id, name: f.properties.name, tpd: +f.properties.tpd || 0, status: f.properties.status, feedstock: f.properties.feedstock,
    d, coords: f.geometry?.coordinates,
  }));
}

/** Annual tonnes of one feed that registered plants overlapping the supply circle are expected to buy. */
export function competingT(feedId, pin, supplyRadiusKm, plants, I = {}, cfg = COMPETITION) {
  return plantRows(feedId, pin, supplyRadiusKm, plants, I, cfg).reduce((s, r) => s + r.tonnes, 0);
}

export function plantRows(feedId, pin, supplyRadiusKm, plants, I = {}, cfg = COMPETITION) {
  const days = I.days || 330, ratio = tPerTpd(feedId, I);
  return (plants || []).filter(p => p.id !== I.ownPlantId).map(p => {
    const d = Number.isFinite(p.d) ? p.d : pin && p.coords ? km(pin, p.coords) : NaN;
    const weight = statusWeight(p.status, cfg), match = feedMatch(p.feedstock, feedId, cfg), overlap = lensOverlap(supplyRadiusKm, cfg.competitorRadiusKm, d);
    return { feedId, id: p.id, name: p.name, d, tpd: p.tpd, status: p.status, statusWeight: weight, feedstock: p.feedstock || '', match, overlap, tonnes: (p.tpd || 0) * ratio * days * weight * match * overlap };
  }).filter(r => Number.isFinite(r.d));
}

/** Automatic competition share of gross supply, capped. null when gross supply is unquantified. */
export function autoPct(competingTonnes, grossSupplyT, cfg = COMPETITION) {
  if (!(grossSupplyT > 0)) return competingTonnes > 0 ? null : 0;
  return Math.min(cfg.maxCompetitionPct, 100 * competingTonnes / grossSupplyT);
}

/** Competition per feed in the recipe. grossByFeed: annual gross tonnes before reserve and competition. */
export function feedCompetition(I, pin, plants, grossByFeed, cfg = COMPETITION) {
  const feeds = Object.entries(I.mix || {}).filter(([, v]) => v > 0).map(([id]) => id);
  const byFeed = Object.fromEntries(feeds.map(id => {
    const rows = plantRows(id, pin, I.radius, plants, I, cfg), tonnes = rows.reduce((s, r) => s + r.tonnes, 0), gross = grossByFeed[id] ?? null;
    return [id, { competingT: tonnes, grossT: gross, autoPct: autoPct(tonnes, gross, cfg), rows }];
  }));
  const plantsUsed = (plants || []).filter(p => p.id !== I.ownPlantId).map(p => ({ ...p, rows: feeds.map(id => byFeed[id].rows.find(r => r.id === p.id)).filter(Boolean) }))
    .filter(p => p.rows.some(r => r.overlap > 0)).sort((a, b) => a.d - b.d);
  return { byFeed, plants: plantsUsed, radiusKm: I.radius, competitorRadiusKm: cfg.competitorRadiusKm, maxPct: cfg.maxCompetitionPct };
}
