import {economics} from '../engine.js';
import {routeEconomics} from '../assessment.js';
import {routePortfolio} from '../sitescore.js';

// Transient controls only. Never write these inputs to a draft, saved site or assessment.
export function moneyWhatIf(A, shocks = {}) {
  const portfolio = A.basisRoute === 'portfolio';
  const base = A.basisEconomics, I = portfolio ? A.inputs : A.basisInputs;
  const bad = base.downside?.badYear;
  const values = {
    price: 0, grass: 0, power: 0, out: I.utilisationPct, inc: base.capitalAid.stateIncentiveOn,
    ...shocks,
    ...(shocks.badYear && bad ? {price: bad.price * 100, grass: bad.feed * 100, out: bad.outputAbsUtil * 100} : {}),
  };
  const {price, grass, power, out, inc} = values;
  const g = 1 + grass / 100, p = 1 + power / 100;
  const q = I.feedstockRates.napier, book = I.procurementSummary;
  const input = {
    ...I, priceMmbtu: I.priceMmbtu * (1 + price / 100), manualOverrides: {...I.manualOverrides, priceMmbtu: true},
    tariff: I.tariff * p, demandChargeKvaMonth: I.demandChargeKvaMonth * p,
    utilisationPct: out, stateIncentiveOn: inc,
    // Engine uses the procurement book for purchased grass, or quotes and farm budgets for a mix with own-grown.
    procurementSummary: book && {...book, annualNapierCost: book.annualNapierCost * g, deliveredPerT: book.deliveredPerT * g},
    feedstockRates: {...I.feedstockRates, ...(q && {napier: {...q, price: q.price * g, haul: q.haul * g}})},
    farmCostAcreYr: I.farmCostAcreYr * g,
  };
  const C = economics(input, {computeBreakEven: false});
  let marginKg = C.marginKg;
  if (values.badYear && bad) marginKg = base.marginKg == null ? null : bad.marginKg;
  else if (portfolio) {
    const routes = routeEconomics(input, C);
    marginKg = routePortfolio({...A.scoreInputs, routes}, {routes})?.route.marginKg ?? null;
  }
  return {...values, result: {
    marginKg, yearlyProfitCr: Number.isFinite(marginKg) ? marginKg * C.annualKg / 1e7 : null,
    priceKg: C.priceKg, grassPrice: input.procurementSummary?.deliveredPerT,
  }};
}
