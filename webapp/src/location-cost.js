/**
 * Model 8.7 Location cost helpers — ₹/kg site-varying lines only (no double-count with offtake/feedstock parts).
 */
import { FLOOD_MITIGATION, ROAD_ACCESS_GATE } from './config/model-config.js';
import { assessmentField } from './assessment-field.js';
import { fomNetInrPerKg } from './marga-finmodel.js';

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
 * Site works ₹/kg: approach road + water capex + flood platform, annualised.
 * Model 8.7: land value removed from Site works / score / banner.
 */
export function siteWorksInrPerKg(I, { roadAccessKm = null, floodReview = false } = {}) {
  const inputs = I?.estimates?.inputs || I || {};
  const kg = Math.max(1, annualKgOf(I));
  const factor = crf((inputs.interestPct ?? I?.interestPct ?? 10) / 100, inputs.years ?? I?.years ?? 15);
  const landCr = 0, landRate = 0, landValue = { value: 0, step: 'excluded', source: 'Model 8.7: land value removed from capex and Site works' };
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
  const spurKm = fin(roadAccessKm) && roadAccessKm > maxKm ? roadAccessKm : (fin(I?.approachRoadKm) ? I.approachRoadKm : 0);
  const approachLakh = spurKm * (ROAD_ACCESS_GATE.approachLakhPerKm ?? 25);
  const annual = (floodCr * 1e7 + waterLakh * 1e5 + approachLakh * 1e5) * factor;
  return {
    inrPerKg: annual / kg,
    landCr, landRate, landValue, floodCr, waterLakh, approachLakh, spurKm, approachKm, floodOn, factor, annualKg: kg,
  };
}

/** FOM credit ₹/kg CBG — same workbook function as margin (Model 8.7). */
export function fomCreditInrPerKg(I) {
  if (I?.manualOverrides?.manureNetLakhYr && fin(I?.manureNetLakhYr)) {
    const kg = annualKgOf(I);
    return kg > 0 ? (I.manureNetLakhYr * 1e5) / kg : null;
  }
  if (fin(I?.basisEconomics?.fomNetInrPerKg)) return I.basisEconomics.fomNetInrPerKg;
  if (fin(I?.economics?.fomNetInrPerKg)) return I.economics.fomNetInrPerKg;
  return fomNetInrPerKg();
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
      source: `Water ₹${(works?.waterLakh || 0).toFixed(1)} lakh + flood ₹${(works?.floodCr || 0).toFixed(2)} cr + approach ₹${(works?.approachLakh || 0).toFixed(1)} lakh, annualised (land excluded Model 8.7)`,
      step: 'estimate', fetchedAt: now,
    }),
    fomCreditKg: assessmentField({
      value: fomCreditInrPerKg(I),
      unit: 'INR/kg CBG', source: 'Workbook FOM: 3.2 kg/kg × 50% sold × (₹2,500−400) − unsold × ₹150 (fomNetInrPerKg)',
      step: 'estimate', fetchedAt: now,
    }),
    landPrice: assessmentField({
      value: 0,
      unit: 'lakh INR/acre', source: 'Model 8.7: land value removed from capex, Site works, banner and score',
      step: 'excluded', fetchedAt: now,
    }),
  };
}
