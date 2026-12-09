/**
 * Model 8.5 Location cost helpers — ₹/kg site-varying lines only (no double-count with offtake/feedstock parts).
 */
import { FLOOD_MITIGATION, ROAD_ACCESS_GATE, PROJECT_COST } from './config/model-config.js';
import { assessmentField } from './assessment-field.js';
import { landValueAssessment } from './land-values.js';

const fin = v => Number.isFinite(v);

/** Capital recovery factor for equal annual payments. */
export function crf(rate, years) {
  const r = Math.max(0, +rate || 0), n = Math.max(1, +years || 15);
  if (r === 0) return 1 / n;
  return r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
}

/** Annual CBG kg at utilisation. */
export function annualKgOf(I) {
  if (fin(I?.economics?.annualKg)) return I.economics.annualKg;
  if (fin(I?.basisEconomics?.annualKg)) return I.basisEconomics.annualKg;
  const tpd = I?.tpd || 15, days = I?.days || 330, u = (I?.utilisationPct ?? 90) / 100;
  return tpd * 1000 * days * u;
}

/**
 * Site works ₹/kg: plant land + approach road + water capex + flood platform, annualised.
 * Approach road uses road-access gap beyond all-weather max km.
 */
export function siteWorksInrPerKg(I, { roadAccessKm = null, floodReview = false } = {}) {
  const inputs = I?.estimates?.inputs || I || {};
  const kg = Math.max(1, annualKgOf(I));
  const factor = crf((inputs.interestPct ?? I?.interestPct ?? 10) / 100, inputs.years ?? I?.years ?? 15);
  const landValue = inputs.landValueAssessment || landValueAssessment(I?.analysis?.pt, {
    mandal: inputs.mandal || I?.place?.mandal,
    district: inputs.district || I?.place?.district,
    roadKm: fin(roadAccessKm) ? roadAccessKm : I?.roadAccessKm,
  });
  const landRate = fin(inputs.landLakhPerAcre) && inputs.landLakhPerAcre > 0 ? inputs.landLakhPerAcre : landValue.value;
  const landCr = fin(inputs.landCapexCr) && inputs.landCapexCr > 0
    ? inputs.landCapexCr
    : fin(inputs.plantLandAcres) && inputs.plantLandAcres > 0
      ? inputs.plantLandAcres * landRate * (1 + (PROJECT_COST.landDevelopmentPct || 0) / 100) / 100
      : 0;
  const waterLakh = fin(inputs.waterCapexLakh) ? inputs.waterCapexLakh : 0;
  const floodOn = inputs.floodMitigation === true || I?.floodMitigation === true
    || (floodReview && inputs.hflSafe !== true && I?.hflSafe !== true);
  const floodCr = floodOn
    ? (fin(inputs.floodMitigationCapexCr) && inputs.floodMitigationCapexCr > 0
      ? inputs.floodMitigationCapexCr
      : (FLOOD_MITIGATION.platformRaiseM * FLOOD_MITIGATION.plantFootprintAcres * FLOOD_MITIGATION.fillLakhPerAcreMetre) / 100)
    : 0;
  const maxKm = ROAD_ACCESS_GATE.allWeatherMaxKm ?? 2;
  const approachKm = fin(roadAccessKm) ? Math.max(0, roadAccessKm - 0) : (fin(I?.roadAccessKm) ? I.roadAccessKm : 0);
  // Cost approach only for the gap beyond an on-plot connection; when nearest road > maxKm use full spur length.
  const spurKm = fin(roadAccessKm) && roadAccessKm > maxKm ? roadAccessKm : (fin(I?.approachRoadKm) ? I.approachRoadKm : 0);
  const approachLakh = spurKm * (ROAD_ACCESS_GATE.approachLakhPerKm ?? 25);
  const annual = (landCr * 1e7 + floodCr * 1e7 + waterLakh * 1e5 + approachLakh * 1e5) * factor;
  return {
    inrPerKg: annual / kg,
    landCr, landRate, landValue, floodCr, waterLakh, approachLakh, spurKm, approachKm, floodOn, factor, annualKg: kg,
  };
}

/** FOM credit ₹/kg CBG (higher is better). */
export function fomCreditInrPerKg(I) {
  const C = I?.basisEconomics || I?.economics;
  if (fin(C?.digestate?.fomNetAnnual) && fin(C?.annualKg) && C.annualKg > 0) {
    return C.digestate.fomNetAnnual / C.annualKg;
  }
  if (fin(C?.breakdown?.cash?.fomSales)) return Math.abs(C.breakdown.cash.fomSales);
  // Workbook prior ~ ₹4/kg when FOM sells (3.2 kg × 50% × net).
  return null;
}

/** Attach rule-5 assessment fields for Location cost inputs. */
export function locationCostFields(I, works, r) {
  const now = new Date().toISOString();
  return {
    feedstockKg: assessmentField({
      value: r?.feedKg ?? I?.economics?.costs?.feedstock ?? null,
      unit: 'INR/kg CBG', source: 'Delivered Napier / recipe feedstock cost on basis route',
      step: 'estimate', fetchedAt: now,
    }),
    deliveryGrossKg: assessmentField({
      value: fin(r?.deliveryGrossKg) ? r.deliveryGrossKg
        : (fin(r?.deliveryKg) && fin(r?.creditKg) ? r.deliveryKg + r.creditKg : r?.deliveryKg),
      unit: 'INR/kg CBG', source: 'Gross delivery cost-to-serve before GAIL payments',
      step: 'estimate', fetchedAt: now,
    }),
    powerKg: assessmentField({
      value: r?.powerKg ?? I?.economics?.costs?.power ?? null,
      unit: 'INR/kg CBG', source: 'Energy + demand charge at route compression',
      step: 'estimate', fetchedAt: now,
    }),
    siteWorksKg: assessmentField({
      value: works?.inrPerKg ?? null,
      unit: 'INR/kg CBG',
      source: `Land ₹${(works?.landCr || 0).toFixed(2)} cr + water ₹${(works?.waterLakh || 0).toFixed(1)} lakh + flood ₹${(works?.floodCr || 0).toFixed(2)} cr + approach ₹${(works?.approachLakh || 0).toFixed(1)} lakh, annualised`,
      step: 'estimate', fetchedAt: now,
    }),
    fomCreditKg: assessmentField({
      value: fomCreditInrPerKg(I),
      unit: 'INR/kg CBG', source: 'Saleable FOM net income / annual kg (cropland within 30 km)',
      step: 'estimate', fetchedAt: now,
    }),
    landPrice: assessmentField({
      value: works?.landRate ?? I?.estimates?.inputs?.landLakhPerAcre ?? PROJECT_COST.landLakhPerAcre ?? null,
      unit: 'lakh INR/acre', source: works?.landValue?.source || 'Plant land planning price (project_cost_priors)',
      step: works?.landValue?.step || 'estimate', fetchedAt: works?.landValue?.asOf || now,
    }),
  };
}
