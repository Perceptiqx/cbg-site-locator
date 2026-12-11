// Model constants live in public/data/feedstock_library.json as { value, unit, source, confidence, status }.
import LIBRARY from '../../public/data/feedstock_library.json' with { type: 'json' };

export const GLOBALS = LIBRARY.globals;
export const cfg = name => {
  if (!(name in GLOBALS)) throw new Error(`Missing model constant: ${name}`);
  return GLOBALS[name].value;
};
export const meta = name => {
  if (!(name in GLOBALS)) throw new Error(`Missing model constant: ${name}`);
  return GLOBALS[name];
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
  competitorRadiusKm: cfg('competitor_radius_km'),
  radiusKm: cfg('competition_radius_km'),
  maxCompetitionPct: cfg('max_competition_pct'),
  statusWeights: cfg('competitor_status_weights'),
  feedKeywords: cfg('competitor_feed_keywords'),
  genericCodes: GLOBALS.competitor_feed_keywords.generic_codes,
  napierOverlap: GLOBALS.competitor_feed_keywords.napier_overlap || {},
};
export const COMPETITION_RADIUS_KM = cfg('competition_radius_km');
export const OWN_PROJECT_IDS = cfg('own_project_ids');
export const LFOM = cfg('lfom');
export const CASCADE_COMPETITION = cfg('cascade_competition');
export const GAIL_SYNCHRO_CGD = cfg('gail_synchro_cgd');
export const DAIRY_FODDER = cfg('dairy_fodder_competition');
export const REASONABLE_ENDEAVOURS_FACTOR = cfg('reasonable_endeavours_factor');
export const FLOOD_GATE = cfg('flood_gate');
export const FLOOD_MITIGATION = cfg('flood_mitigation');
export const HABITATION_SETBACK = cfg('habitation_setback');
export const ECONOMICS_SCALE = cfg('economics_scale');
export const SITE_SCORE_WEIGHTS = cfg('site_score_weights');
export const SITE_SCORE_SCALES = cfg('site_score_scales');
export const LAND_USE_GATE = cfg('land_use_gate');
export const ROAD_ACCESS_GATE = cfg('road_access_gate');
export const NAPIER_MILL_PRICE = cfg('napier_mill_price');
export const PROCUREMENT_SCALE = cfg('procurement_score_scale');
export const NAPIER_BOOK = cfg('napier_book');
/** Model 8.7 fixed Napier requirement (t fresh / t CBG). */
export const NAPIER_T_PER_T_CBG = cfg('napier_t_per_t_cbg');
export const PROJECT_COST = cfg('project_cost_priors');
export const PROJECT_COST_RANGE = { low: GLOBALS.project_cost_priors.low, high: GLOBALS.project_cost_priors.high };
export const OPEX = cfg('opex_priors');
export const OPEX_RANGE = { low: GLOBALS.opex_priors.low, high: GLOBALS.opex_priors.high };
export const GAIL_OFFTAKE = cfg('gail_offtake');
export const ROUTE_PORTFOLIO = cfg('route_portfolio');
export const DIGESTATE_MASS = cfg('digestate_mass_factor');
export const FOM_MARKET = cfg('fom_market');
export const FOM_CROPLAND_PRIOR = { ...GLOBALS.fom_cropland_share_prior };
export const LAND_ACCOUNTING = cfg('land_accounting');
export const LIVESTOCK_SITES = cfg('livestock_sites');
export const SEASONALITY_81 = cfg('procurement_seasonality_81');
export const INTERIM_INJECTION_81 = cfg('interim_injection_81');
export const OFFTAKE_COSTING_81 = cfg('offtake_costing_81');
export const DISPOSAL_INR_T = cfg('digestate_disposal_inr_per_t');
export const DOWNSIDE = cfg('downside');
export const CASHFLOW = cfg('cashflow');
export const OPERATING_BASE = cfg('operating_base');
export const UPSIDE_SCENARIO = cfg('upside_scenario');
export const MARGA_15TPD = cfg('marga_15tpd');
export const BANK_GUARANTEE = cfg('bank_guarantee');
export const AVAILABLE_EQUITY = { ...GLOBALS.available_equity_share };
export const APTG_GRID_BBOX = cfg('aptg_grid_bbox');
export const APTG_TILE_DEG = cfg('aptg_tile_deg');
export const GA_ABSORPTION_BAND = cfg('ga_station_absorption_band');
export const BUILDINGS_MIN_CONFIDENCE = cfg('buildings_min_confidence');
export const CROPLAND_NDVI_THRESHOLD = cfg('cropland_ndvi_threshold');
export const GRID_CELL_M = cfg('grid_cell_m');
export const SNAPSHOT_STALE_DAYS = cfg('snapshot_stale_days');
export const HANDBOOK_POLICY_2026 = cfg('handbook_policy_2026');
const signed = x => `${x < 0 ? '−' : '+'}${Math.round(Math.abs(x) * 100)}%`;
const outAbs = DOWNSIDE.outputAbsUtil ?? (DOWNSIDE.output != null ? 1 + DOWNSIDE.output : 0.8);
const outPts = `, Output ${Math.round(outAbs * 100)}%`;
export const DOWNSIDE_TEXT = `tornado: price ${signed(DOWNSIDE.price)}, Napier ${signed(DOWNSIDE.feed)}, power ${signed(DOWNSIDE.power)}${outPts}, no state incentive; plus one bad-year line (price −5% + Napier +15% + Output 80% absolute); cash-flow downside = bad year only; compression payment excluded${DOWNSIDE.keepTransportPay ? ', cascade transport payment kept' : ''}`;

/** Every constant whose status is 'verify', for the handbook check list. */
export const toVerify = () => Object.entries(GLOBALS).filter(([, v]) => v?.status === 'verify').map(([k, v]) => ({ key: k, value: v.value, unit: v.unit, source: v.source }));
