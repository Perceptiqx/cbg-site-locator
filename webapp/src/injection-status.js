/** Normalise listed IP/SV or CGS status for checks (not scored). */
export function normaliseInjectionStatus(raw) {
  const s = String(raw || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (/commission|operat/.test(s)) return 'commissioned';
  if (/under_construction|construction|wip|civil/.test(s)) return 'under_construction';
  if (/plan|propos/.test(s)) return 'planned';
  return 'unknown';
}

export function featureStatus(hit) {
  return hit?.f?.properties?.status ?? hit?.status ?? null;
}
