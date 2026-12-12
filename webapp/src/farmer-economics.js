/**
 * Prompt C — farmer economics per village in the procurement zone.
 * Napier net/acre vs district main crop; break-even farm-gate; zone-weighted ratio for scoring.
 */
import CROPS from '../public/data/district_main_crops.json' with { type: 'json' };
import { growingCostAcreYr, irrigationFromProcurement, defaultIrrigationAcreYr, napierBookFor } from './napier-book.js';
import { NAPIER_MILL_PRICE } from './config/model-config.js';

const fin = Number.isFinite;
const num = (v, d = 0) => (fin(+v) ? +v : d);

export function mainCropForDistrict(district) {
  const key = String(district || '').replace(/\s+District$/i, '').trim();
  const hit = CROPS.byDistrict?.[key] || CROPS.byDistrict?.[district];
  if (hit) return { ...hit, district: key || district };
  return { ...CROPS.default, district: key || district || null };
}

/** Napier farmer net ₹/acre = expected t/acre × farm-gate − cultivation cost/acre. */
export function napierNetPerAcre(I, { yieldTAcre, farmGatePerT, irrigationAcreYr } = {}) {
  const y = num(yieldTAcre, I.napierYield || 150);
  const gate = fin(farmGatePerT) ? farmGatePerT : num(I.feedstockRates?.napier?.price, NAPIER_MILL_PRICE?.farmGateInrPerT || 800);
  // Cultivation = lease + inputs + irrigation (same stack as own-farm book), unless user set farmCostAcreYr.
  const irr = fin(irrigationAcreYr) ? irrigationAcreYr : defaultIrrigationAcreYr(I);
  const cult = I.farmCostAcreYr > 0 ? I.farmCostAcreYr : growingCostAcreYr(I, irr);
  const net = y * gate - cult;
  return { yieldTAcre: y, farmGatePerT: gate, cultivationPerAcre: cult, netPerAcre: net };
}

/** Farm-gate ₹/t that equals main-crop net/acre at the given yield. */
export function breakEvenFarmGate(mainCropNetPerAcre, yieldTAcre, cultivationPerAcre) {
  const y = Math.max(1e-9, num(yieldTAcre, 150));
  return (num(mainCropNetPerAcre, 0) + num(cultivationPerAcre, 0)) / y;
}

/**
 * Per-village rows for the zone + acre-weighted Napier/main ratio for scoring.
 * Ratio anchors: ≥1.3 → 100, 1.0 → 50, ≤0.8 → 0.
 */
export function farmerEconomicsForZone(I, estimates = {}, place = {}) {
  const villages = estimates.napierGrid?.villages || [];
  const zone = estimates.napierGrid?.zone || {};
  const irr = irrigationFromProcurement(estimates.procurement, I);
  const main = mainCropForDistrict(place.district);
  const unverified = main.status === 'unverified';

  let farmGate = num(I.feedstockRates?.napier?.price, 0);
  if (!(farmGate > 0)) {
    try {
      farmGate = napierBookFor(I, estimates.procurement)?.basis?.farmGatePerT;
    } catch { /* book may lack procurement */ }
  }
  if (!(farmGate > 0)) {
    const ref = NAPIER_MILL_PRICE?.deliveredInrPerT || 1100;
    const haul = (NAPIER_MILL_PRICE?.roadFactor || 1.35) * 2 * (I.farmTruckKmRate || 40)
      / Math.max(1, I.farmPayloadT || 8) * (NAPIER_MILL_PRICE?.referenceRadiusKm || 15);
    farmGate = Math.max(0, ref - haul);
  }

  const rows = villages.map(v => {
    const y = num(v.expectedT, 0) > 0 && num(v.suitableAcres, 0) > 0
      ? v.expectedT / v.suitableAcres
      : (I.napierYield || 150);
    const nap = napierNetPerAcre(I, { yieldTAcre: y, farmGatePerT: farmGate, irrigationAcreYr: irr });
    const be = breakEvenFarmGate(main.netInrPerAcre, nap.yieldTAcre, nap.cultivationPerAcre);
    const ratio = main.netInrPerAcre > 0 ? nap.netPerAcre / main.netInrPerAcre : null;
    return {
      village: v.village,
      mandal: v.mandal,
      district: v.district || place.district,
      suitableAcres: v.suitableAcres,
      yieldTAcre: nap.yieldTAcre,
      napierNetPerAcre: nap.netPerAcre,
      mainCrop: main.crop,
      mainNetPerAcre: main.netInrPerAcre,
      breakEvenFarmGate: be,
      ratio,
      farmGatePerT: nap.farmGatePerT,
      cultivationPerAcre: nap.cultivationPerAcre,
    };
  });

  const acres = rows.reduce((s, r) => s + num(r.suitableAcres, 0), 0);
  let ratio = null;
  if (acres > 0) {
    const napW = rows.reduce((s, r) => s + num(r.suitableAcres, 0) * num(r.napierNetPerAcre, 0), 0) / acres;
    ratio = main.netInrPerAcre > 0 ? napW / main.netInrPerAcre : null;
  } else if (zone.suitableAcres > 0) {
    const nap = napierNetPerAcre(I, { yieldTAcre: I.napierYield || 150, farmGatePerT: farmGate, irrigationAcreYr: irr });
    ratio = main.netInrPerAcre > 0 ? nap.netPerAcre / main.netInrPerAcre : null;
  }

  const score = farmerEconomicsScore(ratio);
  return {
    mainCrop: main,
    unverified,
    farmGatePerT: farmGate,
    rows,
    zoneRatio: ratio,
    score,
    scoreLow: unverified && fin(ratio) ? Math.max(0, score - 0.15) : score,
    scoreHigh: unverified && fin(ratio) ? Math.min(1, score + 0.15) : score,
  };
}

/** Linear: 1.3+ → 1, 1.0 → 0.5, ≤0.8 → 0. */
export function farmerEconomicsScore(ratio) {
  if (!fin(ratio)) return null;
  if (ratio >= 1.3) return 1;
  if (ratio <= 0.8) return 0;
  if (ratio >= 1.0) return 0.5 + 0.5 * (ratio - 1.0) / 0.3;
  return 0.5 * (ratio - 0.8) / 0.2;
}
