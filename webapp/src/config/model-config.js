// Model constants live in public/data/feedstock_library.json as { value, unit, source, confidence, status }.
import LIBRARY from '../../public/data/feedstock_library.json' with { type: 'json' };

export const GLOBALS = LIBRARY.globals;
export const cfg = name => {
  if (!(name in GLOBALS)) throw new Error(`Missing model constant: ${name}`);
  return GLOBALS[name].value;
};

export const PRICE_SCHEMES = cfg('price_schemes');
export const DEFAULT_PRICE_SCHEME = cfg('default_price_scheme');
export const COMPRESSION_PAY = cfg('compression_pay_inr_per_kg');
export const TRANSPORT_PAY_BANDS = cfg('transport_pay_bands');
export const TRANSPORT_PAY_ROUTES = GLOBALS.transport_pay_bands.applies_to;
export const INCLUDE_DELIVERY_PAY = cfg('include_delivery_pay_in_base');
export const CENTRAL_AID = cfg('central_capital_assistance');
export const STATE_INCENTIVE = cfg('state_incentive');
export const CAPEX_CR_PER_TPD = { ...GLOBALS.capex_inr_cr_per_tpd, value: cfg('capex_inr_cr_per_tpd') };
export const MACHINERY_SHARE = GLOBALS.machinery_capex_share;
export const COMPETITION = {
  competitorRadiusKm: cfg('competitor_radius_km'), maxCompetitionPct: cfg('max_competition_pct'), statusWeights: cfg('competitor_status_weights'),
  feedKeywords: cfg('competitor_feed_keywords'), genericCodes: GLOBALS.competitor_feed_keywords.generic_codes,
};
export const DAIRY_FODDER = cfg('dairy_fodder_competition');
export const REASONABLE_ENDEAVOURS_FACTOR = cfg('reasonable_endeavours_factor');
export const FLOOD_GATE = cfg('flood_gate');

/** Every constant whose status is 'verify', for the handbook check list. */
export const toVerify = () => Object.entries(GLOBALS).filter(([, v]) => v?.status === 'verify').map(([k, v]) => ({ key: k, value: v.value, unit: v.unit, source: v.source }));
