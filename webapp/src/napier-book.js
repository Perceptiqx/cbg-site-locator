// Napier operating book: delivered price by distance band, buy versus own-lease, volumes and walk-away distance.
// Planning model only. Rates are priors from the library and farm defaults unless the user enters a quote.
import {normaliseInputs,needs} from './engine.js';
import {NAPIER_MILL_PRICE,NAPIER_BOOK} from './config/model-config.js';
export const NAPIER_BOOK_VERSION='napier-book-1.0';
const num=(v,d=0)=>Number.isFinite(+v)?+v:d;

// Default irrigation cost when no zone evidence exists: 1,200 mm applied, 50 m head, same pumping formula as procurement.js.
export function defaultIrrigationAcreYr(I){
 const pumping=Math.max(.5,.002725*50/.55*I.tariff)+.35;
 return 1200*4.046856*pumping;
}
// Tonne-weighted irrigation cost of the zones the plan actually buys from.
export function irrigationFromProcurement(P,I){
 const sel=P?.selected,al=sel?.allocated||[];
 const w=al.reduce((s,z)=>s+z.takeT,0);
 if(w>0)return al.reduce((s,z)=>s+z.takeT*z.irrigationCostAcreYr,0)/w;
 return defaultIrrigationAcreYr(I);
}
// What one acre of Napier costs the plant when it holds the lease: lease plus every growing input, no farmer margin.
export function growingCostAcreYr(I,irrigationAcreYr){
 return I.leaseRateAcreYr+I.farmEstablishmentAcreYr+I.farmFertilizerAcreYr+I.farmLabourAcreYr+I.farmMiscAcreYr+irrigationAcreYr;
}
export function haulPerTPerKm(I){
 return 2*NAPIER_MILL_PRICE.roadFactor*I.farmTruckKmRate/Math.max(1,I.farmPayloadT);
}
// All-in cost of an own-leased acre at the plant gate: growing, harvest, loading, storage and haul (no margin).
export function ownFarmAcreCost(I,{irrigationAcreYr,roadKm}){
 const y=Math.max(1,I.napierYield),handling=I.farmHarvestT+I.farmLoadingT+I.farmStorageTMonth*I.farmStorageMonths;
 const haul=2*roadKm*I.farmTruckKmRate/Math.max(1,I.farmPayloadT);
 return growingCostAcreYr(I,irrigationAcreYr)+(handling+haul)*y;
}

function core(I,irr,kmStraight){
 const M=NAPIER_MILL_PRICE,y=Math.max(1,I.napierYield),perKm=haulPerTPerKm(I);
 const handling=I.farmHarvestT+I.farmLoadingT+I.farmStorageTMonth*I.farmStorageMonths;
 const grow=growingCostAcreYr(I,irr),farmSide=grow/y+handling;
 const refHaul=perKm*M.referenceRadiusKm,anchor=Math.max(0,M.deliveredInrPerT-refHaul);
 const ask=(((grow/y)+I.farmHarvestT)*(1+I.farmerMarginPct/100))+I.farmLoadingT+I.farmStorageTMonth*I.farmStorageMonths;
 const quoted=I.manualOverrides?.['feedstockRates.napier.price']||I.feedstockRates.napier?.confirmed;
 const farmInputsEntered=['leaseRateAcreYr','farmEstablishmentAcreYr','farmFertilizerAcreYr','farmLabourAcreYr','farmMiscAcreYr','farmHarvestT','farmerMarginPct','farmLoadingT','farmStorageTMonth'].some(k=>I.manualOverrides?.[k]);
 const mode=quoted?'quoted':farmInputsEntered?'bottom-up':'market anchor';
 const farmGate=quoted?num(I.feedstockRates.napier?.price):farmInputsEntered?ask:anchor;
 const market=km=>farmGate+perKm*km;
 const flat=km=>km<=NAPIER_BOOK.flatContractMaxKm&&mode==='market anchor'?M.deliveredInrPerT:market(km);
 const own=km=>farmSide+perKm*km;
 return {y,perKm,handling,grow,farmSide,anchor,ask,mode,farmGate,market,flat,own,refDelivered:{market:market(kmStraight),own:own(kmStraight)}};
}

export function napierBook(raw,opts={}){
 const I=normaliseInputs(raw),N=needs(I),B=NAPIER_BOOK,M=NAPIER_MILL_PRICE;
 const irr=opts.irrigationAcreYr??defaultIrrigationAcreYr(I);
 const refKm=opts.straightKm??M.referenceRadiusKm;
 const C=core(I,irr,refKm),lossF=Math.max(.01,1-I.loss/100);
 const perKgFactor=I.napierRatio/1000/lossF; // ₹/t -> ₹ per kg of Napier-derived CBG
 const kg=p=>p*perKgFactor;
 const bands=B.bandsKm.map(km=>{
  const road=km*M.roadFactor,haul=C.perKm*km,mk=C.market(km),fl=C.flat(km),ow=C.own(km);
  return {km,roadKm:road,haulPerT:haul,farmGatePerT:C.farmGate,marketPerT:mk,marketPerKg:kg(mk),flatPerT:fl,flatPerKg:kg(fl),farmerNetbackFlatPerT:fl-haul,ownPerT:ow,ownPerKg:kg(ow),ownMinusMarketPerT:ow-mk,beyondReference:km>B.flatContractMaxKm};
 });
 const requiredT=N.tYr/lossF,tDayBuy=requiredT/Math.max(1,I.days);
 const mixes=B.ownSharesPct.map(pct=>{
  const d=(1-pct/100)*C.market(refKm)+pct/100*C.own(refKm),acres=N.acres;
  return {ownPct:pct,deliveredPerT:d,perKg:kg(d),annualCr:requiredT*d/1e7,leasedAcres:acres*pct/100,contractedAcres:acres*(1-pct/100)*(num(I.safetyFactor,1)||1)};
 });
 const sel=mixes.find(m=>m.ownPct===Math.round(num(I.ownFarmSharePct)))||null;
 const budgetPerT=kg(1)>0?N.priceKg*B.feedstockBudgetShareOfGas/perKgFactor:0;
 const walk=(base)=>C.perKm>0?(budgetPerT-base)/C.perKm:null;
 const volumes={requiredT,tDay:tDayBuy,trucksPerDay:Math.ceil(tDayBuy/Math.max(1,I.farmPayloadT)),acresTotal:N.acres,cutsPerYear:B.cutsPerYear,
  acresHarvestedPerDay:N.acres*B.cutsPerYear/Math.max(1,I.days),stockDays:num(I.seasonalBufferDays),stockT:tDayBuy*num(I.seasonalBufferDays),
  stockCr:tDayBuy*num(I.seasonalBufferDays)*C.market(refKm)/1e7,farmerFloatCr:tDayBuy*num(I.farmerPaymentDays)*C.market(refKm)/1e7};
 const sens=[];
 const move=(label,patch,ov)=>{const J=normaliseInputs({...I,...patch,manualOverrides:{...I.manualOverrides,...(ov||{})}});const D=core(J,irr,refKm);sens.push({label,marketPerT:D.refDelivered.market-C.refDelivered.market,ownPerT:D.refDelivered.own-C.refDelivered.own});};
 const S=B.sensitivity;
 move(`Truck rate +${S.truckRatePct}%`,{farmTruckKmRate:I.farmTruckKmRate*(1+S.truckRatePct/100)},{farmTruckKmRate:true});
 move(`Yield -${S.yieldPct}%`,{napierYield:I.napierYield*(1-S.yieldPct/100)},{});
 move(`Yield +${S.yieldPct}%`,{napierYield:I.napierYield*(1+S.yieldPct/100)},{});
 move(`Lease +₹${S.leaseInrPerAcre.toLocaleString('en-IN')}/acre`,{leaseRateAcreYr:I.leaseRateAcreYr+S.leaseInrPerAcre},{});
 sens.push({label:`Farm-gate price +₹${S.farmGateInrPerT}/t`,marketPerT:S.farmGateInrPerT,ownPerT:0});
 const farmer={growAcre:C.grow,irrigationAcreYr:irr,yieldT:C.y,farmSidePerT:C.farmSide,farmGatePerT:C.farmGate,marginPerT:C.farmGate-C.farmSide,marginPerAcre:(C.farmGate-C.farmSide)*C.y,
  marginExLeasePerT:C.farmGate-C.farmSide+I.leaseRateAcreYr/C.y,fundedGrowingAcreYr:(C.farmGate-C.handling)*C.y,askPerT:C.ask,mode:C.mode};
 const leaseBreakEven=(C.farmGate-C.handling)*C.y-(C.grow-I.leaseRateAcreYr); // lease at which own cost equals the farm-gate price
 const book={version:NAPIER_BOOK_VERSION,basis:{mode:C.mode,farmGatePerT:C.farmGate,haulPerTPerKm:C.perKm,referenceDelivered:M.deliveredInrPerT,referenceKm:M.referenceRadiusKm,roadFactor:M.roadFactor,handlingPerT:C.handling,truckRate:I.farmTruckKmRate,payloadT:I.farmPayloadT,refKm},
  bands,farmer,leaseBreakEvenPerAcre:leaseBreakEven,mixes,selectedMix:sel,volumes,budgetPerT,walkAwayKm:{market:walk(C.farmGate),own:walk(C.farmSide)},sensitivities:sens,perKgFactor};
 book.playbook=playbook(book,I);
 return book;
}
export function napierBookFor(I,procurement){
 const P=procurement,irr=irrigationFromProcurement(P,I),sel=P?.selected;
 const straightKm=sel?.averageRoadKm?sel.averageRoadKm/NAPIER_MILL_PRICE.roadFactor:NAPIER_MILL_PRICE.referenceRadiusKm;
 return napierBook(I,{irrigationAcreYr:irr,straightKm});
}
const r0=v=>Math.round(v).toLocaleString('en-IN'),rs=v=>(v<0?'-₹':'₹')+r0(Math.abs(v));
function playbook(b,I){
 const out=[],f=b.farmer,x=b.basis,band=km=>b.bands.find(r=>r.km===km),nearB=band(10),farB=band(20);
 out.push(`Pricing rule: farm-gate ₹${r0(x.farmGatePerT)}/t plus haul ₹${(x.haulPerTPerKm).toFixed(1)}/t for every straight-line km (road factor ${x.roadFactor}). Delivered ₹${r0(nearB.marketPerT)}/t at 10 km and ₹${r0(farB.marketPerT)}/t at 20 km.`);
 if(x.mode==='market anchor')out.push(`Alternative: a flat ₹${r0(x.referenceDelivered)}/t delivered inside ${NAPIER_BOOK.flatContractMaxKm} km. It overpays the plant by ₹${r0(x.referenceDelivered-nearB.marketPerT)}/t at 10 km compared with cost-plus haul, and the farmer nets ₹${r0(nearB.farmerNetbackFlatPerT)}/t at 10 km but ₹${r0(farB.farmerNetbackFlatPerT)}/t at 20 km. Use cost-plus for near farms and the flat price only to simplify contracting.`);
 const diff=band(15).ownMinusMarketPerT;
 out.push(diff>0?`Own lease costs ₹${r0(diff)}/t more than buying at 15 km (₹${r0(band(15).ownPerT)} against ₹${r0(band(15).marketPerT)}). Lease only to close a supply gap or secure the nearest acres.`:`Own lease costs ₹${r0(-diff)}/t less than buying at 15 km; leasing is the cheaper route on these inputs.`);
 out.push(b.leaseBreakEvenPerAcre>0?`Own lease equals the buying price at a lease rate of about ₹${r0(b.leaseBreakEvenPerAcre)}/acre/year (you assume ₹${r0(I.leaseRateAcreYr)}).`:`Even a zero lease cannot make own farming cheaper than buying with these growing-cost priors: check the growing inputs or the market price.`);
 out.push(`Reconciliation: the farm-gate price funds ₹${r0(f.fundedGrowingAcreYr)}/acre/year for lease plus growing inputs and irrigation at ${r0(f.yieldT)} t/acre; the cost priors total ₹${r0(f.growAcre)}/acre. ${f.growAcre>f.fundedGrowingAcreYr*1.15?'The priors are higher than the price supports: enter your real growing costs or a local quote.':'The two are consistent.'}`);
 out.push(f.marginPerT<0?`At the ₹${r0(f.farmGatePerT)}/t farm-gate price a farmer who pays lease and all inputs loses ₹${r0(-f.marginPerT)}/t (₹${r0(-f.marginPerAcre)}/acre). Supply will come mainly from owner-farmers (margin before lease ${rs(f.marginExLeasePerT)}/t); a cost-plus ask would be ₹${r0(f.askPerT)}/t.`:`The farm-gate price leaves a farmer ₹${r0(f.marginPerT)}/t (₹${r0(f.marginPerAcre)}/acre) after lease and all inputs.`);
 out.push(b.walkAwayKm.market>0?`Walk-away distance: delivered Napier exceeds ${NAPIER_BOOK.feedstockBudgetShareOfGas*100}% of the gas price (₹${r0(b.budgetPerT)}/t) beyond about ${b.walkAwayKm.market.toFixed(0)} km when buying${b.walkAwayKm.own>0?` and ${b.walkAwayKm.own.toFixed(0)} km when leasing`:'; leased acres are over budget at any distance'}.`:`Delivered Napier is already above the ${NAPIER_BOOK.feedstockBudgetShareOfGas*100}% feedstock budget (₹${r0(b.budgetPerT)}/t) at the plant gate.`);
 return out;
}
