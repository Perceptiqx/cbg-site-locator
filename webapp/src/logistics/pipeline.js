/**
 * Model 9.0 pipeline offtake option — trunk spur or CGD tie-in.
 * Spur + skid capital recovery, O&M, GAIL tie-in payment where it applies, ready year.
 * Compression is route-specific (kWh/kg to pipeline entry pressure) priced at the pin tariff.
 */

import { pipelineOption, cgdConnectivityAid, PIPELINE } from '../delivery-model.js';
import { COMPRESSION_PAY, GAIL_OFFTAKE, MARGA_15TPD, OFFTAKE_COSTING_81 } from '../config/model-config.js';

const fin = v => Number.isFinite(v);

/** Planning priors for pipeline compression and ready year (Model 9.0). */
export const PIPELINE_PRIORS_90 = {
  cascadeCompressionKwhKg: {
    value: MARGA_15TPD?.power?.cascadeCompressionKwhPerKg ?? 0.3,
    unit: 'kWh/kg',
    status: 'unverified',
    source: 'Compression to 250 bar for cascade; Marga workbook prior',
  },
  pipelineCompressionKwhKg: {
    value: MARGA_15TPD?.power?.pipelineCompressionKwhPerKg ?? 0.22,
    unit: 'kWh/kg',
    status: 'unverified',
    source: 'Compression to pipeline entry pressure; Marga workbook prior',
  },
  readyYear: {
    value: 1,
    unit: 'project year',
    status: 'unverified',
    source: 'Pipeline ready year (1 = from COD). When >1, earlier years run cascade up to station capacity',
  },
  omPctCapital: {
    value: 0.02,
    unit: 'fraction/yr',
    status: 'unverified',
    source: 'Pipeline O&M 2% of spur+skid planning capital',
  },
  injectionOmInrPerKg: {
    value: OFFTAKE_COSTING_81?.injectionOmInrPerKg ?? 0.75,
    unit: 'INR/kg',
    status: 'unverified',
    source: 'Injection / network O&M placeholder ₹/kg',
  },
};

/**
 * Build one pipeline option (trunk or cgd) with capital recovery, O&M, GAIL credit and compression energy.
 * @param {'trunk'|'cgd'} target
 * @param {number|null} straightKm
 * @param {object} ctx { tpd, days, utilisationPct, interestPct, years, tariff, powerFactor, readyYear, processKwhKg }
 */
export function pipelineLogistics(target, straightKm, ctx = {}) {
  const mode = target === 'cgd' ? 'cgd' : 'trunk';
  const P = pipelineOption(mode, straightKm);
  const days = Math.max(1, +ctx.days || 330);
  const util = Math.max(0.01, (+ctx.utilisationPct || 90) / 100);
  const tpd = Math.max(0.1, +ctx.tpd || 15);
  const dayKg = tpd * 1000 * util;
  const annualKg = dayKg * days;
  const rate = (+ctx.interestPct || 10) / 100;
  const years = Math.max(1, +ctx.years || 15);
  const crf = rate === 0 ? 1 / years : rate * (1 + rate) ** years / ((1 + rate) ** years - 1);

  const pipeInr = P.km * P.rateLakhKm * 1e5;
  const skidInr = P.skidLakh * 1e5;
  const trunkAidOn = mode === 'trunk' && GAIL_OFFTAKE.trunkStandaloneAid && tpd > (GAIL_OFFTAKE.trunkStandaloneMinTpd ?? 10);
  const aidOn = mode === 'cgd' || trunkAidOn;
  const aidInr = aidOn ? cgdConnectivityAid(P.km, pipeInr) : 0;
  const netCapitalInr = pipeInr + skidInr - aidInr;
  const capitalKg = annualKg > 0 ? netCapitalInr * crf / annualKg : null;

  const omPct = PIPELINE_PRIORS_90.omPctCapital.value;
  const injOm = PIPELINE_PRIORS_90.injectionOmInrPerKg.value;
  const omAnnual = (pipeInr + skidInr) * omPct + injOm * annualKg;
  const omKg = annualKg > 0 ? omAnnual / annualKg : null;

  const readyYear = Math.max(1, Math.floor(+ctx.readyYear || PIPELINE_PRIORS_90.readyYear.value || 1));
  const compressionKwh = PIPELINE_PRIORS_90.pipelineCompressionKwhKg.value;
  const processKwh = fin(ctx.processKwhKg) ? ctx.processKwhKg : (MARGA_15TPD?.power?.processKwhPerKg ?? 1.5);
  const pf = Math.max(0.7, +ctx.powerFactor || MARGA_15TPD?.power?.powerFactor || 0.95);
  const tariff = +ctx.tariff || MARGA_15TPD?.power?.tariffInrPerKvah || 7.65;
  // Delivery compression only (process power stays in the plant power line).
  const compressionEnergyKg = compressionKwh / pf * tariff;

  const gailPayKg = COMPRESSION_PAY?.[mode] ?? COMPRESSION_PAY?.pipeline ?? 2;
  const grossKg = (capitalKg || 0) + (omKg || 0) + compressionEnergyKg;
  const netKg = grossKg - gailPayKg;

  return {
    mode,
    label: mode === 'trunk' ? 'Trunk spur' : 'CGD tie-in',
    ...P,
    readyYear,
    pipeInr,
    skidInr,
    aidInr,
    netCapitalInr,
    netCapitalCr: netCapitalInr / 1e7,
    capitalRecoveryKg: capitalKg,
    omKg,
    compressionKwhKg: compressionKwh,
    compressionEnergyKg,
    processKwhKg: processKwh,
    gailPayKg,
    gailPayNote: 'GAIL compression / tie-in payment — flat; revised each scheme period',
    grossInrPerKg: grossKg,
    netInrPerKg: netKg,
    dayKg,
    annualKg,
    routeFactor: PIPELINE.routeFactor,
    reachable: fin(straightKm) && straightKm > 0,
  };
}

/** Compression energy ₹/kg for cascade (250 bar) at the pin tariff. */
export function cascadeCompressionEnergyKg(ctx = {}) {
  const kwh = PIPELINE_PRIORS_90.cascadeCompressionKwhKg.value;
  const pf = Math.max(0.7, +ctx.powerFactor || MARGA_15TPD?.power?.powerFactor || 0.95);
  const tariff = +ctx.tariff || MARGA_15TPD?.power?.tariffInrPerKvah || 7.65;
  return kwh / pf * tariff;
}
