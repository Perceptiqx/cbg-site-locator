import { INJECTION_POINT_STATUS } from './config/model-config.js';

/** Normalise listed IP/SV or CGS status into library keys. */
export function normaliseInjectionStatus(raw) {
  const s = String(raw || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (/commission|operat/.test(s)) return 'commissioned';
  if (/under_construction|construction|wip|civil/.test(s)) return 'under_construction';
  if (/plan|propos/.test(s)) return 'planned';
  return 'unknown';
}

export function injectionAccessMultiplier(status, cfg = INJECTION_POINT_STATUS) {
  const key = normaliseInjectionStatus(status);
  return cfg?.multipliers?.[key] ?? cfg?.multipliers?.unknown ?? 0.7;
}

export function injectionLeadExtraMonths(status, cfg = INJECTION_POINT_STATUS) {
  return normaliseInjectionStatus(status) === 'planned' ? (cfg?.plannedLeadExtraMonths ?? 6) : 0;
}

export function featureStatus(hit) {
  return hit?.f?.properties?.status ?? hit?.status ?? null;
}
