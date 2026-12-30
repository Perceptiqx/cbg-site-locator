// Pure helpers for leave-site confirmation (safe for unit tests).
import { km } from './lib/geo.js';

export function isOutsideCatchment(clickPt, sitePt, radiusKm) {
  if (!clickPt || !sitePt || !Number.isFinite(+radiusKm)) return false;
  return km(sitePt, clickPt) > +radiusKm;
}

export function resolveCatchmentRadiusKm({ draftRadius, domRadius, fallback = 25 } = {}) {
  if (Number.isFinite(+domRadius) && +domRadius >= 5 && +domRadius <= 75) return +domRadius;
  if (Number.isFinite(+draftRadius) && +draftRadius > 0) return +draftRadius;
  return fallback;
}
