/**
 * Constants needed before the site-analysis chunk loads.
 * Values match feedstock_library.json. The full library stays off the boot graph
 * so the initial JS transfer can stay within the 350000-byte budget.
 */
export const GAIL_OFFTAKE = {
  routePreference: ['trunk', 'cgd', 'cascade'],
  credit: { trunk: 1, cgd: 1, cascade: 1 },
  reachKm: { trunk: 20, cgd: 40 },
  gaNeighbourKm: 60,
  capByGaResidual: ['cgd', 'cascade'],
  capByGaResidual81: [],
  trunkStandaloneMinTpd: 10,
  trunkStandaloneAid: true,
  injectionPointCapacityTpd: {},
  reachBasis: 'road_km',
};

export const SNAPSHOT_STALE_DAYS = {
  weekly: 10,
  monthly: 35,
  quarterly: 100,
  yearly: 400,
};

export const COMPRESSION_PAY = {
  cascade: 8,
  dcu: 8,
  cgd: 2,
  trunk: 2,
};

export const APTG_GRID_BBOX = [76.5, 12.5, 85, 20];
export const APTG_TILE_DEG = 0.25;
export const GRID_CELL_M = { fine: 250, coarse: 1000 };

export const OFFTAKE_COSTING_81 = {
  cascadeLogisticsInrPerKgAt40Km: 4.7,
  cascadeFillCapexCr: 2,
  injectionSkidCr: 2.5,
  steelSpurCrPerKm: 1,
  injectionOmInrPerKg: 0.75,
  cascadeCompressionKwhKg: 0.3,
  pipelineCompressionKwhKg: 0.22,
  cascadeGasLossShare: 0.005,
  pipelineGasLossShare: 0.002,
  detourBase: 1.35,
  detourShrinkKm: 25,
  cascadeLogisticsBaseInrPerKg: 1.5,
  cascadeLogisticsPerKm: 0.08,
  cascadeFillCapexCrAt15Tpd: 2,
};
