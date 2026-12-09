// Model 8.4 — Marga 15 TPD workbook operating model (site-selection cash cost).
// Numbers come from feedstock_library.json → globals.marga_15tpd. Do not invent priors here.
import { MARGA_15TPD, PRICE_SCHEMES } from './config/model-config.js';

const M = () => MARGA_15TPD;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

/** Napier kg per kg CBG from Workings solids / VS / methane yield / recovery / CH₄ / density / silage. */
export function napierKgPerKgCbg(methaneYieldM3PerKgVs = M().biomethane.methaneYieldM3PerKgVs, B = M().biomethane) {
  const y = num(methaneYieldM3PerKgVs, B.methaneYieldM3PerKgVs);
  // biogas m³/kg feed = TS × VS × yield / CH₄ fraction; CBG kg = biogas × recovery × density; inflate by silage loss.
  const biogasM3PerKgFeed = B.totalSolids * B.volatileSolids * y / B.ch4Fraction;
  const cbgKgPerKgFeed = biogasM3PerKgFeed * B.recovery * B.cbgDensityKgPerM3;
  return 1 / cbgKgPerKgFeed / (1 - B.silageLoss);
}

/** t Napier per t CBG (same figure as kg/kg). */
export const napierRatioTPerT = (yieldM3 = M().biomethane.methaneYieldM3PerKgVs) => napierKgPerKgCbg(yieldM3);

/** Own-lease ex-farm ₹/t (lease + cultivation + planting/years + harvest + handling). */
export function ownExFarmInrPerT(N = M().napier) {
  const plantingYr = N.plantingInrPerAcre / N.plantingYears;
  return (N.leaseInrPerAcreYr + N.cultivationInrPerAcreYr + plantingYr) / N.yieldTPerAcreYr + N.harvestInrPerT + N.handlingInrPerT;
}

/** Contract delivered build before transport: farm gate + harvest + handling. */
export function contractExTransportInrPerT(N = M().napier) {
  return N.contractFarmGateInrPerT + N.harvestInrPerT + N.handlingInrPerT;
}

/** Delivered ₹/t for one lead km (own or contract). */
export function deliveredInrPerT(mode, leadKm, N = M().napier) {
  const haul = N.transportInrPerTKm * num(leadKm);
  return (mode === 'own' ? ownExFarmInrPerT(N) : contractExTransportInrPerT(N)) + haul;
}

/**
 * Blended delivered Napier ₹/t: own acres at own lead, remainder on contract lead.
 * Annual tonnage from plant TPD × ratio × PLF × days.
 */
export function blendedDeliveredInrPerT({
  tpd = 15,
  napierKgPerKg = napierKgPerKgCbg(),
  utilisation = M().plantLoadFactor.steady,
  days = 330,
  ownLeadKm = M().napier.workbookOwnLeadKm,
  contractLeadKm = M().napier.workbookContractLeadKm,
  ownAcres = M().napier.ownAcres,
  N = M().napier,
} = {}) {
  const annualKg = tpd * 1000 * utilisation * days;
  const napierT = annualKg * napierKgPerKg / 1000;
  const ownT = Math.min(napierT, ownAcres * N.yieldTPerAcreYr);
  const contractT = Math.max(0, napierT - ownT);
  const ownDel = deliveredInrPerT('own', ownLeadKm, N);
  const conDel = deliveredInrPerT('contract', contractLeadKm, N);
  const blended = napierT > 0 ? (ownT * ownDel + contractT * conDel) / napierT : conDel;
  return {
    blendedInrPerT: blended,
    ownInrPerT: ownDel,
    contractInrPerT: conDel,
    ownT,
    contractT,
    napierT,
    annualKg,
    ownShare: napierT > 0 ? ownT / napierT : 0,
  };
}

/** Cascade logistics hire ₹/kg = base + perKm × volume-weighted km. */
export function cascadeLogisticsInrPerKg(weightedKm, O = M().offtake) {
  return O.cascadeLogisticsBaseInrPerKg + O.cascadeLogisticsPerKm * num(weightedKm);
}

/** Phase A2 TPD scaling (all estimated). */
export function tpdScale(tpd, C = M()) {
  const t = Math.max(1, num(tpd, C.capex.referenceTpd));
  const ref = C.capex.referenceTpd;
  return {
    tpd: t,
    contractedKva: C.power.contractedKvaPerTpd * t,
    staff: C.opex.staffBase + C.opex.staffPerTpd * t,
    labourLakhYr: (C.opex.staffBase + C.opex.staffPerTpd * t) * C.opex.lakhPerHead,
    adminCrYr: C.opex.adminCrBase + C.opex.adminCrPerTpd * t,
    cascadeCapexCr: C.offtake.cascadeCapexCrAt15Tpd * t / ref,
    epcCrPerTpd: C.capex.epcCrPerTpdAt15 * (ref / t) ** C.capex.epcScaleExponent,
    plantCapexCr: t * C.capex.epcCrPerTpdAt15 * (ref / t) ** C.capex.epcScaleExponent,
  };
}

/** Power energy ₹/kg: (process + final compression) / PF × tariff. PF=1 when workbookOriginal. */
export function powerEnergyInrPerKg({ deliveryMode = 'cascade', powerFactor = M().power.powerFactor, workbookOriginal = false, P = M().power, interimFraction = 0 } = {}) {
  let comp;
  if (deliveryMode === 'interim') {
    const f = Math.max(0, Math.min(1, interimFraction));
    comp = f * P.cascadeCompressionKwhPerKg + (1 - f) * P.pipelineCompressionKwhPerKg;
  } else {
    comp = deliveryMode === 'cascade' ? P.cascadeCompressionKwhPerKg : P.pipelineCompressionKwhPerKg;
  }
  const kwh = P.processKwhPerKg + comp;
  const pf = workbookOriginal || !(powerFactor > 0) ? 1 : powerFactor;
  return kwh / pf * P.tariffInrPerKvah;
}

/**
 * Cash operating cost ₹/kg (workbook basis). Excludes annualised plant/spur capital and FOM income.
 * Compression/transport payments are credits (not in cash cost); gas loss valued at ACP price.
 */
export function cashOperatingInrPerKg(opts = {}) {
  const C = M();
  const {
    tpd = 15,
    days = 330,
    utilisation = C.plantLoadFactor.steady,
    deliveryMode = 'cascade',
    cascadeKm = C.offtake.workbookCascadeKm,
    ownLeadKm = C.napier.workbookOwnLeadKm,
    contractLeadKm = C.napier.workbookContractLeadKm,
    methaneYield = C.biomethane.methaneYieldWorkbook,
    workbookOriginal = false,
    powerFactor = workbookOriginal ? 1 : C.power.powerFactor,
    contractedKva = workbookOriginal ? C.power.workbookFixedKva : null,
    staff = workbookOriginal ? C.opex.workbookStaff : null,
    adminCrYr = workbookOriginal ? C.opex.workbookAdminCr : null,
    projectCostExLandCr = null,
  } = opts;

  const ratio = napierKgPerKgCbg(methaneYield);
  const feed = blendedDeliveredInrPerT({
    tpd, napierKgPerKg: ratio, utilisation, days, ownLeadKm, contractLeadKm,
  });
  const scale = tpdScale(tpd);
  const annualKg = feed.annualKg;
  const kva = contractedKva != null ? contractedKva : scale.contractedKva;
  const staffN = staff != null ? staff : scale.staff;
  const adminCr = adminCrYr != null ? adminCrYr : scale.adminCrYr;
  const epcCr = scale.plantCapexCr;
  const cascadeCapexCr = deliveryMode === 'cascade' || deliveryMode === 'interim' ? scale.cascadeCapexCr : 0;
  // Project cost ex-land for insurance: EPC + preop 6% + cascade fill (workbook cascade case).
  const pcCr = projectCostExLandCr != null ? projectCostExLandCr : epcCr * 1.06 + cascadeCapexCr;

  const feedstock = feed.blendedInrPerT * ratio / 1000;
  const powerEnergy = powerEnergyInrPerKg({
    deliveryMode,
    powerFactor,
    workbookOriginal,
    interimFraction: deliveryMode === 'interim' ? (opts.interimFraction ?? 0) : 0,
  });
  const demand = kva * C.power.demandChargeInrPerKvaMonth * 12 / annualKg;
  const chemicals = C.opex.chemicalsInrPerKg;
  const repairs = C.opex.repairsPctEpc * epcCr * 1e7 / annualKg;
  const insurance = C.opex.insurancePctProjectExLand * pcCr * 1e7 / annualKg;
  const labour = staffN * C.opex.lakhPerHead * 1e5 / annualKg;
  const admin = adminCr * 1e7 / annualKg;
  const logistics = deliveryMode === 'pipeline' || deliveryMode === 'trunk' || deliveryMode === 'cgd'
    ? C.offtake.injectionOmInrPerKg
    : cascadeLogisticsInrPerKg(cascadeKm);
  const priceKg = PRICE_SCHEMES.acp_gobardhan.inrPerMmbtu * PRICE_SCHEMES.acp_gobardhan.mmbtuPerKg;
  const gasLossShare = deliveryMode === 'pipeline' || deliveryMode === 'trunk' || deliveryMode === 'cgd'
    ? C.offtake.pipelineGasLossShare
    : C.offtake.cascadeGasLossShare;
  const gasLoss = priceKg * gasLossShare;

  const lines = {
    feedstock, powerEnergy, demand, chemicals, repairs, insurance, labour, admin, logistics, gasLoss,
  };
  const cashCost = Object.values(lines).reduce((s, v) => s + v, 0);
  return {
    cashCost,
    lines,
    ratio,
    deliveredInrPerT: feed.blendedInrPerT,
    feed,
    scale,
    annualKg,
    epcCr,
    projectCostExLandCr: pcCr,
    priceKg,
  };
}

/** FOM net ₹/kg CBG (income positive). MDA off under workbook. */
export function fomNetInrPerKg(F = M().fom) {
  const sold = F.kgPerKgCbg * F.soldShare;
  const unsold = F.kgPerKgCbg * (1 - F.soldShare);
  const income = sold * (F.priceInrPerT + (F.mdaInrPerT || 0) - F.dryingInrPerT) / 1000;
  const disposal = unsold * F.disposalInrPerT / 1000;
  return income - disposal;
}

/** Snapshot helper for golden / corrected cases. */
export function workbookSnapshot(kind = 'original') {
  if (kind === 'original') {
    return cashOperatingInrPerKg({
      workbookOriginal: true,
      methaneYield: M().biomethane.methaneYieldWorkbook,
      cascadeKm: M().offtake.workbookCascadeKm,
      ownLeadKm: M().napier.workbookOwnLeadKm,
      contractLeadKm: M().napier.workbookContractLeadKm,
      deliveryMode: 'cascade',
    });
  }
  if (kind === 'corrected') {
    return cashOperatingInrPerKg({
      workbookOriginal: false,
      methaneYield: M().biomethane.methaneYieldM3PerKgVs,
      cascadeKm: M().offtake.workbookCascadeKm,
      ownLeadKm: M().napier.workbookOwnLeadKm,
      contractLeadKm: M().napier.workbookContractLeadKm,
      deliveryMode: 'cascade',
    });
  }
  if (kind === 'pipeline2km') {
    return cashOperatingInrPerKg({
      workbookOriginal: false,
      methaneYield: M().biomethane.methaneYieldM3PerKgVs,
      deliveryMode: 'pipeline',
      cascadeKm: 0,
      // pipeline spur distance is site input; cash opex uses injection O&M + lower compression energy
    });
  }
  throw new Error(`Unknown workbook snapshot kind: ${kind}`);
}
