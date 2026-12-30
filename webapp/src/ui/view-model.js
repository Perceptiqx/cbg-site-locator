/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * Model 8.8 view-model: maps evaluateSite() output → screen field objects.
 * Screens must not recompute economics; they read these fields.
 * No HTML / layout here — mockups are the source of truth for copy and structure.
 */
import { SITE_WEIGHTS, pendingHardGates, HARD_GATE_KINDS } from '../sitescore.js';
import { CASHFLOW, MARGA_15TPD, PRICE_SCHEMES, STATE_INCENTIVE, UPSIDE_SCENARIO } from '../config/model-config.js';
import { SCENARIOS } from '../cashflow.js';
import { crf, economics } from '../engine.js';
import { contractedKva, requiredVoltage } from '../config/utility-rules.js';
import { moneyBand, scoreBand } from './score-band.js';
import { marginTornado, moneyScenarios, buildAndFund } from '../margin-tornado.js';
import { displayRouteLabel, selectedRouteOf, selectedRouteLabel } from '../route-label.js';
import { gailPayStatus } from '../policy-status.js';
import { defaultLoanStructure } from '../loan-structure.js';
import { sourceFailureNote } from '../lib/source-trust.js';

const fin = v => Number.isFinite(v);
const ACRES_PER_KM2 = 247.10538;
/** Visible Site copy: supply cover after water and competing plants. */
export const SUPPLY_COVER_DEFINITION = 'Supply cover = usable grass supply after water and competing plants ÷ your need';
const PART_KEYS = ['economics', 'offtake', 'feedstock', 'water', 'power'];
const PART_PLAIN = {
  economics: { label: 'Running cost here', go: 'money' },
  offtake: { label: 'Selling the gas', go: 'site-gas' },
  feedstock: { label: 'Napier grass supply', go: 'site-grass' },
  water: { label: 'Water for the plant', go: 'site-water' },
  power: { label: 'Power connection', go: 'site-power' },
};
const fmt = (v, d = 0) => fin(v) ? v.toLocaleString('en-IN', { maximumFractionDigits: d }) : '—';
const rs = (v, d = 2) => fin(v) ? `${v < 0 ? '−' : ''}₹${fmt(Math.abs(v), d)}` : '—';
const sum = (...values) => values.reduce((a, v) => a + (fin(v) ? v : 0), 0);
const partsNote = (...values) => values.map(v => rs(v)).join(' + ');

/**
 * Price-to-profit rows from basis economics.
 * Credits (FOM sales, state incentive, delivery payments) are signed positive;
 * costs negative; gas price positive. Sum of `valueKg` equals margin within rounding.
 */
export function priceToProfitRows(C, I = {}) {
  if (!C || !fin(C.priceKg) || !fin(C.marginKg)) return { rows: [], marginKg: null, sumKg: null };
  const { cash = {}, financing = {}, capital = {} } = C.breakdown || {};
  const row = (id, label, valueKg, note, status = 'Estimate') => ({
    id, label, valueKg, note, status,
    kind: id === 'gasPrice' ? 'price' : valueKg < 0 ? 'cost' : 'credit',
  });
  const price = C.priceStack || {}, truck = (C.basisRoute || I.deliveryMode) === 'cascade';
  // For a user-weighted route mix the engine exposes blended delivery (including
  // its spur recovery), power and plant capital, NOT a blended cash breakdown.
  const blend = C.basisRoute === 'portfolio', costs = C.costs || {};
  const electricity = blend ? costs.power : sum(cash.powerEnergy, cash.powerDemand);
  const delivery = blend ? costs.delivery : cash.delivery;
  const cap = blend ? sum(costs.capital, capital.waterWorks) : sum(...Object.values(capital));
  const rows = [
    row('gasPrice', 'Gas after allowances', C.priceKg, `${rs(C.grossPriceKg, 0)} before ${fmt(price.salesAllowancePct)}% quality and ${fmt(price.creditLossPct)}% bad-debt allowance`, 'Estimate'),
    row('feedstock', I.napierShare < 100 ? 'Feedstock, bought and hauled' : 'Napier', -sum(cash.feedstock),
      I.napierShare < 100 ? 'Across the selected feeds' : `${fmt(I.napierRatio, 1)} t grass per t gas · ${rs(C.procurement?.deliveredPerT, 0)}/t at the gate`, 'Estimate'),
    row('electricity', 'Electricity', -sum(electricity), `Units ${rs(blend ? electricity - cash.powerDemand : cash.powerEnergy)} + connection charge ${rs(cash.powerDemand)}`, 'Estimate'),
    row('staff', 'Staff / repairs / other', -sum(cash.labour, cash.maintenance, cash.other), partsNote(cash.labour, cash.maintenance, cash.other), 'Estimate'),
    row('waterFinance', 'Water / credit / stock finance', -sum(cash.water, cash.creditAllowance, financing.procurementWorkingCapital), partsNote(cash.water, cash.creditAllowance, financing.procurementWorkingCapital), 'Estimate'),
    row('delivery', 'Delivery net of GAIL pay', -sum(delivery), blend ? 'Including pipe works and GAIL delivery payments' : `After GAIL delivery payments of ${rs(C.deliveryCreditKg)} per kg`, 'Estimate'),
    row('capital', 'Capital recovery', -sum(cap), blend ? 'Plant, power and water works; pipe works are counted in delivery' : `${rs(C.upfrontCr, 1)} cr less ${rs(C.aidCr, 1)} cr grant, over ${fmt(I.years)} years at ${fmt(I.interestPct, 1)}%`, 'Estimate'),
    row('fomSales', 'Fertiliser', -sum(cash.fomSales, cash.digestateDisposal), I.manualOverrides?.manureNetLakhYr ? 'After processing and disposal costs' : `${fmt(MARGA_15TPD.fom.kgPerKgCbg, 1)} kg per kg gas, ${fmt(MARGA_15TPD.fom.soldShare * 100)}% sold`, 'Estimate'),
    row('stateCredit', 'AP incentive', sum(C.stateCreditKg), C.stateCreditKg ? `${fmt(STATE_INCENTIVE.AP?.fciShare * 100)}% of plant cost over ${fmt(C.capitalAid?.stateYears)} years · to be confirmed` : 'Not counted here', 'Estimate'),
  ];
  // Round successive balances, not each item independently: visible rupees also add up.
  let sumKg = 0, paisa = 0;
  for (const r of rows) {
    sumKg += r.valueKg;
    const balance = Math.round(sumKg * 100);
    r.displayKg = (balance - paisa) / 100;
    paisa = balance;
  }
  // A total is not an additional component of profit.
  return { rows, marginKg: C.marginKg, sumKg, total: { id: 'profit', label: 'Your profit', valueKg: C.marginKg, kind: 'total' } };
}

const PLOT = {
  setback: ['Homes nearby', 'LAND'], flood: ['Flood level', 'FLOOD'],
  landUse: ['Land use', 'LAND'], roadAccess: ['Road access', 'ROAD'],
};

function plotChecks(A, I) {
  return Object.entries(PLOT).map(([id, [label, tag]]) => {
    const g = A?.score?.gates?.find(x => x.kind === id) || {};
    const failed = g.ok === false || g.status === 'fail', passed = g.ok === true || g.status === 'pass';
    const km = A?.scoreInputs?.habitationKm, road = g.km ?? A?.roadAccessKm;
    const platformCr = A?.autoFloodPlatform?.floodMitigationCapexCr;
    const note = {
      setback: `${fin(km) ? `Nearest mapped homes: ${fmt(km, 2)} km. ` : ''}Keep the plant ${fmt(I.setbackKm, 1)} km from the village edge.`,
      flood: failed ? 'Flooding could stop construction on this spot. Check the highest flood level before committing.'
        : passed ? 'The flood check is clear for this pin.' : `Get the highest flood level from the revenue office.${platformCr > 0 ? ` Raising the platform is budgeted at ${rs(platformCr * 100, 0)} lakh.` : ''}`,
      landUse: failed ? 'The land-use check rules out building here. Move the plant footprint.'
        : passed ? 'The mapped land use is suitable. Check title and boundaries.' : 'Check title and whether conversion to industrial use is needed.',
      roadAccess: fin(road) ? `Nearest all-weather road: ${fmt(road, 1)} km. Check the truck approach.`
        : g.status === 'review' ? 'No all-weather road mapped near the pin. Check truck access.' : 'Road access has not been checked here.',
    }[id];
    return { id, label, tag, failed, passed, note, band: scoreBand(failed ? 0 : passed ? 100 : 50) };
  });
}

/** Unresolved checks by default; the interactive checklist also keeps checked rows so they can be undone. */
export function todoItems(A, { includeDone = false, confirmations = {} } = {}) {
  const checks = A?.decision?.verify || [], I = A?.basisInputs || A?.inputs || {};
  const C = A?.basisEconomics || A?.economics || {}, N = A?.basisNeeds || A?.needs || {}, E = I.evidence || {};
  const plots = plotChecks(A, I), out = [];
  function add(k, done, type, what, reason, ask, proof, evidenceKey) {
    const id = `verify:${k}`, saved = confirmations[id] ?? E.todos?.[id];
    done = (typeof saved === 'boolean' ? saved : saved?.done) ?? done;
    if (!done || includeDone) out.push({ id, done, type, what, reason, ask, proof, evidenceKey, proofName: saved?.proofName, go: 'todo' });
  }
  const by = Object.fromEntries(checks.map(c => [c.k, c]));
  if (by.economics) {
    const move = C.annualKg > 0 && I.years > 0 && fin(I.interestPct) ? 1e7 * crf(I.interestPct / 100, I.years) / C.annualKg : null;
    add('economics', !by.economics.bad || !!I.manualOverrides?.plantCapexCr, 'MONEY', `Get an EPC quote for a ${fmt(I.tpd)} t/day plant`,
      `${fin(move) ? `Every ₹1 cr on the plant moves profit by about ${rs(move, 1)}/kg. ` : ''}Confirm the price to build before committing.`, '2–3 EPC firms', 'Add quote', 'evidence.todos.verify:economics');
  }
  if (by.feedstock) {
    const purchased = A?.supply?.feeds?.find(f => f.id === 'napier')?.purchaseT;
    const per100 = C.annualKg > 0 && fin(purchased) ? purchased * (I.utilisationPct / 100) * 100 / C.annualKg : null;
    const napier = (I.napierShare ?? 100) > 0;
    add('feedstock', !by.feedstock.bad, 'MONEY', napier ? `Sign Napier contracts or leases for ${fmt(N.acres)} acres` : 'Sign supply contracts for the selected feeds',
      `${C.costKg > 0 && fin(C.breakdown?.cash?.feedstock) ? `Feedstock is ${fmt(100 * C.breakdown.cash.feedstock / C.costKg)}% of cost. ` : ''}${napier && fin(per100) ? `Each ₹100/t on grass costs ${rs(per100, 1)}/kg in profit.` : 'Lock in enough supply for every month.'}`, 'Farmers, FPOs', 'Add contract', 'evidence.feedstock');
  }
  const lfom = A?.estimate?.lfom;
  if (lfom?.band && (lfom.band.id === 'watch' || lfom.band.id === 'problem') && fin(lfom.landNeededAcres)) {
    add('lfom', !!E.todos?.['verify:lfom']?.done, 'SITE',
      `Plan liquid manure use: recycle more as dilution water, or line up farmers/FPOs for ${fmt(lfom.landNeededAcres)} acres`,
      `Surplus liquid manure is ${fmt(lfom.surplusM3Yr)} m³ a year (${fmt((lfom.share25 || 0) * 100)}% of cultivated land within 25 km).`,
      'Farmers, FPOs', 'Add plan', 'evidence.todos.verify:lfom');
  }
  if (by.power) add('power', !by.power.bad, 'SITE', `Get a DISCOM feasibility letter for a ${fmt(N.kva)} kVA, ${fmt(N.supplyKv)} kV connection`,
    'Confirms the substation has room and fixes the line route and cost.', 'Local DISCOM', 'Add letter', 'powerConfirmed');
  if (by.site) {
    add('site', !by.site.bad, 'SITE', `Walk the plot: keep ${fmt(I.setbackKm, 1)} km from the village edge and confirm road access`,
      `Grass trucks bring ${fmt(N.tDay)} t a day. Check the route and village boundary on foot.`, 'Site visit', 'Add photos', 'evidence.setback');
    if (!plots[1].passed || E.flood === 'pass') add('flood', E.flood === 'pass', 'SITE', 'Get the highest flood level for the plot', plots[1].note, 'Revenue office', 'Add level', 'evidence.flood');
    add('title', E.title === 'pass', 'SITE', 'Check land title, boundaries and conversion to industrial use', 'Ownership and permission to build must be clear before spending on this plot.', 'Tahsildar', 'Add title', 'evidence.title');
  }
  if (by.water && (A?.score?.parts?.water?.v < 0.6 || I.waterSupplyM3Day < N.waterM3Day || E.water)) {
    add('water', !by.water.bad, 'SITE', 'Test water supply in the dry season', `The plant needs ${fmt(N.waterM3Day)} m³ a day. Test how much a bore can supply.`, 'Hydrogeologist', 'Add bore test', 'evidence.water');
  }
  const terms = by.offtake || by.tapoff;
  if (terms) add(terms.k, !terms.bad, 'PAPER', 'Agree GAIL terms: quantity, delivery point, pressure and gas quality',
    'Put the commercial terms in writing before committing gas.', I.deliveryMode === 'trunk' ? 'GAIL, PIL' : 'GAIL, gas operator', 'Add terms', 'evidence.offtake');
  // Model 9.3: replace “GAIL written confirmation” of pay rates with scheme registration.
  add('gobardhan_register', !!E.todos?.['verify:gobardhan_register']?.done || !!E.gobardhanRegistered,
    'PAPER', 'Register plant under GOBARdhan / GAIL synchro scheme',
    'Published ACP and synchro pay rates apply once the plant is registered; cascade uptake letters still needed for truck share.',
    'GOBARdhan / GAIL', 'Add registration', 'evidence.todos.verify:gobardhan_register');
  return out;
}

/** Spare groundwater (ham/yr) from the CGWB assessment figures, when both sides are known. */
export function spareGroundwaterHam(category) {
  const available = category?.available_ham, draft = category?.draft_ham;
  if (!fin(available) || !fin(draft)) return null;
  return available - draft;
}

/** Whether contract kVA fits a mapped connection voltage (including verified rule alternatives). */
export function voltageFitsLoad(tpd, state, power = {}) {
  const ck = contractedKva(tpd);
  const rule = requiredVoltage(state, ck.kva);
  const need = rule ? [rule.kv, ...(rule.alternatives || [])] : [ck.kv];
  const selected = power.options?.selected?.kv;
  if (fin(selected) && need.includes(selected)) return true;
  const lead = power.lead;
  const offered = [
    ...(Array.isArray(lead?.voltages_kv) ? lead.voltages_kv : []),
    lead?.voltageKv, power.option?.kv,
  ].filter(fin);
  if (!offered.length) return false;
  return need.some(kv => offered.includes(kv));
}

/**
 * Largest compared TPD that clears supply cover ≥2×, voltage fit, water ≤10% of spare GW,
 * and bad-year profit ≥ ₹5/kg. Binding limit is the constraint that stops the next size up
 * (or the tightest constraint at the top compared size).
 */
export function bestSizeForSite(rows, { mode, state, category, days = 330, power = {} } = {}) {
  const list = (rows || []).filter(r => r.mode === mode).sort((a, b) => a.tpd - b.tpd);
  if (!list.length) return null;
  const spare = spareGroundwaterHam(category);
  const checks = r => {
    const bad = r.badYearMarginKg ?? r.downsideMargin;
    const plantHam = fin(r.waterM3Day) ? r.waterM3Day * days / 1e4 : null;
    const waterShare = spare > 0 && fin(plantHam) ? plantHam / spare : null;
    const grass = fin(r.feedCoverage) && r.feedCoverage >= 2;
    const profit = fin(bad) && bad >= 5;
    const water = waterShare != null && waterShare <= 0.1;
    const voltage = voltageFitsLoad(r.tpd, state, power);
    return {
      grass, profit, water, voltage,
      ok: grass && profit && water && voltage,
      cover: r.feedCoverage, bad, waterShare, spare,
    };
  };
  const scored = list.map(r => ({ row: r, ...checks(r) }));
  const pass = scored.filter(s => s.ok);
  const best = pass.length ? pass[pass.length - 1] : null;
  if (!best) return { tpd: null, scenarioId: null, bindingLimit: 'No compared size clears grass, power, water and bad-year profit together.', checks: scored };
  const next = scored.find(s => s.row.tpd > best.row.tpd);
  const nameFail = s => {
    if (!s.grass) return 'Grass';
    if (!s.voltage) return 'Power';
    if (!s.water) return 'Water';
    if (!s.profit) return 'Profit';
    return null;
  };
  let binding;
  if (next && !next.ok) binding = nameFail(next);
  else {
    // Tightest headroom among the four gates at the recommended size.
    const head = [
      { id: 'Grass', v: fin(best.cover) ? best.cover / 2 : 0 },
      { id: 'Water', v: best.waterShare != null ? 0.1 / Math.max(best.waterShare, 1e-9) : 0 },
      { id: 'Profit', v: fin(best.bad) ? best.bad / 5 : 0 },
      { id: 'Power', v: best.voltage ? 2 : 0 },
    ].sort((a, b) => a.v - b.v);
    binding = head[0].id;
  }
  return {
    tpd: best.row.tpd,
    scenarioId: best.row.id,
    bindingLimit: `${binding} limits you to ${fmt(best.row.tpd)} t/day`,
    binding,
    cover: best.cover,
    checks: scored,
  };
}

function siteFields(A, I, C, parts, plots) {
  const X = A?.estimate || {}, SI = A?.scoreInputs || {}, L = SI.analysis || {}, N = A?.basisNeeds || A?.needs || {};
  const book = X.procurement?.selected || {}, land = X.procurement?.landAccounting || {}, G = X.groundwater || {};
  const lead = X.power?.lead, mode = A?.basisRoute || I.deliveryMode, truck = mode === 'cascade';
  const tap = mode === 'cgd' ? L.cgs : L.tapoff, km = truck ? I.roadKm : tap?.d;
  const route = SI.routes?.find(r => r.mode === mode);
  const gwCat = SI.gwCat || {};
  const catRaw = G.category && G.category !== 'unknown' ? G.category : null;
  const cat = gwCat.displayCategory || catRaw;
  const trend = G.trendMYr;
  const dry = G.n > 0 ? G.summer : null;
  const f = (value, label, warn = false) => ({ value, label, warn });
  const by = Object.fromEntries(parts.map(p => [p.id, p]));
  const card = (id, part, jump, note, facts) => ({ ...by[part], id, jump, note, facts });
  const gas = card('gas', 'offtake', 'Selling gas', truck
    ? `Deliver gas to GAIL by truck${fin(km) ? `, about ${fmt(km, 1)} km each way` : ''}.`
    : fin(km) ? `Pipe gas into ${mode === 'cgd' ? 'the city gas network' : 'GAIL’s line'} ${fmt(km, 1)} km away. No truck haul.`
      : 'Check the route to get gas to the buyer.', [
    f(fin(km) ? `${fmt(km, 1)} km` : 'Not mapped', truck ? 'average road haul' : `${mode === 'cgd' ? 'City gas connection' : 'GAIL tap-off'}${tap?.f?.properties?.name ? `, ${tap.f.properties.name}` : ''}`),
    truck ? f(fmt(I.cascadePlan?.vehicles), 'vehicles needed') : f(`${rs(route?.worksCr, 1)} cr`, `${fmt(I.pipelineKm, 1)} km spur pipe + meter skid`),
    f(`${rs(C.deliveryCreditKg)} / kg`, truck ? 'GAIL delivery payment' : 'GAIL compression payment'),
    truck ? f(fmt(I.cascadePlan?.outletsUsed), 'outlets serving the plant') : f(mode === 'trunk' && fin(I.tapRoadKm) && I.tapRoadKm <= 20 ? 'Day 1' : 'Pipeline', 'planned delivery route'),
  ]);
  const cultivated = land.cultivatedAcres || {}, procurable = land.interestedAcres || {};
  const openKm2 = land.groups?.unused;
  const openAcres = fin(openKm2) ? openKm2 * ACRES_PER_KM2 : null;
  const landHeadroom = fin(procurable.base) && fin(N.acres) && N.acres > 0 ? procurable.base / N.acres : null;
  const rangeLine = (base, low, high, unit = '') => fin(base)
    ? `${fmt(base)}${unit}${fin(low) && fin(high) ? ` (${fmt(low)}–${fmt(high)}${unit})` : ''}`
    : '—';
  const lfom = X.lfom;
  const compPct = fin(I.competingByFeed?.napier) ? I.competingByFeed.napier
    : (fin(I.competingSupplyPct) ? I.competingSupplyPct : null);
  const lfomTile = lfom && fin(lfom.surplusM3Yr)
    ? f(
      `Liquid manure: ${fmt(lfom.surplusM3Yr)} m³ a year needs ${fmt(lfom.landNeededAcres)} acres — ${fin(lfom.share25) ? fmt(lfom.share25 * 100) : '—'}% of cultivated land within 25 km (${fin(lfom.share50) ? fmt(lfom.share50 * 100) : '—'}% within 50 km)`,
      'liquid manure land',
    )
    : null;
  if (lfomTile && lfom?.band) lfomTile.band = scoreBand(
    lfom.band.id === 'problem' ? 20 : lfom.band.id === 'watch' ? 50 : (fin(lfom.score) ? lfom.score * 100 : 80),
  );
  const grass = card('grass', 'feedstock', 'Napier grass', (I.napierShare === 0) ? 'This plant uses other feeds instead of Napier.'
    : `You need ${fmt(N.acres)} acres of Napier${land.observed && fin(cultivated.base) ? `; there are ${fmt(cultivated.base)} acres of cultivated land within ${fmt(I.radius)} km.` : '. Check cultivated land with local growers.'}`, [
    f(fin(N.acres) ? `${fmt(N.acres)} acres` : '—', 'Napier land needed for this plant size'),
    f(rangeLine(cultivated.base, cultivated.low, cultivated.high, ' acres'), 'cultivated land in the catchment (base, pessimistic–optimistic)'),
    f(rangeLine(procurable.base, procurable.low, procurable.high, ' acres'), `procurable land (${fmt((land.interestedShare ?? 0.05) * 100)}% of cultivated)`),
    f(fin(openAcres) ? `${fmt(openAcres)} acres` : '—', 'grass, scrub and fallow (convertible open land)'),
    f(fin(book.coverage) ? `${fmt(book.coverage, 1)}×` : '—', 'supply cover after water and competing plants'),
    f(fin(book.deliveredPerT) ? `${rs(book.deliveredPerT, 0)} / t` : '—', `delivered at the gate${fin(book.averageRoadKm) ? `, ${fmt(book.averageRoadKm, 1)} km average haul` : ''}`),
    ...(lfomTile ? [lfomTile] : []),
    ...(fin(compPct) ? [f(`Other plants could claim ${fmt(compPct)}% of local Napier`, 'competition from registered plants')] : []),
  ]);
  grass.supplyCover = book.coverage ?? null;
  grass.landHeadroom = landHeadroom;
  grass.cultivatedAcres = cultivated;
  grass.procurableAcres = procurable;
  grass.openAcres = openAcres;
  grass.landNeededAcres = N.acres ?? null;
  grass.deliveredPerT = book.deliveredPerT ?? null;
  grass.coverDefinition = SUPPLY_COVER_DEFINITION;
  grass.lfom = lfom || null;
  grass.competingSupplyPct = compPct;
  // Prompt B feedstock factors (sitescore feedstockFactors85 labels → short UI bars).
  const factorLabels = {
    'Sign-up share': 'Sign-up share',
    'Farmer economics': 'Farmer economics',
    'Average haul road km': 'Haul distance',
    'Zone water assurance': 'Zone water',
    'Competition overlap': 'Competition',
    'Liquid manure land': 'Liquid manure',
  };
  grass.factorBars = Object.entries(factorLabels).flatMap(([key, label]) => {
    const fac = by.feedstock.factors.find(x => x.label === key);
    return fac ? [{ ...fac, label: label + (fac.known === false ? ' (not yet known)' : '') }] : [];
  });
  const water = card('water', 'water', 'Water', `${cat ? `Groundwater is classified as ${cat}. ` : 'Local groundwater conditions still need checking. '}${trend > 0 ? 'Levels are falling. ' : ''}Plan a test bore.`, [
    f(fin(dry) ? `${fmt(dry, 1)} m` : 'Not measured', 'below ground in dry season'),
    f(cat || 'Not checked', fin(gwCat.stage_pct) ? `${fmt(gwCat.stage_pct)}% of groundwater used in the ${gwCat.from_district ? 'district' : 'mandal'}` : 'groundwater category'),
    f(fin(trend) ? trend === 0 ? 'No change' : `${fmt(Math.abs(trend), 1)} m ${trend > 0 ? 'lower' : 'higher'}` : 'Not measured', 'than this time last year', trend > 0),
    f(`${fmt(N.waterM3Day)} m³ / day`, 'water needed at the plant'),
  ]);
  const power = card('power', 'power', 'Power', `${lead ? `A ${fin(lead.voltageKv) ? `${fmt(lead.voltageKv)} kV ` : ''}connection is mapped ${fmt(lead.d, 1)} km away.` : 'No suitable connection has been mapped yet.'} ${I.powerConfirmed ? 'The power company has confirmed the connection.' : 'Ask the DISCOM for a feasibility letter.'}`, [
    f(lead ? `${fmt(lead.d, 1)} km` : 'Not mapped', lead?.name || 'nearest suitable connection'),
    f(`${fmt(N.kva)} kVA`, `connection needed (${fmt(N.supplyKv)} kV)`), f(`${rs(C.costs?.power, 1)} / kg`, 'power cost per kg gas'),
    f(`${rs(I.manualOverrides?.tariff ? I.tariff : (X.tariff?.energy ?? I.tariff))} / unit`, `Power tariff${X.tariffVerified ? '' : ', still to verify'}`),
  ]);
  const open = plots.filter(g => !g.passed).length;
  const plot = { id: 'plot', label: 'The plot itself', jump: 'Plot and access', score100: open, band: scoreBand(plots.some(g => g.failed) ? 0 : open ? 50 : 100),
    note: "These don't change the score, but any one could stop you building on this exact spot.", facts: plots.map(g => ({ ...f(g.label, g.note), band: g.band })) };
  return { cards: [gas, grass, water, power, plot], plots, open, gas, grass, water, power };
}

const MOVERS = {
  priceMmbtu: 'gas price', priceScheme: 'government price not active', napierDelivered: 'grass volume and cost',
  'feedstockRates.napier.price': 'grass price at the farm', plantCapexCr: 'plant cost (EPC)', utilisationPct: 'output',
  interestPct: 'interest rate', labourLakhYr: 'staff cost', tariff: 'power tariff', kwhPerKg: 'power use',
  roadKm: 'truck distance', pipelineKm: 'pipeline length', connectionKm: 'power line length',
};

/** Project engine results into plain copy. Optional session data is supplied by the owning panel. */
const MANDAL_UNCONFIRMED_MSG = 'Site data could not be loaded. Check your connection.';
const MANDAL_PENDING_MSG = 'Confirming location in Andhra Pradesh and Telangana mandal coverage…';

export function analysisViewModel(A, { place = null, live = null, progress = null, history = [], workbenchRows = null, confirmations = {}, scoreReady = null, earlyEstimate = false, mandalGate = 'inside', moneyFinal = null, stillLoading = null } = {}) {
  const S = A?.score || {};
  const D = A?.decision || {};
  const C = A?.basisEconomics || A?.economics || {};
  const I = A?.basisInputs || A?.inputs || {}, SI = A?.scoreInputs || {}, L = SI.analysis || {};
  const V = A?.investment || {}, base = V.scenarios?.base || {}, stress = V.scenarios?.stress || V.scenarios?.p90 || {};
  const P = A?.estimate?.procurement?.selected || {}, bad = C.downside?.badYear || {};
  const K = D.feasibility?.keyNumbers || {};
  // Model 8.8 F.4: one payback everywhere — cash from build start (investmentCase base).
  const paybackYears = V.scenarios?.base?.paybackYears ?? K.paybackYears ?? null;
  const W = S.weights || SITE_WEIGHTS;
  const score = S.score;
  const pendingHard = pendingHardGates(S.gates);
  const bandOpts = {
    blockStrong: !!S.blockStrong || pendingHard.length > 0 || fin(S.bandCap),
    bandCap: pendingHard.length ? 79 : S.bandCap,
  };
  let band = scoreBand(score, bandOpts);
  const margin = C.marginKg;
  const mBand = moneyBand(margin);
  const p2p = priceToProfitRows(C, I);
  const todos = todoItems(A, { includeDone: true, confirmations });
  const openTodos = todos.filter(t => !t.done).length;

  const parts = PART_KEYS.map(k => {
    const p = S.parts?.[k];
    const v100 = p && fin(p.v) ? Math.round(p.v * 100) : null;
    return {
      id: k,
      ...PART_PLAIN[k],
      weightPct: W[k],
      score100: v100,
      band: scoreBand(v100),
      short: p?.short || p?.note || null,
      status: p?.status || null,
      earned: fin(p?.v) ? Math.round(p.v * W[k] * 10) / 10 : null,
      available: W[k],
      lost: fin(p?.v) ? Math.round((W[k] - p.v * W[k]) * 10) / 10 : W[k],
      factors: (p?.factors || []).map(f => ({
        label: f.label,
        score100: fin(f.value) ? Math.round(f.value * 100) : null,
        basis: f.basis || null,
        step: f.step || null,
        known: f.known,
        weight: f.weight,
        measured: f.measured ?? null,
        measuredText: f.measuredText ?? null,
        unit: f.unit ?? null,
        rule: f.rule ?? null,
        earned: f.earned ?? null,
        available: f.available ?? null,
        lost: f.lost ?? null,
        sourceName: f.sourceName ?? null,
        sourceDate: f.sourceDate ?? null,
        status: f.status ?? null,
        winBack: f.winBack ?? null,
        formula: f.formula ?? null,
      })),
    };
  });

  const gates = (S.gates || []).map(g => ({
    kind: g.kind,
    status: g.status,
    ok: g.ok,
    text: g.text,
    habitationKm: g.habitationKm ?? null,
    classCode: g.classCode ?? null,
    km: g.km ?? null,
  }));

  const plots = plotChecks(A, I), site = siteFields(A, I, C, parts, plots);
  const deliveryKg = C.costs?.delivery, powerKg = C.costs?.power;
  const deliveryCovered = fin(C.deliveryCreditKg) && C.deliveryCreditKg > 0 && fin(deliveryKg) && deliveryKg <= 0;
  const runningCostReason = [
    deliveryCovered ? 'GAIL payments cover delivery' : `Delivery ${rs(Math.abs(deliveryKg))}/kg`,
    `electricity ${rs(Math.abs(powerKg))}/kg`,
  ].join(' and ') + ' — among the cheapest in the area';
  const partReasons = [
    runningCostReason,
    site.gas.note, `${fmt(P.coverage, 1)}× your grass requirement within ${fmt(I.radius)} km.${Array.isArray(L.plants75) ? ` ${L.plants75.length} other gas plants within 75 km.` : ''}`,
    site.water.note, site.power.note,
  ];
  parts.forEach((p, index) => { p.reason = partReasons[index]; });
  const risk = (tag, text, stops = false) => ({ tag, text, stops });
  const loanCover = V.badYearDebtCover ?? V.scenarios?.downside?.minDscrPostRamp ?? stress.minDscrPostRamp ?? stress.minDscr;
  const risks = [
    ...(V.bankable === false && fin(loanCover) ? [risk('BANK', `Bankability needs base debt cover ≥ ${fmt(V.minDscrRequired ?? 1.3, 1)}× and bad-year cover ≥ ${fmt(V.minDscrBadYear ?? 1.0, 1)}× (bad-year cover here ${fmt(loanCover, 2)}×). Combined stress is informational only.`, loanCover < 1)] : []),
    ...plots.filter(g => !g.passed).map(g => risk(g.tag, g.note, g.failed)),
  ];
  for (const g of (S.gates || []).filter(g => !PLOT[g.kind] && g.ok === false)) {
    risks.push(risk(/water/i.test(g.text) ? 'WATER' : /buyer/i.test(g.text) ? 'GAS' : 'LAND', g.text, true));
  }
  if (fin(C.marginKg) && C.marginKg <= 0) risks.push(risk('BANK', 'Gas sales do not cover the full cost of the plant.', true));
  if (I.napierShare > 0 && P.coverage < 1) risks.push(risk('LAND', 'The grass within reach does not cover the plant’s needs.', true));
  if (A?.estimate?.power?.lead?.d > 10) risks.push(risk('POWER', site.power.note));
  if (A?.estimate?.groundwater?.trendMYr > 0) risks.push(risk('WATER', site.water.note));
  const selectedRoute = selectedRouteOf(A);
  if ((selectedRoute?.mode || selectedRoute?.id) === 'cascade') {
    risks.push(risk('GAS', 'Gas needs a truck route. Agree the delivery points and transport charges.'));
  }
  const positives = [
    ...((selectedRoute?.mode || selectedRoute?.id) === 'trunk' && L.tapoff?.d <= 20 && fin(L.tapoff?.d) ? [site.gas.note] : []),
    ...(I.napierShare > 0 && P.coverage >= 1 ? [`Local grass supply covers ${fmt(P.coverage, 1)}× the plant’s needs within ${fmt(I.radius)} km.`] : []),
    ...(bad.marginKg > 0 ? [`Still profitable in a bad year: ${rs(bad.marginKg, 1)}/kg left after all costs.`] : []),
  ];
  // Progressive verdict: show score as soon as score inputs are in; money stays gated until final.
  const openSourceTasks = (progress?.tasks || []).filter(t => ['queued', 'loading'].includes(t.state));
  const sourcesLoading = openSourceTasks.length || (progress?.complete === false
    ? Math.max(0, (progress.total || 0) - (progress.settled || 0)) : 0);
  const sourcesIncomplete = sourcesLoading > 0 || progress?.complete === false;
  const settledN = progress?.settled ?? 0;
  const totalN = progress?.total ?? 0;
  const checkingLabel = totalN ? `Checking sources ${settledN}/${totalN}` : 'Checking sources…';
  const canScore = scoreReady == null ? !sourcesIncomplete : !!scoreReady;
  const moneyReady = moneyFinal == null ? !sourcesIncomplete : !!moneyFinal;
  const loadingList = Array.isArray(stillLoading) ? stillLoading : openSourceTasks.filter(t => t.id !== 'gw').map(t => t.label);
  const provisional = canScore && !moneyReady;
  const provisionalText = `Still checking: ${loadingList.join(', ') || 'other sources'}. The score may move slightly.`;
  const scoreSourceCaveat = live && canScore ? sourceFailureNote(live) : null;
  const outcome = D.feasibility?.outcome || D.investigate || null;
  // While sources are still arriving an open check is "still loading", not a finding.
  const pendingVerdict = !provisional && outcome && /^Not yet verified:/i.test(outcome) ? outcome : null;
  const fails = outcome === 'Not feasible' || outcome === 'NOT FEASIBLE';
  const failedGateText = (S.gates || []).find((g) => g.status === 'fail')?.text || null;
  const cannotDecide = canScore && moneyReady && (!D.feasibility || outcome === "CAN'T DECIDE YET");
  if (pendingVerdict) {
    band = { ...band, label: pendingVerdict, word: pendingVerdict, verdict: pendingVerdict };
  }
  const headline = mandalGate === 'unconfirmed' ? MANDAL_UNCONFIRMED_MSG
    : mandalGate === 'pending' && !canScore ? MANDAL_PENDING_MSG
    : !canScore ? checkingLabel
    : fails ? 'Not feasible'
    : pendingVerdict ? pendingVerdict
    : cannotDecide ? 'Not enough evidence to decide yet.'
    : earlyEstimate ? 'Early estimate'
    : provisional ? (band.verdict || band.label || 'Feasible with conditions')
    : (D.feasibility?.headline || band.verdict || band.label || 'Feasible with conditions');
  const gailKg = PRICE_SCHEMES.sync_gail.inrPerMmbtu * PRICE_SCHEMES.sync_gail.mmbtuPerKg;
  const scenarioNames = {
    base: `Base case (ACP ${rs(PRICE_SCHEMES.acp_gobardhan.refInrPerKg ?? 98, 0)}/kg)`,
    upside: `Everything goes right (${fmt(UPSIDE_SCENARIO.utilisationPct)}% output)`,
    subsidyDelay: `Grant paid ${fmt(SCENARIOS.subsidyDelay.aidDelayMonths)} months late`, fomZero: 'No fertiliser sales',
    downside: 'Bad year, every year',
    acpOff: `GAIL scheme price (${rs(gailKg, 0)}/kg · ₹${fmt(PRICE_SCHEMES.sync_gail.inrPerMmbtu)}/MMBtu)`,
    stress: 'Combined stress (informational): bad year + late grant + no fertiliser',
  };
  const mode = A?.basisRoute === 'portfolio' ? I.deliveryMode : (A?.basisRoute || I.deliveryMode);
  const sizes = workbenchRows ?? A?.workbenchRows;
  const sized = sizes?.filter(r => r.mode === mode).sort((a, b) => a.tpd - b.tpd).map(r => ({
    ...r, badYearMarginKg: r.badYearMarginKg ?? (r.inputs && economics(r.inputs, { computeBreakEven: false }).downside?.badYear?.marginKg),
  })) ?? null;
  const bestSize = bestSizeForSite(sized, {
    mode,
    state: place?.state || L.state || I.plantState,
    category: SI.gwCat || null,
    days: I.days,
    power: A?.estimate?.power || {},
  });
  const yearlyProfitCr = fin(margin) && fin(C.annualKg) ? margin * C.annualKg / 1e7 : K.yearlyProfitCr ?? null;
  const routeRows = Array.isArray(A?.routes) ? A.routes : [];
  const selectedRouteId = A?.selectedRouteId || I.route || 'best';
  // Labels always name the selected route (best → score-basis chosen). Numbers already follow Show / I.route.
  const chosenRoute = (selectedRouteId && selectedRouteId !== 'best'
    ? routeRows.find(r => r.id === selectedRouteId)
    : null)
    || routeRows.find(r => r.chosen)
    || routeRows.find(r => r.id === selectedRouteId)
    || null;
  // Headline site score (single rounded integer); route rows keep their own siteScore.
  // A failed check hides the score. An unfinished one is named beside it; it does not hide it.
  const scoreBlocked = (S.gates || []).some(g => HARD_GATE_KINDS.has(g.kind) && (g.status === 'fail' || g.ok === false));
  const displayScore = !canScore || scoreBlocked || fails ? null : score;
  const displayBand = !canScore || scoreBlocked ? { id: 'unknown', label: checkingLabel, score: null, verdict: checkingLabel } : band;
  const minBase = V.minDscrRequired ?? 1.3;
  const minBad = V.minDscrBadYear ?? 1.0;
  const baseCover = V.baseDebtCover ?? base.minDscr ?? null;
  const badCover = V.badYearDebtCover ?? V.scenarios?.downside?.minDscrPostRamp ?? null;
  const bankableOk = moneyReady && V.ok === true && V.bankable === true;
  const bankableNear = moneyReady && V.ok === true && !bankableOk && fin(baseCover) && baseCover >= minBase * 0.9;
  const bankableBand = scoreBand(!moneyReady || !V.ok ? null : bankableOk ? 100 : bankableNear ? 50 : 0);
  const bankableLabel = !moneyReady ? 'Waiting for money inputs' : !V.ok ? 'Not tested' : bankableOk ? 'Bankable' : 'Not bankable';
  const dataConfidence = S.dataConfidence || null;
  // Evidence gauge = proofs attached / 11 (not source-check settled). Pin A → 0/11.
  const proofMap = I.evidenceFactorProofs || A?.inputs?.evidenceFactorProofs || {};
  const evidenceAttached = Object.values(proofMap).filter(p => p && (p.proofId || p.status === 'Confirmed')).length;
  const evidenceTotal = 11;
  const evidenceSettled = progress?.settled ?? null; // retained for ledger / workings source footer
  const siteVerdictLabel = fails ? 'Not feasible'
    : pendingVerdict ? pendingVerdict
    : cannotDecide ? 'Not enough evidence'
    : (band.label || band.word || 'Screening');
  const siteVerdictBand = pendingVerdict
    ? scoreBand(score, { blockStrong: true, bandCap: 79 })
    : band;
  const fund = buildAndFund(A);
  return {
    shell: {
      placeName: place?.village || place?.name || place?.mandal || place?.display_name || place?.display || null,
      coords: A?.scoreInputs?.analysis?.pt || A?.inputs?.pt || null,
      district: place?.district || null,
      state: place?.state || L.state || null,
      gasArea: L.ga?.code || SI.ga?.code || null,
      gasAreaName: L.ga?.name || SI.ga?.name || null,
      tpd: A?.inputs?.tpd ?? null,
      plantSizeLabel: 'tonnes gas / day',
      openTodoCount: openTodos,
      sourceProgress: progress || null,
      sourcesLoading,
      route: I.route || 'best',
      selectedRouteId,
      routes: routeRows.map(r => ({
        id: r.id,
        label: displayRouteLabel(r) || r.label,
        mode: r.mode,
        siteScore: r.siteScore,
        margin: r.margin,
        chosen: !!r.chosen,
        cascadeStations: r.cascadeStations ?? null,
      })),
    },
    decision: {
      score: displayScore,
      scoreRounded: displayScore,
      band: displayBand,
      sourcesIncomplete: !canScore,
      provisional,
      scoreSourceNote: scoreSourceCaveat,
      moneyFinal: moneyReady,
      stillLoading: loadingList,
      checkingLabel: provisional ? provisionalText : checkingLabel,
      gateFail: fails,
      headline,
      outcome: !canScore ? null : provisional && !fails ? (band.verdict || band.label || null) : (D.feasibility?.outcome || D.investigate || null),
      reason: mandalGate === 'unconfirmed' ? `${MANDAL_UNCONFIRMED_MSG} Reopen this site to retry.`
        : mandalGate === 'pending' && !canScore ? MANDAL_PENDING_MSG
        : !canScore ? checkingLabel
        : fails ? (failedGateText || (risks.find(r => r.stops && r.tag !== 'BANK') || risks.find(r => r.stops))?.text || 'At least one check rules out building here.')
        : provisional ? provisionalText
        : cannotDecide ? 'Check the missing site information before making a decision.'
        : [A?.basisRoute === 'trunk' && band.id === 'strong' ? 'Pipeline access and running costs make this a promising spot.' : 'Use the costs and local checks together to compare this spot.', !D.feasibility?.gateFail && 'No plot check has ruled it out so far.'].filter(Boolean).join(' '),
      planningRange: !canScore ? null : (S.range || null),
      openCount: openTodos,
      siteVerdict: { label: siteVerdictLabel, band: siteVerdictBand },
      pendingHard: pendingHard.map(g => g.kind),
      bankable: {
        ok: bankableOk,
        label: bankableLabel,
        band: bankableBand,
        baseCover,
        badCover,
        minBase,
        minBad,
        reason: V.ok ? (V.reasons?.[0] || (bankableOk
          ? `Base cover ${fmt(baseCover, 2)}× ≥ ${fmt(minBase, 2)}× and bad-year ${fmt(badCover, 2)}× ≥ ${fmt(minBad, 2)}×`
          : `Needs base cover ≥ ${fmt(minBase, 2)}× and bad-year ≥ ${fmt(minBad, 2)}×`)) : 'Loan cover not available yet',
      },
      dataConfidence,
      evidence: {
        attached: evidenceAttached,
        settled: evidenceSettled,
        total: evidenceTotal,
        index: D.evidence || null,
      },
      topLost: S.ledger?.topLost || [],
      keyNumbers: {
        investmentCr: K.investmentCr ?? C.upfrontCr ?? null,
        profitBase: K.profitBase ?? C.marginKg ?? null,
        profitDown: K.profitDown ?? C.downsideMargin ?? bad.marginKg ?? null,
        yearlyCashCr: K.yearlyCashCr ?? yearlyProfitCr ?? null,
        paybackYears,
        injectionKm: K.injectionKm ?? L.tapoff?.d ?? null,
        napierCoverage: K.napierCoverage ?? P.coverage ?? null,
        waterDepthM: K.waterDepthM ?? null,
        substationKm: K.substationKm ?? A?.estimate?.power?.lead?.d ?? null,
        equityIrr: base.equityIrrPostTax ?? null,
        loanCover: baseCover,
      },
      parts,
      positives, risks, siteOpenCount: site.open,
      why: D.feasibility?.why || [],
      watchOuts: D.feasibility?.watchOuts || [],
      conditions: D.feasibility?.conditions || [],
      strengths: D.strengths || [],
      strengthNotes: D.strengthNotes || [],
      blockers: (S.caps || []).filter(c => fin(c.cap) && fin(S.raw) && c.cap < S.raw).map(c => c.text),
      gates: (S.gates || []).map(g => ({
        kind: g.kind,
        status: g.status,
        ok: g.ok,
        text: g.text,
      })),
      routeStrip: {
        best: chosenRoute ? { id: chosenRoute.id, label: displayRouteLabel(chosenRoute) || chosenRoute.label, score: chosenRoute.siteScore, margin: chosenRoute.margin } : null,
        trunk: routeRows.find(r => r.id === 'trunk') || null,
        cascade: routeRows.find(r => r.id === 'cascade') || null,
      },
    },
    ledger: {
      factors: S.ledger?.factors || [],
      parts: S.ledger?.parts || [],
      dataConfidence,
      topLost: S.ledger?.topLost || [],
      gates: (S.gates || []).map(g => ({
        kind: g.kind,
        status: g.status,
        ok: g.ok,
        text: g.text,
      })),
      sort: 'lost',
    },
    money: {
      marginKg: margin,
      downsideMarginKg: C.downsideMargin ?? null,
      yearlyProfitCr, badYear: bad, annualKg: C.annualKg, output: I.utilisationPct,
      isAP: I.plantState === 'AP', incentiveOn: C.capitalAid?.stateIncentiveOn === true,
      equityCr: fund.peakEquityCr ?? base.peakEquityCr,
      equityAtCloseCr: fund.fundingEquityCr,
      fundingEquityCr: fund.fundingEquityCr,
      grantCr: C.aidCr, epcCr: I.plantCapexCr, cashInCr: A?.basisNeeds?.revenueCr ?? A?.needs?.revenueCr,
      worksCr: fin(C.upfrontCr) && fin(I.plantCapexCr) ? C.upfrontCr - I.plantCapexCr : null,
      grantDelay: C.aidSchedule?.at(-1)?.monthFromCod, base, loanCover, grassPrice: P.deliveredPerT,
      escalation: CASHFLOW.escalation, fixedUntil: CASHFLOW.acpFixedUntil, afterFixedPct: CASHFLOW.priceEscalationAfterAcpPct,
      scenarios: Object.entries(scenarioNames).filter(([id]) => V.scenarios?.[id]).map(([id, label]) => ({ id, label, run: V.scenarios[id] })),
      moneyScenarios: moneyScenarios(A),
      tornado: marginTornado(A),
      loanDefaults: defaultLoanStructure(I),
      buildFund: fund,
      baseLoanCover: baseCover,
      badYearLoanCover: badCover,
      minDscrRequired: minBase,
      minDscrBadYear: minBad,
      bankabilityFixes: V.bankability?.fixes || V.fixes || [],
      equityIrr: base.equityIrrPostTax ?? null,
      equityNpvCr: base.equityNpvCr ?? null,
      sizes: sized,
      bestSize,
      coverDefinition: SUPPLY_COVER_DEFINITION,
      movers: (A?.sensitivity?.rows || []).map(r => MOVERS[r.path] || r.label),
      band: mBand,
      priceToProfit: p2p,
      investment: A?.investment || null,
      paybackYears,
      sensitivity: A?.sensitivity || null,
      costKg: C.costKg ?? null,
      priceKg: C.priceKg ?? null,
      cashOperatingKg: C.cashOperatingKg ?? null,
      capitalKg: C.capitalKg ?? null,
      financingKg: C.financingKg ?? null,
      deliveryCreditKg: C.deliveryCreditKg ?? null,
      deliveryNetKg: C.costs?.delivery ?? null,
    },
    site: {
      ...site, parts,
      gates,
      radiusKm: A?.inputs?.radius ?? null,
      routes: routeRows,
      selectedRouteId,
      chosenRoute,
      flipsIf: chosenRoute?.flipsIf || A?.routePlan?.flipsIf || [],
      cascade: {
        stations: chosenRoute?.cascadeStations ?? A?.routePlan?.cascadeDetail?.stations?.length ?? null,
        // Numbered list matching map ov-site-stations (routes[] station count + coords).
        stationList: (() => {
          const kRaw = chosenRoute?.cascadeStations;
          const k = Number.isFinite(+kRaw) && +kRaw > 0 ? Math.round(+kRaw) : null;
          if (chosenRoute?.mode === 'trunk' && !(chosenRoute.kgDayCascade > 0)) return [];
          const rows = A?.routePlan?.cascadeDetail?.alloc?.rows;
          const listed = A?.inputs?.cascadeStations
            || A?.estimate?.inputs?.cascadeStations
            || [];
          const src = Array.isArray(rows) && rows.length ? rows : listed;
          const limited = k != null ? src.slice(0, k) : src.slice(0, 24);
          return limited.map((s, i) => ({
            n: i + 1,
            name: s.name || s.label || `Station ${i + 1}`,
            km: s.roadKm ?? s.straightKm ?? s.d ?? null,
            kgDay: s.kgDay ?? null,
            type: s.type || null,
            lon: s.lon ?? s.coordinates?.[0] ?? null,
            lat: s.lat ?? s.coordinates?.[1] ?? null,
          })).filter(s => s.lon != null && s.lat != null);
        })(),
        trips: A?.estimate?.inputs?.cascadePlan?.tripsPerDay
          ?? A?.basisInputs?.cascadeLogistics?.tripsPerDay ?? null,
        trucks: A?.basisInputs?.cascadeLogistics?.trucks
          ?? A?.estimate?.inputs?.cascadePlan?.vehicles?.trucks ?? null,
        cascades: A?.basisInputs?.cascadeLogistics?.cascades
          ?? A?.estimate?.inputs?.cascadePlan?.vehicles?.cascades ?? null,
        gailPayKg: A?.basisInputs?.routeCost?.gailPayKg ?? C.deliveryCreditKg ?? null,
        gailPayStatus: gailPayStatus().status,
        gailPayRenews: gailPayStatus().renews,
        gailPayNote: gailPayStatus().note,
      },
      powerWater: {
        supplyKv: A?.basisNeeds?.supplyKv ?? A?.needs?.supplyKv ?? null,
        kva: A?.basisNeeds?.kva ?? A?.needs?.kva ?? null,
        substation: A?.estimate?.power?.lead?.name || null,
        substationKm: A?.estimate?.power?.lead?.d ?? null,
        substationStatus: A?.estimate?.power?.status === 'mapped' ? 'Mapped' : 'Estimate',
        tariff: I.tariff ?? null,
        lineCostStatus: 'Estimate',
        gwCategory: SI.gwCat?.displayCategory || SI.gwCat?.category || A?.estimate?.groundwater?.category || null,
        gwStatus: SI.gwCat?.listed ? 'Mapped' : 'Estimate',
        gwTrend: A?.estimate?.groundwater?.trendLabel || null,
        waterMakeupM3Day: A?.basisNeeds?.waterM3Day ?? A?.needs?.waterM3Day ?? null,
      },
      headlines: {
        routeLabel: selectedRouteLabel(A) || displayRouteLabel(chosenRoute) || chosenRoute?.label || null,
        deliveryNetKg: C.costs?.delivery ?? null,
        deliveryCreditKg: C.deliveryCreditKg ?? A?.basisInputs?.routeCost?.gailPayKg ?? null,
        certainty: chosenRoute?.certainty ?? A?.routePlan?.offtake?.certainty ?? null,
        tapoffKm: L.tapoff?.d ?? K.injectionKm ?? null,
        kv33Km: A?.estimate?.power?.lead?.d ?? K.substationKm ?? null,
        waterMakeupM3Day: A?.basisNeeds?.waterM3Day ?? A?.needs?.waterM3Day ?? null,
      },
    },
    todo: {
      items: todos,
      openCount: openTodos,
      bankable: A?.investment?.bankable ?? null,
      bankDecision: A?.investment?.decision ?? null,
      counts: Object.fromEntries(['MONEY', 'SITE', 'PAPER'].map(type => [type, todos.filter(t => t.type === type && !t.done).length])),
    },
    workings: {
      modelVersion: S.modelVersion || null,
      scoreBuild: parts.map(p => ({
        id: p.id,
        label: p.label,
        weightPct: p.weightPct,
        score100: p.score100,
        adds: fin(S.parts?.[p.id]?.v) && fin(p.weightPct) ? S.parts[p.id].v * p.weightPct : null,
        factors: p.factors,
      })),
      scoreTotal: score,
      inputs: A?.inputs || null,
      confirmations: A?.inputs?.evidence || null,
      records: Object.values(A?.estimate?.records || {}),
      wells: A?.estimate?.groundwater?.wells || [],
      history,
    },
  };
}

/** Assert price-to-profit rows reconcile to margin (for tests). */
export function priceToProfitReconciles(C, eps = 0.01) {
  const { rows, marginKg, sumKg } = priceToProfitRows(C);
  if (!fin(marginKg) || !rows.length) return { ok: false, marginKg, sumKg, delta: null };
  const delta = Math.abs(sumKg - marginKg);
  return { ok: delta <= eps, marginKg, sumKg, delta };
}
