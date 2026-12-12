/**
 * Prompt C — farmer economics per village in the procurement zone.
 * Napier net/acre vs district main crop; break-even farm-gate and break-even yield.
 * Owned-land farmer cost excludes lease (lease stays in the plant own-farm book only).
 */
import CROPS from '../public/data/district_main_crops.json' with { type: 'json' };
import { irrigationFromProcurement, napierBookFor } from './napier-book.js';
import { NAPIER_MILL_PRICE, MARGA_15TPD } from './config/model-config.js';

const fin = Number.isFinite;
const num = (v, d = 0) => (fin(+v) ? +v : d);

export function mainCropForDistrict(district) {
  const key = String(district || '').replace(/\s+District$/i, '').trim();
  const hit = CROPS.byDistrict?.[key] || CROPS.byDistrict?.[district];
  if (hit) return { ...hit, district: key || district };
  return { ...CROPS.default, district: key || district || null };
}

/** True when the quoted farm-gate does not already compensate harvest (Marga prior / input). */
export function farmGateExcludesHarvest(I = {}) {
  if (I.farmGateExcludesHarvest === false) return false;
  if (I.farmGateExcludesHarvest === true) return true;
  // Plant pays harvest → farmer still needs harvest in the P&L when the gate is an ex-harvest price.
  return true;
}

/**
 * Owned-land farmer cultivation ₹/acre (no lease).
 * = inputs + planting amortised + irrigation + harvest×yield (when farm-gate excludes harvest).
 */
export function farmerCultivationCost(I, { yieldTAcre, irrigationAcreYr } = {}) {
  const y = num(yieldTAcre, I.napierYield || 150);
  const N = MARGA_15TPD?.napier || {};
  // Prefer Marga contract cultivation / planting when present; else farm defaults (establishment already annualised).
  const inputLine = fin(N.cultivationInrPerAcreYr)
    ? num(N.cultivationInrPerAcreYr)
    : num(I.farmFertilizerAcreYr) + num(I.farmLabourAcreYr) + num(I.farmMiscAcreYr);
  const plantingLine = fin(N.plantingInrPerAcre) && num(N.plantingYears) > 0
    ? num(N.plantingInrPerAcre) / num(N.plantingYears)
    : num(I.farmEstablishmentAcreYr);
  // Owned-land screening: use provided irr, else a light O&M prior (not full default pumping).
  const OWNED_LAND_IRR_PRIOR = 3000;
  const irr = fin(irrigationAcreYr) ? irrigationAcreYr : OWNED_LAND_IRR_PRIOR;
  const harvestPerT = farmGateExcludesHarvest(I)
    ? (fin(N.harvestInrPerT) ? num(N.harvestInrPerT) : num(I.farmHarvestT))
    : 0;
  const harvest = harvestPerT * y;
  return {
    inputsPerAcre: inputLine,
    plantingAmortPerAcre: plantingLine,
    irrigationPerAcre: irr,
    harvestPerT,
    harvestPerAcre: harvest,
    leasePerAcre: 0,
    total: inputLine + plantingLine + irr + harvest,
    yieldTAcre: y,
  };
}

/** Napier farmer net ₹/acre = expected t/acre × farm-gate − cultivation (no lease). */
export function napierNetPerAcre(I, { yieldTAcre, farmGatePerT, irrigationAcreYr } = {}) {
  const y = num(yieldTAcre, I.napierYield || 150);
  const gate = fin(farmGatePerT) ? farmGatePerT : num(I.feedstockRates?.napier?.price, NAPIER_MILL_PRICE?.farmGateInrPerT || 800);
  const cost = farmerCultivationCost(I, { yieldTAcre: y, irrigationAcreYr });
  // Optional full override of farmer cultivation (still never injects lease from own-farm book).
  const cult = I.farmerCostAcreYr > 0 ? I.farmerCostAcreYr : cost.total;
  const net = y * gate - cult;
  return {
    yieldTAcre: y,
    farmGatePerT: gate,
    cultivationPerAcre: cult,
    netPerAcre: net,
    costLines: cost,
  };
}

/** Farm-gate ₹/t that equals main-crop net/acre at the given yield (cultivation at that yield). */
export function breakEvenFarmGate(mainCropNetPerAcre, yieldTAcre, cultivationPerAcre) {
  const y = Math.max(1e-9, num(yieldTAcre, 150));
  return (num(mainCropNetPerAcre, 0) + num(cultivationPerAcre, 0)) / y;
}

/**
 * Yield (t/acre) at which Napier net = main-crop net.
 * net = y×gate − fixed − harvestPerT×y  →  y = (main + fixed) / (gate − harvestPerT).
 */
export function breakEvenYieldTAcre(mainCropNetPerAcre, farmGatePerT, fixedCultivationPerAcre, harvestPerT = 0) {
  const gate = num(farmGatePerT, 0);
  const h = Math.max(0, num(harvestPerT, 0));
  const denom = gate - h;
  if (!(denom > 1e-9)) return null;
  return (num(mainCropNetPerAcre, 0) + num(fixedCultivationPerAcre, 0)) / denom;
}

/** Acre-weighted mean cell suitability for a village (cropland-weighted). */
export function villageYieldTAcre(village, baseYield = 150) {
  const base = num(baseYield, 150);
  const suit = num(village?.avgSuitability, NaN);
  if (fin(suit) && suit > 0) return base * Math.min(1, suit);
  // Fallback: if zone allocated tonnes / suitable acres was used historically it equals base when
  // expectedT = suitableAcres × base — reject that path; keep base until suitability is known.
  return base;
}

/**
 * Per-village rows for the zone + acre-weighted Napier/main ratio for scoring.
 * Ratio anchors: ≥1.3 → 100, 1.0 → 50, ≤0.8 → 0.
 */
export function farmerEconomicsForZone(I, estimates = {}, place = {}) {
  const villages = estimates.napierGrid?.villages || [];
  const zone = estimates.napierGrid?.zone || {};
  // Prefer zone-evidenced irrigation; else leave undefined so farmerCultivationCost uses the owned-land prior.
  const irrProc = irrigationFromProcurement(estimates.procurement, I);
  const irr = (estimates.procurement?.selected?.allocated || []).length ? irrProc : undefined;
  const main = mainCropForDistrict(place.district);
  const unverified = main.status === 'unverified';
  const baseY = I.napierYield || 150;

  let farmGate = num(I.feedstockRates?.napier?.price, 0);
  if (!(farmGate > 0)) {
    // Prefer contract / Marga farm-gate (₹800) over market-anchor derived from delivered mill price.
    const margaGate = MARGA_15TPD?.napier?.contractFarmGateInrPerT;
    if (fin(margaGate) && margaGate > 0) farmGate = margaGate;
  }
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
    const y = villageYieldTAcre(v, baseY);
    const nap = napierNetPerAcre(I, { yieldTAcre: y, farmGatePerT: farmGate, irrigationAcreYr: irr });
    const fixed = nap.costLines.inputsPerAcre + nap.costLines.plantingAmortPerAcre + nap.costLines.irrigationPerAcre;
    const beGate = breakEvenFarmGate(main.netInrPerAcre, nap.yieldTAcre, nap.cultivationPerAcre);
    const beYield = breakEvenYieldTAcre(main.netInrPerAcre, nap.farmGatePerT, fixed, nap.costLines.harvestPerT);
    const ratio = main.netInrPerAcre > 0 ? nap.netPerAcre / main.netInrPerAcre : null;
    return {
      village: v.village,
      mandal: v.mandal,
      district: v.district || place.district,
      suitableAcres: v.suitableAcres,
      avgSuitability: v.avgSuitability,
      yieldTAcre: nap.yieldTAcre,
      napierNetPerAcre: nap.netPerAcre,
      mainCrop: main.crop,
      mainNetPerAcre: main.netInrPerAcre,
      breakEvenFarmGate: beGate,
      breakEvenYieldTAcre: beYield,
      ratio,
      farmGatePerT: nap.farmGatePerT,
      cultivationPerAcre: nap.cultivationPerAcre,
      costLines: nap.costLines,
    };
  });

  const acres = rows.reduce((s, r) => s + num(r.suitableAcres, 0), 0);
  let ratio = null;
  let zoneNap = null;
  if (acres > 0) {
    const napW = rows.reduce((s, r) => s + num(r.suitableAcres, 0) * num(r.napierNetPerAcre, 0), 0) / acres;
    ratio = main.netInrPerAcre > 0 ? napW / main.netInrPerAcre : null;
  } else if (zone.suitableAcres > 0 || zone.avgSuitability != null) {
    const y = fin(zone.avgSuitability) ? baseY * Math.min(1, zone.avgSuitability) : baseY;
    zoneNap = napierNetPerAcre(I, { yieldTAcre: y, farmGatePerT: farmGate, irrigationAcreYr: irr });
    ratio = main.netInrPerAcre > 0 ? zoneNap.netPerAcre / main.netInrPerAcre : null;
  }

  const score = farmerEconomicsScore(ratio);
  return {
    mainCrop: main,
    unverified,
    farmGatePerT: farmGate,
    rows,
    zoneRatio: ratio,
    zoneNapier: zoneNap,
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
