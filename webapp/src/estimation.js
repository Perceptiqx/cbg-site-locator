// Explainable screening model. No trained ML or calibrated probability claims.
// Predictions are planning ranges, never field measurements or sanctioned capacity.
import {normaliseInputs, needs, economics, supplyPlan, FEEDSTOCKS} from './engine.js';
import {procurementPlan} from './procurement.js';
import {FARM_DEFAULTS} from './farm-defaults.js';
import {km} from './lib/geo.js';
export const ESTIMATION_VERSION = 'screening-5.0';
export const SOURCES = {
  assumptions: {title:'Versioned project planning assumptions (not surveyed rates)',url:'docs/ESTIMATION_MODEL.md',date:'2026-11-29'},
  groundwater: {title:'CGWB monitoring and source-linked wells returned by groundwater API',url:'https://cgwb.gov.in/en/ground-water-level-monitoring'},
  weather: {title:'Open-Meteo historical weather: ERA5 and FAO reference ET₀',url:'https://open-meteo.com/en/docs/historical-weather-api'},
  osm: {title:'OpenStreetMap: mapped features, completeness varies',url:'https://www.openstreetmap.org/copyright'},
  land: {title:'Annual land-cover provider; dataset year shown in catchment table',url:'https://esa-worldcover.org/en/data-access'},
  power: {title:'APCPDCL FY2025–26 cost-data reference; model rates are planning allowances',url:'https://www.apcpdcl.in/cost-data/Cost-data-2025-26.pdf',date:'2025-04-01'},
};
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const round=v=>Math.round(v*100)/100;
const read=(o,p)=>p.split('.').reduce((v,k)=>v?.[k],o);
const write=(o,p,v)=>{const ks=p.split('.');let t=o;for(const k of ks.slice(0,-1))t=t[k]??={};t[ks.at(-1)]=v;};
const sourceURL=u=>{try {return /^https?:$/.test(new URL(u).protocol);}catch{return false;}};
const weightedQuantile=(rows,q)=>{const a=[...rows].sort((a,b)=>a.v-b.v),total=a.reduce((s,r)=>s+r.w,0);let sum=0;for(const r of a){sum+=r.w;if(sum>=total*q)return r.v;}return a.at(-1)?.v;};

export function groundwaterEstimate(gw) {
  const all=(gw?.stations||[]).filter(s=>!s.qc&&Number.isFinite(s.latest?.depth)&&s.latest.depth>=0&&Number.isFinite(s.d)&&s.d<=50&&(s.age_days??999)<=240).sort((a,b)=>a.d-b.d);
  const wells=all.slice(0,8).map(s=>({...s,w:1/((1+s.d)**1.5*(1+(s.age_days??240)/90))}));
  // Local distance-weighted k-nearest-neighbour median regression, fitted per pin.
  // Leave-one-well-out error is diagnostic spatial validation, not future-yield accuracy.
  const spatial=all.filter(s=>Number.isFinite(s.lon)&&Number.isFinite(s.lat)).slice(0,40);
  const errors=spatial.length>=5?spatial.map(test=>{
    const train=spatial.filter(s=>s!==test).map(s=>({s,d:km([test.lon,test.lat],[s.lon,s.lat])})).sort((a,b)=>a.d-b.d).slice(0,8);
    return Math.abs(test.latest.depth-weightedQuantile(train.map(({s,d})=>({v:s.latest.depth,w:1/((1+d)**1.5*(1+s.age_days/90))})),.5));
  }):[];
  const validation=errors.length?{method:'Leave-one-well-out; nearby wells may be spatially correlated',n:errors.length,maeM:round(errors.reduce((a,b)=>a+b,0)/errors.length)}:null;
  const rows=wells.map(s=>({v:s.latest.depth,w:s.w}));
  const depth=rows.length?weightedQuantile(rows,.5):20;
  const nearest=wells.length?Math.min(...wells.map(s=>s.d)):50;
  const spread=rows.length?weightedQuantile(rows,.9)-weightedQuantile(rows,.1):35;
  const age=wells.length?wells.reduce((s,x)=>s+x.w*(x.age_days??240),0)/wells.reduce((s,x)=>s+x.w,0):240;
  const error=Math.max(4,spread*.6,validation?.maeM||0)+nearest*.35+age/60;
  const boreRows=wells.filter(s=>/bore|tube|drill/i.test(s.well_type||'')&&Number.isFinite(s.well_depth_m)&&s.well_depth_m>Math.max(40,depth)).map(s=>({v:s.well_depth_m,w:s.w}));
  // Monitoring well construction is only an analogue; it is not a drilling target.
  const bore=boreRows.length?weightedQuantile(boreRows,.5):120;
  const category=String(gw?.category?.category||'unknown').toLowerCase().replace(/\s+/g,'-');
  const stress={'safe':.8,'semi-critical':.6,'critical':.4,'over-exploited':.2,'saline':.15}[category]??.45;
  const summer=wells.length?Math.max(depth,weightedQuantile(wells.map(s=>({v:Math.max(s.latest.depth,s.dry_est??s.latest.depth,s.deepest?.depth??0),w:s.w})),.5)):depth+10;
  const v=clamp(.65*stress+.35*(1-clamp(summer/60)));
  return {depth:round(depth),low:round(Math.max(0,depth-error)),high:round(depth+error),summer:round(summer),bore:round(bore),boreAnalogueN:boreRows.length,boreLow:round(Math.min(bore,Math.max(depth+5,bore*.5))),boreHigh:round(Math.max(depth+50,bore*2)),
    score:v,scoreLow:clamp(v-(wells.length?.15:.3)),scoreHigh:clamp(v+(wells.length?.12:.25)),category,nearestKm:nearest,n:wells.length,
    confidence:wells.length>=3&&nearest<10&&age<120?'Medium':'Low',validation,
    wells:wells.map(s=>({name:s.name,d:s.d,depth:s.latest.depth,date:s.latest.t,age_days:s.age_days,source:s.source_url||s.source||s.src||'Government monitoring API'})),
    method:wells.length?'Local weighted k-nearest-neighbour median (up to 8 wells); spread + validation error + distance + age allowance':'Broad planning prior; no usable recent well observations',
    note:'Groundwater level and drilled depth differ. Bore construction analogue and discharge prior do not establish a productive fracture, water quality or sustainable supply.'};
}

// Only explicitly cited, current, local, bounded engineering estimates may prefill.
// No AI result can assert a contract, tested yield, measured level or approval.
export const AI_FIELDS={leaseRateAcreYr:['INR/acre/year',1000,150000],farmFertilizerAcreYr:['INR/acre/year',1000,100000],farmLabourAcreYr:['INR/acre/year',1000,100000],farmHarvestT:['INR/t',50,2000],tariff:['INR/kWh',2,25],lineLakhKm:['lakh INR/km',3,100],powerFixedLakh:['lakh INR',5,500],demandChargeKvaMonth:['INR/kVA/month',0,2000],waterPriceM3:['INR/m3',1,200],boreDepthM:['m',20,500],boreYieldLpm:['L/min',10,1000],napierYield:['t/acre/year',30,200],pipelineRateLakhKm:['lakh INR/km',10,500],truckKmRate:['INR/km',10,200]};
export function acceptedAIEstimates(hit,now=Date.now(),place=null) {
  if(!hit||now-Date.parse(hit.searched_at)>7*864e5)return [];
  const cited=new Set((hit.sources||[]).map(s=>s.url));
  return (Array.isArray(hit.result?.estimates)?hit.result.estimates:[]).slice(0,30).filter(e=>{
    const rule=AI_FIELDS[e.field],date=Date.parse(e.data_date),scope=e.scope;
    const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const locality=norm(e.locality),district=norm(place?.district),mandal=norm(place?.mandal),village=norm(place?.village);
    const applies=!place||(['district','discom'].includes(scope)&&district&&locality.includes(district))||(scope==='mandal'&&mandal&&locality.includes(mandal))||(scope==='site'&&village&&locality.includes(village));
    let primary=false,host='';try{host=new URL(e.source).hostname;primary=/(^|\.)(gov\.in|nic\.in|apcpdcl\.in|apspdcl\.in|apeasternpower\.com|tgnpdcl\.com|tgspdcl\.com|tssouthernpower\.com|tsnpdcl\.in|tnau\.ac\.in|icar\.org\.in)$/.test(host);}catch{/* invalid URL */}
    return rule&&e.unit===rule[0]&&[e.value,e.low,e.high].every(Number.isFinite)&&e.low<=e.value&&e.value<=e.high&&e.low>=rule[1]&&e.high<=rule[2]&&
      applies&&(primary||(e.field==='leaseRateAcreYr'&&/lease|asking/i.test(e.basis||'')&&/(^|\.)(99acres\.com|magicbricks\.com|housing\.com|1acre\.in)$/.test(host)))&&sourceURL(e.source)&&cited.has(e.source)&&Number.isFinite(date)&&date<=now&&now-date<3*365*864e5&&['district','mandal','site','discom'].includes(scope)&&typeof e.locality==='string'&&e.locality.trim().length>2&&typeof e.basis==='string'&&e.basis.length>15;
  });
}

export function estimateSite(raw={},live={},analysis={},hit=null) {
  analysis=analysis||{};
  const I=normaliseInputs(structuredClone(raw)), records={}, overrides=I.manualOverrides||{};
  const put=(field,value,low,high,unit,basis,source='assumptions',confidence='Low')=>{
    // Preserve legacy non-default user values on first migration, including quoted figures.
    const def=normaliseInputs(); const legacy=!I.estimationVersion&&read(raw,field)!=null&&read(raw,field)!==read(def,field)&&read(raw,field)!==0;
    const manual=overrides[field]===true||legacy;
    if(manual)overrides[field]=true;
    if(!manual)write(I,field,round(value));
    records[field]={field,value:read(I,field),low:manual?read(I,field):round(low),high:manual?read(I,field):round(high),unit,method:manual?'User override':basis,source:manual?'User-entered value':source,confidence:manual?'User entered; verify':confidence,manual};
  };
  for(const [k,v] of Object.entries(FARM_DEFAULTS))put(k,v,k==='salesDeductionPct'?0:v*.6,k==='salesDeductionPct'?8:v*1.7,k.toLowerCase().includes('pct')?'percent':k.includes('Days')?'days':k.includes('Acre')?'INR/acre/year':k==='farmPayloadT'?'t':k.includes('Months')?'months':k==='farmTruckKmRate'?'INR/vehicle-km':k==='farmStorageTMonth'?'INR/t/month':'INR/t','Versioned procurement/sales planning allowance, not a local quote');
  const G=groundwaterEstimate(live.gw);
  put('pinWaterLevelM',G.depth,G.low,G.high,'m below ground',G.method,G.n?'groundwater':'assumptions',G.confidence);
  put('boreDepthM',G.bore,G.boreLow,G.boreHigh,'m','Bore/tubewell construction analogue where available; otherwise 120 m planning prior',G.boreAnalogueN?'groundwater':'assumptions');
  put('boreYieldLpm',100,25,250,'L/min','Untested discharge scenario, not predicted productive yield');
  put('pumpHours',12,8,16,'h/day','Planning pumping schedule');
  put('seasonalFactor',.7,.4,.85,'fraction','Summer/recovery allowance; needs pumping test');
  const validRain=Number.isFinite(live.rain?.mean)&&Number.isFinite(live.rain?.et0)&&live.rain?.monthly?.length===12&&live.rain.monthly.every(Number.isFinite)&&live.rain.monthlyEt0?.length===12&&live.rain.monthlyEt0.every(Number.isFinite);
  const weather=validRain?live.rain:{mean:900,et0:1600,monthly:[5,10,15,20,50,130,190,180,160,100,30,10],monthlyEt0:[105,110,150,175,190,150,135,130,130,120,105,100]};
  const irrMm=weather.monthly.reduce((s,r,m)=>s+Math.max(0,(weather.monthlyEt0?.[m]??weather.et0/12)-.7*r),0)/I.irrigationEfficiency;
  // Yield responds conservatively to observed regional stress; no automatic claim of irrigation entitlement.
  put('napierYield',100*(.7+.3*G.score),45,125,'t/acre/year','100 t/acre/yr irrigated planning baseline × (0.7 + 0.3 × water suitability)');
  put('waterPerTpd',10,6,15,'m3/day/TPD','Project makeup-water benchmark; EPC recycle balance unconfirmed');
  put('kwhPerKg',.9,.65,1.2,'kWh/kg','Project whole-plant electricity planning benchmark');
  put('tariff',7,5.5,10,'INR/kWh','Planning blended energy rate, not a published tariff');
  put('waterPriceM3',8,3,25,'INR/m3','Pumping/treatment planning cost, not a supplier quote');
  const options=[...(live.osm?.lines||[]),...(live.osm?.substations||[]).filter(x=>x.kind==='substation')].filter(x=>Number.isFinite(x.d)&&[...(x.voltages_kv||[]),x.voltage_kv,...String(x.voltage||'').split(';').map(v=>+v/1000)].some(v=>v===11||v===33)).sort((a,b)=>a.d-b.d);
  const lead=options[0],industry=(live.osm?.industries||[]).filter(x=>Number.isFinite(x.d)&&x.d<=12).sort((a,b)=>a.d-b.d)[0];
  const extension=lead?Math.max(.1,lead.d*1.35):industry?Math.max(.5,industry.d*1.5):5;
  const suitable33=lead&&[...(lead.voltages_kv||[]),lead.voltage_kv].includes(33);
  put('connectionKm',extension,lead?Math.max(.1,lead.d):.5,lead?extension*1.7:15,'km',lead?'Mapped 11/33 kV feature distance × 1.35 route allowance':industry?'Industry distance × 1.5; HT supply unverified':'Unmapped-network planning scenario; no local line asserted',lead?.sourceUrl||(lead||industry?'osm':'assumptions'),lead?'Medium':'Low');
  put('lineLakhKm',suitable33?18:10,suitable33?12:6,suitable33?35:20,'lakh INR/km','Project overhead-line allowance; scope checked against AP cost-data reference; transferred benchmark in TG','power');
  put('powerFixedLakh',25+needs(I).kva*.025,20,100+needs(I).kva*.04,'lakh INR','Transformer/protection/bay/deposit allowance, excluding network reinforcement');
  put('demandChargeKvaMonth',450,250,700,'INR/kVA/month','HT demand-charge planning allowance; DISCOM tariff unconfirmed');
  for(const e of acceptedAIEstimates(hit,Date.now(),live.place||{})) {
    // Actual monitoring analogue wins over an AI bore construction estimate.
    if(e.field==='boreDepthM'&&G.boreAnalogueN)continue;
    put(e.field,e.value,e.low,e.high,e.unit,`AI-cited ${e.scope} estimate: ${e.basis}`,e.source,'Low');
    records[e.field].dataDate=e.data_date;
  }
  const N=needs(I),oneBore=I.boreYieldLpm*60*I.pumpHours*I.seasonalFactor/1000;
  const bores=Math.max(1,Math.ceil(N.waterM3Day/Math.max(1,oneBore)));
  // Demand-sized bore count is never used to award a perfect water score.
  put('waterSupplyM3Day',oneBore,25*60*8*.4/1000,250*60*16*.85/1000,'m3/day','One untested bore scenario. Planned bore count shown separately; not proven supply');
  put('waterStorageM3',N.waterM3Day*2,N.waterM3Day,N.waterM3Day*3,'m3','Two days of plant makeup demand');
  put('waterCapexLakh',bores*(I.boreDepthM*.012+2)+I.waterStorageM3*.018,bores*2,bores*10+I.waterStorageM3*.04,'lakh INR','Depth × drilling allowance + pumps + storage; untested planning scenario');
  const dist=x=>Number.isFinite(x?.d)?x.d:null;
  const pipelineTarget=I.deliveryMode==='cgd'?'cgd':I.deliveryMode==='trunk'?'trunk':I.pipelineTarget;
  const pipelineLead=pipelineTarget==='cgd'?analysis.cgs:analysis.tapoff;
  const gasRoute=live.routes?.routes?.find(r=>r.id==='gas-cng');
  const road=gasRoute?.roadKm??(dist(analysis.cng)??dist(analysis.mother)??25)*1.35;
  put('roadKm',Math.max(.1,road),Math.max(.1,road/1.35),road*1.5,'km','Nearest operational CNG/mother straight-line × 1.35; buyer acceptance unconfirmed',dist(analysis.cng)!=null?'Network dataset':'assumptions');
  put('cascadePayloadKg',500,350,750,'kg/trip','Usable payload planning scenario');
  put('cascadeCycleHours',2*I.roadKm/35+2,2,2*I.roadKm/20+4,'hours','Round trip at 35 km/h + two-hour loading/unloading');
  put('truckKmRate',40,25,65,'INR/km','Vehicle-km planning allowance');
  put('tripFixedCost',300,100,800,'INR/trip','Handling allowance');
  put('cascadeAnnualCost',Math.ceil(I.tpd*1000/I.cascadePayloadKg*I.cascadeCycleHours/24)*12e5,12e5,Math.max(24e5,I.tpd*12e5),'INR/year','Estimated working fleet × ₹12 lakh/year; all-in fleet allowance excludes km charge');
  put('compressionKwhKg',.1,.05,.2,'kWh/kg','Additional delivery compression beyond plant benchmark; check EPC boundary');
  put('pipelineKm',Math.max(.1,(dist(pipelineLead)??25)*1.4),Math.max(.1,dist(pipelineLead)??10),(dist(pipelineLead)??25)*2,'km',`${pipelineTarget==='cgd'?'Nearest city gate (network lead only)':'Nearest listed trunk tap-off'} × 1.4; operator route/pressure/eligibility unconfirmed`,'Network dataset');
  put('pipelineRateLakhKm',60,30,120,'lakh INR/km','Pipeline installed planning allowance; pressure, diameter and crossings unverified');
  put('injectionSkidLakh',150,75,300,'lakh INR','Metering/quality/skid/tie-in planning allowance');
  put('pipelineAnnualLakh',(I.pipelineKm*I.pipelineRateLakhKm+I.injectionSkidLakh)*.02,3,30,'lakh INR/year','2% of planning pipeline capital');
  put('pipelineLeadMonths',12,6,24,'months','Planning schedule; no operator commitment');
  put('plantCapexCr',I.tpd*3, I.tpd*2,I.tpd*4,'crore INR','₹3 crore/TPD planning EPC/civil allowance; no vendor quotation');
  put('landCapexCr',2,0,6,'crore INR','Generic land/access budget; no valuation');
  put('workingCapitalCr',I.tpd*.15,I.tpd*.08,I.tpd*.3,'crore INR','Working-capital planning allowance');
  put('labourLakhYr',I.tpd*4,I.tpd*2.5,I.tpd*6,'lakh INR/year','Staffing planning allowance');
  put('maintenanceLakhYr',I.plantCapexCr*2,I.plantCapexCr,I.plantCapexCr*4,'lakh INR/year','2% of EPC/civil capital per year');
  put('otherOpexLakhYr',I.tpd*2,I.tpd,I.tpd*4,'lakh INR/year','Consumables/insurance planning allowance');
  const area=live.land?.byRadius?.[I.radius];
  const potential=area?Object.entries(I.conv).reduce((s,[cls,pct])=>s+(area[cls]||0)*247.10538*pct/100,0):Math.PI*I.radius**2*247.10538*.005;
  const landLow=potential*(area?.5:.2),landHigh=potential*(area?1.3:3);
  for(const f of FEEDSTOCKS) {
    put(`feedstockRates.${f.id}.price`,f.price_inr_per_t,f.price_inr_per_t*.7,f.price_inr_per_t*1.5,'INR/t','Feedstock library planning benchmark');
    put(`feedstockRates.${f.id}.haul`,4,2,7,'INR/t-km','Feedstock road-haul planning allowance');
    put(`feedstockRates.${f.id}.km`,I.radius*.65,I.radius*.3,I.radius,'km','Area catchment planning distance');
    // No mill-specific surplus is invented: zero scenario means unproven supply for non-Napier.
    put(`supply.${f.id}.annualT`,f.id==='napier'?potential*I.napierYield:0,f.id==='napier'?landLow*45:0,f.id==='napier'?landHigh*125:0,'t/year',f.id==='napier'?'Potential convertible acres × estimated Napier yield; not contracted':'No quantified surplus evidence; zero available supply assumed',area?'land':'assumptions');
  }
  const validHit=hit&&Date.now()-Date.parse(hit.searched_at)<7*864e5;
  const si=validHit?hit.result?.score_inputs:null;
  const sourceMatch=si&&(hit.sources||[]).some(s=>s.url===si.source)&&Date.now()-Date.parse(si.data_date)<3*365*864e5&&si.locality&&String(si.locality).toLowerCase().includes(String(live.place?.district||'__unknown').toLowerCase());
  const procurement=procurementPlan(I,live,{pt:analysis.pt,weather,irrigationMm:irrMm,predictGroundwater:groundwaterEstimate,competition:sourceMatch?si.competing_cash_crops:'unknown'});
  const P=procurement.selected;
  if(!I.manualOverrides?.['supply.napier.monthlyWeights']){const peak=Math.max(1,...procurement.monthlyMm);I.supply.napier.monthlyWeights=procurement.monthlyMm.map(mm=>1-.35*(1-P.averageWater)*mm/peak);}
  put('napierYield',P.yieldT,Math.max(30,P.yieldT*.65),Math.min(180,P.yieldT*1.2),'t/acre/year','Catchment water/soil reliability-adjusted Napier yield');
  const autoPrice=Math.max(0,P.deliveredPerT-P.haulPerT);
  put('feedstockRates.napier.price',autoPrice,autoPrice*.7,autoPrice*1.5,'INR/t','Growing + lease + irrigation + harvest + loading + storage + farmer margin; shortfall carries explicit external-supply allowance');
  put('feedstockRates.napier.haul',2*I.farmTruckKmRate/Math.max(1,I.farmPayloadT),6,18,'INR/t-km','Two-way vehicle rate / usable fresh-biomass payload');
  put('feedstockRates.napier.km',P.averageRoadKm,P.averageRoadKm*.8,P.averageRoadKm*1.4,'km','Cost-weighted farm-to-plant route; routed where available, otherwise geodesic × 1.35');
  put('supply.napier.annualT',P.totalAvailableT*I.safetyFactor/Math.max(.01,1-I.competingSupplyPct/100),P.totalAvailableT*I.safetyFactor*.6,P.totalAvailableT*I.safetyFactor*1.3,'t/year','Water- and switching-adjusted catchment supply before reserve; no owner availability asserted',area?'land':'assumptions');
  put('farmCostAcreYr',P.yieldT*P.deliveredPerT,P.yieldT*P.deliveredPerT*.7,P.yieldT*P.deliveredPerT*1.5,'INR/acre/year','All-in growing/lease/irrigation/harvest/storage/haul scenario for own-grown share');
  I.procurementSummary={annualNapierCost:P.annualCost,score:P.score,coverage:P.coverage,shortfallT:P.shortfallT,deliveredPerT:P.deliveredPerT,averageRoadKm:P.averageRoadKm,volumeTpd:P.volumeTpd,downsideTpd:P.downsideTpd,landObserved:P.observed};
  const inventory=supplyPlan(I),dailyIntake=inventory.feeds.reduce((sum,f)=>sum+f.purchaseT,0)/I.days;
  const inventoryDays=dailyIntake>0?inventory.openingStockT/dailyIntake:0;
  put('seasonalBufferDays',Math.max(30,Math.ceil(inventoryDays)),Math.max(30,Math.ceil(inventoryDays*.8)),Math.min(365,Math.max(45,Math.ceil(inventoryDays*1.3))),'operating days','Seasonal opening stock / nameplate daily intake, with a 30-day working-stock minimum');
  I.inventorySummary={openingStockT:inventory.openingStockT,peakStockT:inventory.peakStockT,annualShortfallT:inventory.annualShortfallT,stockDays:inventoryDays};
  const accessV=lead?.d!=null?.85*(1-clamp(I.connectionKm/15)):industry?.d!=null?.4*(1-clamp(I.connectionKm/15)):.22;
  const burden=(I.connectionKm*I.lineLakhKm+I.powerFixedLakh)/Math.max(1,I.plantCapexCr*100);
  const powerV=I.powerConfirmed?1:accessV*(1-.3*clamp(burden/.1));
  const napierFraction=I.napierShare/100;
  const otherFeedScore=FEEDSTOCKS.filter(f=>f.id!=='napier'&&(I.mix[f.id]||0)>0).reduce((sum,f)=>{const required=I.tpd*(I.mix[f.id]/100)*f.t_per_tpd_cbg*I.days/(1-(f.storage_loss_pct||0)/100);const available=(+I.supply[f.id]?.annualT||0)*(1-I.competingSupplyPct/100)/I.safetyFactor;return sum+I.mix[f.id]/100*clamp(available/Math.max(1,required));},0);
  const feedstock={value:P.score*napierFraction+otherFeedScore,low:P.low*napierFraction+otherFeedScore*.8,high:P.high*napierFraction+otherFeedScore,napierFraction,otherFeedScore};
  I.manualOverrides=overrides;I.estimatedFields=Object.fromEntries(Object.keys(records).map(k=>[k,true]));I.estimationVersion=ESTIMATION_VERSION;I.planningEstimate=true;
  return {pipelineTarget,pipelineCandidate:dist(pipelineLead)!=null,feedstock,procurement,inputs:I,version:ESTIMATION_VERSION,records,groundwater:G,weather,weatherFallback:!validRain,irrigationMm:irrMm,bores,oneBore,plantWaterDemand:N.waterM3Day,
    farmIrrigationM3Year:irrMm*4.046856*needs(I).acres,potentialAcres:potential,landLow,landHigh,
    power:{value:powerV,low:clamp(powerV-(lead?.15:.2)),high:clamp(powerV+(lead?.1:.3)),lead:lead?{name:lead.name||lead.kind,d:lead.d,voltageKv:lead.voltage_kv,sourceUrl:lead.sourceUrl||null,sourceDate:lead.sourceDate||null}:null,industry:!lead&&industry?{name:industry.name,d:industry.d}:null},
    water:{value:I.evidence.water?clamp(I.waterSupplyM3Day/N.waterM3Day):G.score,low:G.scoreLow,high:G.scoreHigh},
    coverage:{land:!!area,groundwater:G.n>0,power:!!lead,weather:!!validRain,ai:acceptedAIEstimates(hit,Date.now(),live.place||{}).length},
    warnings:[!G.n&&'No usable recent monitoring wells: groundwater uses a broad prior.',!lead&&'No mapped 11/33 kV candidate: connection budget is a fallback scenario.',!area&&'Land-cover lookup pending/unavailable: 0.5% catchment availability scenario.',!validRain&&'Weather lookup pending/unavailable: generic rainfall/ET₀ scenario.'].filter(Boolean)};
}

// Sensitivity uses cost-input bounds with unchanged output/mix, not probabilistic simulation.
export function costSensitivity(E) {
  const paths=['farmCostAcreYr','salesDeductionPct','creditLossPct','buyerPaymentDays','farmerPaymentDays','seasonalBufferDays','kwhPerKg','tariff','waterPerTpd','waterPriceM3','waterCapexLakh','roadKm','truckKmRate','tripFixedCost','cascadeAnnualCost','compressionKwhKg','pipelineKm','pipelineRateLakhKm','injectionSkidLakh','pipelineAnnualLakh','connectionKm','lineLakhKm','powerFixedLakh','demandChargeKvaMonth','plantCapexCr','landCapexCr','labourLakhYr','maintenanceLakhYr','otherOpexLakhYr',...FEEDSTOCKS.flatMap(f=>['price','haul','km'].map(k=>`feedstockRates.${f.id}.${k}`))];
  const scenario=side=>{const I=structuredClone(E.inputs);for(const p of paths)if(E.records[p])write(I,p,E.records[p][side]);if(I.procurementSummary){const unit=o=>(+o.feedstockRates.napier?.price||0)+(+o.feedstockRates.napier?.haul||0)*(+o.feedstockRates.napier?.km||0);I.procurementSummary.annualNapierCost*=unit(I)/Math.max(1,unit(E.inputs));}return economics(I);};
  const low=scenario('low'),high=scenario('high');return {costLow:low.costKg,costHigh:high.costKg,marginLow:high.marginKg,marginHigh:low.marginKg};
}
