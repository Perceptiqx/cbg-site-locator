import { OFFTAKE_COSTING_81 } from './config/boot-constants.js';

export const DETOUR = {
  base: OFFTAKE_COSTING_81?.detourBase ?? 1.35,
  min: 1.1,
  max: 2,
  shrinkKm: OFFTAKE_COSTING_81?.detourShrinkKm ?? 25,
};
