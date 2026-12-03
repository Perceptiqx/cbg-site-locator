// Procurement catchment model: representative zones are NOT cadastral parcels or farmer listings.
import {needs,normaliseInputs,competingPct} from './engine.js';
import {DAIRY_FODDER,NAPIER_MILL_PRICE,PROCUREMENT_SCALE,SEASONALITY_81} from './config/model-config.js';
import {km,destination} from './lib/geo.js';
import {landAccount,landAreaAt} from './land-accounts.js';
import {MODEL_81_VERSION,activeModelVersion} from './config/scoring-mode.js';
const clip=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export const PROCUREMENT_WEIGHTS={land:25,irrigation:25,affordability:20,logistics:15,seasonality:10,evidence:5};
export function procurementPlan(raw,live={},base={}) {
 const I=normaliseInputs(raw),N=needs(I),pt=base.pt||[80.4,17],predict=base.predictGroundwater;
 const rain=base.weather||{},annualIrrMm=base.irrigationMm||1200;
 const monthlyMm=Array.from({length:12},(_,m)=>Math.max(0,(rain.monthlyEt0?.[m]??(rain.et0||1600)/12)-.7*(rain.monthly?.[m]??(rain.mean||900)/12))/I.irrigationEfficiency);
 const peakMm=Math.max(...monthlyMm),meanMm=monthlyMm.reduce((a,b)=>a+b,0)/12,irrSwing=meanMm>0?Math.max(1,peakMm/meanMm):1,radii=[10,15,20,25,50],allRadii=[...new Set([...radii,I.radius])].sort((a,b)=>a-b),zones=[];
 const competition=base.competition||'unknown',cropSwitch={low:1,medium:.75,high:.5,unknown:.65}[competition]??.65;
 const dairyFactor=I.dairyDensityPerKm2>0?clip(1-I.dairyDensityPerKm2/DAIRY_FODDER.densityZeroPerKm2,DAIRY_FODDER.minFactor,1):1,switchFactor=cropSwitch*dairyFactor,napierCompetition=competingPct(I,'napier');
 const m81=activeModelVersion(I.scoringModel)===MODEL_81_VERSION,interested=(+I.conv?.[40]||0)/100;
 // Model 8.1: candidate land is cultivated agricultural land only (see land-accounts.js); the band comes from that accounting, not fixed offsets.
 const gotSel=m81?landAreaAt(live.land?.byRadius,I.radius):null,acctSel=m81?landAccount(gotSel?.area,I.radius,interested,gotSel):null;
 let prev=0,priorPotential=0;
 for(const radius of allRadii){
  const got=m81?landAreaAt(live.land?.byRadius,radius):null,area=m81?got?.area:live.land?.byRadius?.[radius];
  const potential=m81?landAccount(area,radius,interested,got).interestedAcres.base:area?Object.entries(I.conv).reduce((s,[cls,pct])=>s+(area[cls]||0)*247.10538*pct/100,0):Math.PI*radius**2*247.10538*.005;
  const annular=Math.max(0,potential-priorPotential);priorPotential=Math.max(priorPotential,potential);
  for(let sector=0;sector<4;sector++){
   const distance=Math.sqrt((prev**2+radius**2)/2),at=destination(pt,distance,45+sector*90),id=`${radius}:${sector}`;
   const nearby=(live.gw?.stations||[]).filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)).map(s=>({...s,d:km(at,[s.lon,s.lat])}));
   // A mandal category at the plant must not be assigned to all agricultural land in the radius.
   const G=predict?predict({stations:nearby}):{n:0,summer:30,nearestKm:50,depth:20,low:0,high:65};
   const proximity=G.n?clip(1-G.nearestKm/40):.2;
   const groundwater=G.n?clip(1-Math.max(0,G.summer-5)/55):.35;
   const canal=(live.osm?.water||[]).filter(w=>w.kind==='canal'&&Array.isArray(w.c||w.at)).map(w=>km(at,w.c||w.at)).sort((a,b)=>a-b)[0];
   const canalLead=canal!=null&&canal<3?.05:0; // Not command area, capacity or entitlement.
   const climate=clip(1-peakMm/400,.25,.9),soil=live.soil?.phh2o!=null?(live.soil.phh2o>=5.5&&live.soil.phh2o<=8?.85:.5):.55;
   const water=clip(.55*groundwater+.2*proximity+.15*climate+.1*soil+canalLead,.1,.9);
   const usable=annular/4*switchFactor*(.25+.65*water);
   const yieldT=I.napierYield*(I.manualOverrides?.napierYield?1:(.65+.35*water));
   const head=G.summer+20,pumpingPrice= Math.max(.5,.002725*head/.55*I.tariff)+.35; // ₹/m³ incl. pump maintenance allowance.
   const irrCost=annualIrrMm*4.046856*pumpingPrice;
   const fixed=I.leaseRateAcreYr+I.farmEstablishmentAcreYr+I.farmFertilizerAcreYr+I.farmLabourAcreYr+I.farmMiscAcreYr+irrCost;
   const derivedPrice=(fixed/Math.max(1,yieldT)+I.farmHarvestT)*(1+I.farmerMarginPct/100)+I.farmLoadingT+I.farmStorageTMonth*I.farmStorageMonths;
   const quoted=I.manualOverrides?.['feedstockRates.napier.price']||I.feedstockRates.napier?.confirmed;
   const refHaul=2*NAPIER_MILL_PRICE.referenceRadiusKm*NAPIER_MILL_PRICE.roadFactor*I.farmTruckKmRate/Math.max(1,I.farmPayloadT),anchorPrice=Math.max(0,NAPIER_MILL_PRICE.deliveredInrPerT-refHaul);
   const farmInputsEntered=['leaseRateAcreYr','farmEstablishmentAcreYr','farmFertilizerAcreYr','farmLabourAcreYr','farmMiscAcreYr','farmHarvestT','farmerMarginPct','farmLoadingT','farmStorageTMonth'].some(k=>I.manualOverrides?.[k]);
   const price=quoted?(+I.feedstockRates.napier?.price||0):farmInputsEntered?derivedPrice:anchorPrice;
   const route=live.routes?.routes?.find(r=>r.id===id),routed=route?.roadKm!=null;
   const roadKm=I.manualOverrides?.['feedstockRates.napier.km']?(+I.feedstockRates.napier?.km||0):routed?route.roadKm:distance*1.35;
   const haul=I.manualOverrides?.['feedstockRates.napier.haul']?roadKm*(+I.feedstockRates.napier?.haul||0):2*roadKm*I.farmTruckKmRate/Math.max(1,I.farmPayloadT),cost=price+haul;
   const available=usable*yieldT/I.safetyFactor*(1-napierCompetition/100);
   zones.push({bottomUpPerT:derivedPrice,id,radius,innerRadius:prev,sector,at,distance,roadKm,routed,usableAcres:usable,potentialAcres:annular/4,yieldT,water,groundwater:G,canalLead:!!canalLead,annualIrrM3:annualIrrMm*4.046856*usable,peakIrrM3Day:peakMm*4.046856*usable/30.4,pumpingPrice,irrigationCostAcreYr:irrCost,growingCostAcreYr:fixed,exFarmPerT:price,haulPerT:haul,deliveredPerT:cost,availableT:available,observedLand:!!area,geometryKind:'representative catchment zone; not a surveyed parcel'});
  }
  prev=radius;
 }
 const manualSupply=I.manualOverrides?.['supply.napier.annualT']===true;
 const explicitLimit=manualSupply?Math.max(0,+I.supply.napier?.annualT||0)*(1-napierCompetition/100)/I.safetyFactor:null;
 // A local supply statement is a ceiling, never an extra supply added to satellite potential.
 // Apply the ceiling to each radius during allocation, keeping representative spatial water evidence.
 const requiredT=N.tYr/(1-I.loss/100);
 function allocation(radius,land='base'){
  const lf=!acctSel?1:land==='low'?acctSel.ratioLow:land==='high'?acctSel.ratioHigh:1;
  const inRadius=zones.filter(z=>z.radius<=radius),potentialT=inRadius.reduce((s,z)=>s+z.availableT,0)*lf,scale=explicitLimit==null?1:Math.min(1,explicitLimit/Math.max(1,potentialT));
  const choices=inRadius.map(z=>({...z,availableT:z.availableT*lf*scale})).sort((a,b)=>a.deliveredPerT-b.deliveredPerT);let remaining=requiredT,cost=0,price=0,haul=0,dist=0,yieldSum=0,waterSum=0,acres=0;const allocated=[];
  for(const z of choices){const take=Math.min(remaining,z.availableT);if(take<=0)continue;allocated.push({...z,takeT:take,annualCost:take*z.deliveredPerT});remaining-=take;cost+=take*z.deliveredPerT;price+=take*z.exFarmPerT;haul+=take*z.haulPerT;dist+=take*z.roadKm;yieldSum+=take*z.yieldT;waterSum+=take*z.water;acres+=take/z.yieldT;}
  const sourced=requiredT-remaining,total=choices.reduce((s,z)=>s+z.availableT,0),coverage=requiredT?total/requiredT:1;
  // Unfilled tonnes have a visible expensive outside-radius planning allowance, not fictitious contracted supply.
  const deficitPrice=Math.max(1800,...choices.map(z=>z.deliveredPerT))*1.3;
  const blended=requiredT?(cost+remaining*deficitPrice)/requiredT:0;
  const avgWater=sourced?waterSum/sourced:.2,avgRoad=sourced?dist/sourced:radius*1.35;
  const unitGasMass=I.napierRatio/(1-I.loss/100),budgetLow=N.priceKg*PROCUREMENT_SCALE.budgetShare[0]/unitGasMass*1000,budgetHigh=N.priceKg*PROCUREMENT_SCALE.budgetShare[1]/unitGasMass*1000;
  const observed=choices.length>0&&choices.every(z=>z.observedLand),evidence=I.evidence.feedstock&&I.farmParcels.length?.9:observed?.55:.25;
  const seasonality81=clip(1-SEASONALITY_81.swingSlope*(irrSwing-1)-(I.seasonalBufferDays<SEASONALITY_81.bufferShortDays?SEASONALITY_81.bufferPenalty:0),SEASONALITY_81.floor,SEASONALITY_81.ceiling);
  const criteria={land:1-Math.exp(-coverage/PROCUREMENT_SCALE.coverageScale),irrigation:avgWater,affordability:clip((budgetHigh-blended)/Math.max(1,budgetHigh-budgetLow)),logistics:clip(1-avgRoad/PROCUREMENT_SCALE.logisticsZeroKm),seasonality:m81?seasonality81:clip(.4+.4*avgWater-(I.seasonalBufferDays<15?.15:0)),evidence};
  const composite=Object.entries(PROCUREMENT_WEIGHTS).reduce((s,[k,w])=>s+w*criteria[k],0)/100;
  // 8.1: water already limits usable acres, yield and the irrigation criterion, so it is not applied again to seasonality or to the bottleneck.
  const bottleneck=m81?Math.min(1,coverage):Math.min(1,coverage)*clip(.5+avgWater,.5,1),cap=observed?(I.evidence.feedstock&&I.farmParcels.length?.95:.8):.5;
  const score=Math.min(cap,composite*bottleneck),low=clip(score-(observed?.15:.25)),high=Math.min(cap,score+.12);
  const volumeTpd=requiredT?I.tpd*I.napierShare/100*Math.min(1,coverage):0;
  return {explicitLimit,potentialT,radius,score,low,high,criteria,observed,coverage,totalAvailableT:total,requiredT,sourcedT:sourced,shortfallT:remaining,shortfallPricePerT:deficitPrice,deliveredPerT:blended,exFarmPerT:sourced?price/sourced:1200,haulPerT:sourced?haul/sourced:radius*1.35*10,averageRoadKm:avgRoad,yieldT:sourced?yieldSum/sourced:I.napierYield*.7,averageWater:avgWater,allocatedAcres:acres,availableAcres:choices.reduce((s,z)=>s+z.usableAcres,0),annualCost:cost+remaining*deficitPrice,volumeTpd,downsideTpd:volumeTpd*.65,allocated,landEvidenceCap:cap};
 }
 // Model 8.1 band: the score when cultivated land is at its pessimistic / optimistic accounting, other inputs unchanged.
 const withBand=r=>{const b=allocation(r);if(!acctSel)return b;const lo=allocation(r,'low'),hi=allocation(r,'high');return {...b,low:Math.min(b.score,lo.score),high:Math.max(b.score,hi.score),landBand:{low:lo.score,high:hi.score}};};
 const byRadius=allRadii.map(withBand),selected=byRadius.find(x=>x.radius===I.radius),supported=selected.shortfallT>1?'Supply gap inside selected radius':'Potential supply; farmer agreements unconfirmed';
 const viable=byRadius.filter(r=>r.coverage>=1),bestCost=viable.length?Math.min(...viable.map(r=>r.deliveredPerT)):null;
 const recommended=viable.filter(r=>r.deliveredPerT<=bestCost*1.05).sort((a,b)=>a.radius-b.radius)[0]||null;

 return {landAccounting:acctSel,monthlyMm,recommended,version:'procurement-5.0',selected,byRadius,zones,competition,switchFactor,dairyFactor,napierCompetitionPct:napierCompetition,weights:PROCUREMENT_WEIGHTS,annualIrrMm,peakMm,supported,
  assumptions:'Lease/growing/haul rates are planning allowances unless a cited local source or quote replaces them. Sample zones are not ownership parcels. Canal proximity is only a lead.'};
}
