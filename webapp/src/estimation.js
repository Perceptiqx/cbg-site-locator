/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {powerCandidates,assessPower,connectionOptions,tariffFor} from './power-model.js';
import {processLoad} from './power-load.js';
import {CONNECTION_COSTS, contractedKva} from './config/utility-rules.js';
import {preMonsoonTheilSen} from './lib/theil-sen.js';
import {nearest33kvSubstation, connectionCost33kv, setSubstationsCatalog} from './power-substations.js';
import {gwCategoryAt, setGwCategoryData} from './gw-category.js';
export {setSubstationsCatalog, setGwCategoryData};
// Explainable screening model. No trained ML or calibrated probability claims.
// Predictions are planning ranges, never field measurements or sanctioned capacity.
import {normaliseInputs, needs, economics, supplyPlan, FEEDSTOCKS, competingPct} from './engine.js';
import {competitorPlants,feedCompetition,ownProjectSet} from './competition.js';
import {lfomBalance, digestateMassBalance} from './lfom.js';
import {procurementPlan} from './procurement.js';
import {FARM_DEFAULTS,FARM_SOURCES} from './farm-defaults.js';
import {ownFarmAcreCost,irrigationFromProcurement} from './napier-book.js';
import {analyseNapierGrid} from './napier-grid.js';
import {farmerEconomicsForZone} from './farmer-economics.js';
import {cropMixForPin} from './crop-mix.js';
import {buildGuarantee} from './feedstock-guarantee.js';
import {km} from './lib/geo.js';
import {pipelineOption,PIPELINE,cascadeAllocation,cascadeRadiusLadder,detourFactor,OUTLET_ABSORPTION_KG_DAY,CASCADE_COMPETITION} from './delivery-model.js';
import {cascadeLogistics, CASCADE_PRIORS_90} from './logistics/cascade.js';
import {PIPELINE_PRIORS_90} from './logistics/pipeline.js';
import {CAPEX_CR_PER_TPD,MACHINERY_SHARE,COMPETITION,COMPETITION_RADIUS_KM,OWN_PROJECT_IDS,DAIRY_FODDER,FOM_MARKET,FOM_CROPLAND_PRIOR,AVAILABLE_EQUITY,OPEX,OPEX_RANGE,PROJECT_COST,PROJECT_COST_RANGE,INTERIM_INJECTION_81,OFFTAKE_COSTING_81,GAIL_OFFTAKE,OPERATING_BASE,NAPIER_BOOK,MARGA_15TPD,FLOOD_MITIGATION,GAIL_SYNCHRO_CGD,SITE_SCORE_WEIGHTS} from './config/model-config.js';
import {MODEL_85_VERSION,activeModelVersion} from './config/scoring-mode.js';
import {featureStatus,normaliseInjectionStatus} from './injection-status.js';
import {landAccount,landAreaAt} from './land-accounts.js';
import {livestockSupply} from './livestock-sites.js';
import {tpdScale, napierKgPerKgCbg} from './marga-finmodel.js';
import {regionalCascadeKm} from './missing-data.js';
import {landValueAssessment} from './land-values.js';
export const ESTIMATION_VERSION = 'screening-9.3.1';
export {MODEL_85_VERSION,activeModelVersion};
/** Plant EPC prior: capacity × gas-share-weighted ₹ crore/TPD with the Marga scale on Napier EPC. */
export function plantCapexPrior(I) {
  const rates=CAPEX_CR_PER_TPD.value,rows=Object.entries(I.mix||{}).filter(([,v])=>v>0),total=rows.reduce((s,[,v])=>s+v,0);
  let crPerTpd=total>0?rows.reduce((s,[id,v])=>s+v/total*(rates[id]??rates.default),0):rates.default;
  const S=tpdScale(I.tpd);
  // Scale the Napier/default rate; preserve mix weighting relative to the 15 TPD Rs 5 cr/TPD anchor.
  const anchor=rates.napier??rates.default??5;
  crPerTpd=total>0?rows.reduce((s,[id,v])=>s+v/total*((rates[id]??rates.default)/anchor)*S.epcCrPerTpd,0):S.epcCrPerTpd;
  const value=I.tpd*crPerTpd;
  return {crPerTpd,value,low:value*CAPEX_CR_PER_TPD.low,high:value*CAPEX_CR_PER_TPD.high,basis:rows.map(([id,v])=>`${id} ${round(v/total*100)}% at ₹${round(crPerTpd)}`).join(', ')||`default ₹${round(crPerTpd)}`};
}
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

/** Same rules as groundwaterEstimate / noWells25 Strong cap (snapshot radius 25 km). */
export const GW_SCORE_MAX_AGE_DAYS = 240;
export const GW_SCORE_MAX_KM = 50;
export const GW_SNAP_RADIUS_KM = 25;

export function groundwaterScoreRejectReason(s) {
  if (s?.qc) return `QC flag (${s.qc})`;
  if (!Number.isFinite(s?.latest?.depth) || s.latest.depth < 0) return 'no valid depth reading';
  if (!Number.isFinite(s?.d)) return 'distance unknown';
  if (s.d > GW_SCORE_MAX_KM) return `beyond ${GW_SCORE_MAX_KM} km scoring radius`;
  if ((s.age_days ?? 999) > GW_SCORE_MAX_AGE_DAYS) {
    return `reading older than ${GW_SCORE_MAX_AGE_DAYS} days (age_days=${s.age_days ?? '—'})`;
  }
  return null;
}

export function stationsUsableForGroundwaterScore(stations) {
  return (stations || []).filter((s) => !groundwaterScoreRejectReason(s));
}

export function groundwaterEstimate(gw) {
  // Wells within 10 km for trend; depth still uses up to 50 km neighbourhood.
  const snapStations = gw?.stations || [];
  const wellsWithin25 = snapStations.filter((s) => Number.isFinite(s.d) && s.d <= GW_SNAP_RADIUS_KM).length;
  const all = stationsUsableForGroundwaterScore(snapStations).sort((a, b) => a.d - b.d);
  const wells=all.slice(0,8).map(s=>({...s,w:1/((1+s.d)**1.5*(1+(s.age_days??240)/90))}));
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
  const bore=boreRows.length?weightedQuantile(boreRows,.5):120;
  const category=String(gw?.category?.category||'unknown').toLowerCase().replace(/\s+/g,'-');
  const stress={'safe':.8,'semi-critical':.6,'critical':.4,'over-exploited':.2,'saline':.15}[category]??.45;
  const summer=wells.length?Math.max(depth,weightedQuantile(wells.map(s=>({v:Math.max(s.latest.depth,s.dry_est??s.latest.depth,s.deepest?.depth??0),w:s.w})),.5)):depth+10;
  const v=clamp(.65*stress+.35*(1-clamp(summer/60)));
  // Model 9.0: Theil–Sen slope on same-season (pre-monsoon Apr–Jun) levels, last 10 years, ≥5 years required.
  // Wells beyond 10 km are excluded from the trend pool. Single-year YoY comparison removed.
  const trendPool=(gw?.stations||[]).filter(s=>!s.qc&&Number.isFinite(s.d)&&s.d<=10);
  const trendSlopes=[];
  let trendYearsMax=0;
  for(const s of trendPool){
    const readings=s.raw||s.readings_series||s.history||[];
    // Prefer explicit multi-year series; fall back to monthly stamps when present.
    const series=Array.isArray(readings)&&readings.length
      ?readings.map(r=>({t:r.t||r.date,depth:r.depth}))
      :(s.monthly||[]).map(m=>({t:`${m.m}-05`,depth:m.depth}));
    if(s.premonsoon_series?.length){
      for(const p of s.premonsoon_series) series.push({t:`${p.year}-05-15`,depth:p.depth});
    }
    const ts=preMonsoonTheilSen(series);
    trendYearsMax=Math.max(trendYearsMax,ts.years||0);
    if(ts.slopeMYr!=null) trendSlopes.push({v:ts.slopeMYr,w:1/(1+s.d)});
  }
  const trend=trendSlopes.length?round(weightedQuantile(trendSlopes,.5)):null;
  const trendKnown=trend!=null&&trendYearsMax>=5;
  const trendDir=trend>0?'Declining':'Rising';
  return {
    depth:round(depth),
    trendMYr:trendKnown?trend:null,
    trendN:trendSlopes.length,
    trendYears:trendYearsMax,
    trendKnown,
    trendLabel:trendKnown?`${trendDir} ${Math.abs(trend)} m/yr (Theil-Sen, pre-monsoon)`:'trend unknown',
    stress,
    low:round(Math.max(0,depth-error)),
    high:round(depth+error),
    summer:round(summer),
    bore:round(bore),
    boreAnalogueN:boreRows.length,
    boreLow:round(Math.min(bore,Math.max(depth+5,bore*.5))),
    boreHigh:round(Math.max(depth+50,bore*2)),
    score:v,
    scoreLow:clamp(v-(wells.length?0.15:0.3)),
    scoreHigh:clamp(v+(wells.length?0.12:0.25)),
    category,
    nearestKm:nearest,
    n:wells.length,
    wellsWithin25,
    confidence:wells.length>=3&&nearest<10&&age<120?'Medium':'Low',
    validation,
    wells:wells.map(s=>({name:s.name,d:s.d,depth:s.latest.depth,date:s.latest.t,age_days:s.age_days,source:s.source_url||s.source||s.src||'Government monitoring API'})),
    method:wells.length
      ?'Local weighted k-nearest-neighbour median (up to 8 wells); Theil-Sen pre-monsoon trend within 10 km'
      :'Broad planning prior; no usable recent well observations',
    note:'Groundwater level and drilled depth differ. Bore construction analogue and discharge prior do not establish a productive fracture, water quality or sustainable supply.',
  };
}

/**
 * Model 9.0 plant water: category 50%, trend 30%, need-vs-source 20%.
 * Trend unknown (<5 pre-monsoon years) → its weight moves to category.
 * Need vs source: borewell if Safe/Semi-critical; else canal/river within 2 km (permission to-do).
 */
export function waterAssessment(G,category,plantHamYr,I={}) {
  if(I.evidence?.water){const v=clamp((I.waterSupplyM3Day||0)/Math.max(1,I.tpd*I.waterPerTpd));return {value:v,low:v,high:v,status:'confirmed',factors:[{label:'Tested supply / demand',weight:100,value:v,basis:'User-confirmed tested supply at the pin'}]};}
  const W=SITE_WATER_FACTORS();
  const knownCat=!!G.category&&G.category!=='unknown'&&Number.isFinite(G.stress);
  const trendKnown=G.trendKnown===true&&G.trendMYr!=null;
  // Fresh make-up after digestate liquid recycle (single Model 9.0 mass balance).
  const processNeed=Number.isFinite(I.waterM3Day)?I.waterM3Day:(I.tpd||15)*(I.waterPerTpd||10);
  const recycledM3=Number.isFinite(I.digestateRecycledM3Day)?I.digestateRecycledM3Day
    :(Number.isFinite(I.estimates?.digestate?.recycledM3Day)?I.estimates.digestate.recycledM3Day:0);
  const freshM3Day=Math.max(0,processNeed-recycledM3);
  const catSafe=/^(safe|semi-critical)$/i.test(String(G.category||'').replace(/\s+/g,'-'));
  const surfaceKm=I.surfaceWaterKm??I.estimates?.surfaceWaterKm??null;
  const surfaceOk=Number.isFinite(surfaceKm)&&surfaceKm<=2;
  let needValue=0.5,needKnown=false,needBasis='Need vs source unresolved';
  if(catSafe&&knownCat){
    needValue=1; needKnown=true;
    needBasis=`Fresh make-up ~${Math.round(freshM3Day)} m³/day from borewell (${G.category}); Safe/Semi-critical allows groundwater source.`;
  } else if(knownCat&&!catSafe){
    needKnown=true;
    if(surfaceOk){
      needValue=0.7;
      needBasis=`Category ${G.category}: borewell not preferred. Canal/river ${surfaceKm.toFixed(1)} km — permission needed (to-do).`;
    } else {
      needValue=0.25;
      needBasis=`Category ${G.category}: no canal/river within 2 km. Surface permission + source required.`;
    }
  }
  const trendValue=trendKnown?clamp(.5-G.trendMYr/2):null;
  // When trend unknown, move its weight onto category.
  const catW=trendKnown?W.category:(W.category+W.trend);
  const trendW=trendKnown?W.trend:0;
  const f=[
    {label:'Extraction category',weight:catW,value:G.stress,known:knownCat,basis:knownCat?`${G.category} (${category?.from_static?'GWRA-2025 static':(category?.from_district?'district fallback':'assessment unit')}); safe .8, semi-critical .6, critical .4, over-exploited .2, saline .15${trendKnown?'':'; trend weight folded here'}`:'Category unavailable'},
    {label:'Pre-monsoon trend (Theil–Sen)',weight:trendW,value:trendValue??0.5,known:trendKnown,basis:trendKnown?`${G.trendLabel}; 1 m/yr decline → 0`:'trend unknown (<5 same-season years within 10 km); weight moved to category'},
    {label:'Need vs source',weight:W.needVsSource,value:needValue,known:needKnown,basis:needBasis},
  ].filter(x=>x.weight>0);
  const sum=side=>f.reduce((s,x)=>s+x.weight/100*(x.known?clamp(x.value+(side==='low'?-.12:side==='high'?.1:0)):side==='low'?0:side==='high'?1:.5),0);
  const unresolved=f.filter(x=>!x.known).reduce((s,x)=>s+x.weight,0);
  const only=k=>f.reduce((s,x)=>s+x.weight/100*(x.known?clamp(x.value):k),0);
  return {
    value:clamp(sum('mid')),low:clamp(sum('low')),high:clamp(sum('high')),ulow:clamp(only(0)),uhigh:clamp(only(1)),
    status:!(G.n>0)&&!knownCat?'unknown':'modelled',unresolvedWeight:unresolved,factors:f,
    freshM3Day,source:catSafe?'borewell':(surfaceOk?'canal/river':'unresolved'),
    permissionTodo:!catSafe&&surfaceOk?['Obtain surface-water drawal permission for canal/river within 2 km']:(!catSafe?['Identify canal/river within 2 km and obtain permission']:[]),
    quality:'Water quality (TDS, hardness, fluoride, iron) is unmeasured and not scored.',
  };
}
function SITE_WATER_FACTORS(){
  const w=SITE_SCORE_WEIGHTS?.water_factors||{};
  return {category:w.category??w.extraction??50,trend:w.trend??30,needVsSource:w.needVsSource??w.demand??20};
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
  for(const [k,v] of Object.entries(FARM_DEFAULTS))put(k,v,k==='salesDeductionPct'?0:v*.6,k==='salesDeductionPct'?8:v*1.7,k.toLowerCase().includes('pct')?'percent':k.includes('Days')?'days':k.includes('Acre')?'INR/acre/year':k==='farmPayloadT'?'t':k.includes('Months')?'months':k==='farmTruckKmRate'?'INR/vehicle-km':k==='farmStorageTMonth'?'INR/t/month':'INR/t',FARM_SOURCES[k]||'Versioned procurement/sales planning allowance, not a local quote');
  const pinLL=analysis.pt
    ||(Number.isFinite(raw.lon)&&Number.isFinite(raw.lat)?[raw.lon,raw.lat]:null)
    ||(Number.isFinite(live.place?.lon)&&Number.isFinite(live.place?.lat)?[live.place.lon,live.place.lat]:null);
  // Prefer static GWRA-2025 category (point-in-polygon) when pack is loaded.
  if(pinLL){
    const staticCat=gwCategoryAt(pinLL[0],pinLL[1],{live:live.gw?.category||null});
    if(staticCat?.category) live.gw={...(live.gw||{}),category:staticCat};
  }
  // Surface water lead within 2 km (OSM waterway) for need-vs-source.
  const surfaceLead=(live.osm?.water||[]).filter(w=>Number.isFinite(w.d)&&/canal|river|stream|drain/i.test(`${w.kind||''} ${w.name||''}`)).sort((a,b)=>a.d-b.d)[0];
  // T1: score uses dated wells snapshot only; live India-WRIS updates the Water panel, not money.
  const gwScore = live.gwWellsSnap?.fromSnapshot
    ? { ...(live.gw || {}), stations: live.gwWellsSnap.stations || [], fromSnapshot: true }
    : live.gw;
  const G=groundwaterEstimate(gwScore);
  I.surfaceWaterKm=surfaceLead?.d??null;
  put('pinWaterLevelM',G.depth,G.low,G.high,'m below ground',G.method,G.n?'groundwater':'assumptions',G.confidence);
  put('boreDepthM',G.bore,G.boreLow,G.boreHigh,'m','Bore/tubewell construction analogue where available; otherwise 120 m planning prior',G.boreAnalogueN?'groundwater':'assumptions');
  put('boreYieldLpm',100,25,250,'L/min','Untested discharge scenario, not predicted productive yield');
  put('pumpHours',12,8,16,'h/day','Planning pumping schedule');
  put('seasonalFactor',.7,.4,.85,'fraction','Summer/recovery allowance; needs pumping test');
  const validRain=Number.isFinite(live.rain?.mean)&&Number.isFinite(live.rain?.et0)&&live.rain?.monthly?.length===12&&live.rain.monthly.every(Number.isFinite)&&live.rain.monthlyEt0?.length===12&&live.rain.monthlyEt0.every(Number.isFinite);
  const weather=validRain?live.rain:{mean:900,et0:1600,monthly:[5,10,15,20,50,130,190,180,160,100,30,10],monthlyEt0:[105,110,150,175,190,150,135,130,130,120,105,100]};
  const irrMm=weather.monthly.reduce((s,r,m)=>s+Math.max(0,(weather.monthlyEt0?.[m]??weather.et0/12)-.7*r),0)/I.irrigationEfficiency;
  // Yield responds conservatively to observed regional stress; no automatic claim of irrigation entitlement.
  {
    const y0=MARGA_15TPD?.napier?.yieldTPerAcreYr ?? 150;
    put('napierYield',y0*(.85+.15*G.score),Math.round(y0*0.7),Math.round(y0*1.1),'t/acre/year',`Model 8.5 Marga workbook ${y0} t/acre/yr × (0.85 + 0.15 × water suitability)`);
  }
  {
    const util=OPERATING_BASE.steadyUtilisationPct, [ulo,uhi]=OPERATING_BASE.rangePct||[70,90];
    put('utilisationPct',util,ulo,uhi,'percent','Model 8.7 operating_base: plant load 0.70/0.85/0.90; per-kg economics use 0.90');
    const ratio=napierKgPerKgCbg();
    put('napierRatio',ratio,ratio,ratio,'t/t CBG','Model 8.7 fixed NAPIER_T_PER_T_CBG = 28.6 (38 kg CBG/t digester, 8% silage). Methane/silage UI removed');
    put('loss',0,0,0,'percent','Model 8.7: silage loss is inside the fixed 28.6 ratio; no separate loss input');
  }
  put('waterPerTpd',10,6,15,'m3/day/TPD','Project makeup-water benchmark; EPC recycle balance unconfirmed');
  put('loadFactor',.7,.6,.8,'fraction','Planning daily load factor (average ÷ peak); EPC duty cycle unconfirmed');
  put('powerFactor',MARGA_15TPD?.power?.powerFactor ?? .95,.9,.98,'fraction','Model 8.5 Marga workbook power factor 0.95; DISCOM minimum and correction equipment unconfirmed');
  // Provisional kWh/kg for connection sizing; overwritten after deliveryMode / interimDays are known.
  {
    const P=MARGA_15TPD.power, mode=I.deliveryMode==='cascade'?'cascade':'pipeline';
    const kwh=P.processKwhPerKg+(mode==='cascade'?P.cascadeCompressionKwhPerKg:P.pipelineCompressionKwhPerKg);
    put('kwhPerKg',kwh,P.processKwhPerKg+P.pipelineCompressionKwhPerKg,P.processKwhPerKg+P.cascadeCompressionKwhPerKg,'kWh/kg',`Model 8.5: ${P.processKwhPerKg} process + ${mode==='cascade'?P.cascadeCompressionKwhPerKg:P.pipelineCompressionKwhPerKg} final compression kWh/kg (workbook); billed ÷ PF × ₹${P.tariffInrPerKvah}/kVAh`);
  }
  put('compressionKwhKg',0,0,.05,'kWh/kg','Off-site booster beyond the plant boundary only; plant compression is already in the load model');
  const load=processLoad(I);
  put('waterPriceM3',8,3,25,'INR/m3','Water treatment, handling and maintenance planning cost; pumping electricity is in the power load; not a supplier quote');
  const plantState=/telangana/i.test(live.place?.state||'')?'Telangana':/andhra/i.test(live.place?.state||'')?'Andhra Pradesh':'';
  I.plantState={Telangana:'TG','Andhra Pradesh':'AP'}[plantState]||'';
  // Contract demand = 130×TPD (full raw); above 1,500 kVA → 33 kV supply and tariffs.
  const ck=contractedKva(I.tpd);
  const demandKva=I.contractedKva>0?I.contractedKva:ck.kva;
  const supplyKv=ck.kv;
  // Model 9.0: nearest ≥33 kV from static catalog (road = straight × 1.35).
  const catalogLead=pinLL?nearest33kvSubstation(pinLL,{maxKm:15}):null;
  const catalogRows=(catalogLead?[catalogLead]:[]).concat(
    (live.substationsCatalog||[]).filter(x=>x!==catalogLead)
  );
  const candidates=powerCandidates({...live,substationsCatalog:catalogRows});
  const options=connectionOptions(candidates,demandKva,plantState);
  let option=options.selected;
  // Prefer catalog ≥33 kV lead when connectionOptions found nothing closer.
  if(!option&&catalogLead){
    const synth={d:catalogLead.straightKm,roadKm:catalogLead.roadKm,name:catalogLead.name,kind:'substation',
      voltage_kv:catalogLead.voltageKv,voltages_kv:catalogLead.voltages_kv,source:catalogLead.source,
      offeredKv:[catalogLead.voltageKv].filter(v=>v>=33),connectionVoltageKv:33,assetType:'substation',
      evidence:{value:0.75,label:'Catalog ≥33 kV substation'}};
    const fromCat=connectionOptions({eligible:[synth],crossBorder:[],unknownVoltage:[],excluded:[]},demandKva,plantState);
    option=fromCat.selected;
    if(option) Object.assign(options,fromCat);
  }
  const industry=(live.osm?.industries||[]).filter(x=>Number.isFinite(x.d)&&x.d<=12).sort((a,b)=>a.d-b.d)[0];
  const Ckv=CONNECTION_COSTS[33]||CONNECTION_COSTS[supplyKv]||CONNECTION_COSTS[11];
  const cost33=connectionCost33kv(catalogLead?.roadKm??option?.routeKm);
  const fallbackFixed=Ckv.substationBayLakh[0]+Ckv.consumerFixedLakh+demandKva*Ckv.consumerPerKvaLakh+CONNECTION_COSTS.depositPerKvaInr[0]*demandKva/1e5;
  if(option||catalogLead){
    const road=option?.routeKm??catalogLead.roadKm;
    const straight=option?.straightKm??catalogLead.straightKm;
    const kv=option?.kv||33;
    const K=CONNECTION_COSTS[kv]||Ckv;
    put('connectionKm',road,Math.max(.1,straight),road*1.7,'km',`${option?.name||catalogLead.name}: ≥33 kV substation, straight ${round(straight)} km × ${CONNECTION_COSTS.routeFactor} road allowance; unsurveyed`,option?.sourceUrl||catalogLead?.source||'substations_ap_tg','Medium');
    put('lineLakhKm',K.overheadLakhKm[0],K.overheadLakhKm[1],K.overheadLakhKm[2],'lakh INR/km',`33 kV overhead-line planning allowance${K.status==='unverified'?' (unverified)':''}; ${K.source||'not a DISCOM estimate'}`,'power');
    put('powerFixedLakh',option?.fixedLakh??(cost33.bayLakh+fallbackFixed-Ckv.substationBayLakh[0]),cost33.bayLakh*.7,(option?.highLakh-option?.lineLakh)||cost33.bayLakh*2,'lakh INR','Bay charges (input, unverified) + consumer substation sized to kVA + deposit allowance; reinforcement excluded');
  } else {
    // Planning fallback for economics; Site-score power part stays "Power unknown" (no ≥33 kV within 15 km).
    put('connectionKm',5,.5,15,'km',industry?`Power unknown (≥33 kV): 5 km budget scenario at 33 kV (${Math.round(demandKva)} kVA). Nearby industry is a research lead only`:`Power unknown: unmapped ≥33 kV within 15 km road; 5 km planning scenario at 33 kV`);
    put('lineLakhKm',Ckv.overheadLakhKm[0],Ckv.overheadLakhKm[1],Ckv.overheadLakhKm[2],'lakh INR/km',`33 kV overhead planning allowance (unverified); not a DISCOM estimate`,'power');
    put('powerFixedLakh',fallbackFixed,fallbackFixed*.7,fallbackFixed*2.2,'lakh INR','Bay + consumer SS planning allowance; voltage and route unconfirmed — Power unknown');
  }
  const tariff=tariffFor(plantState,option?.kv||supplyKv);
  if(tariff?.energy!=null){
    const perKvah=tariff.energy+(tariff.todAdjust||0),annualKwh=load.kwhDay*I.days,customer=tariff.customerChargeMonth&&annualKwh>0?tariff.customerChargeMonth*12/annualKwh:0;
    const effective=perKvah/(tariff.unit==='kVAh'?I.powerFactor:1)+customer;
    put('tariff',effective,effective*.97,effective+.3,'INR/kWh',`${tariff.state} ${tariff.category} ${tariff.kv} kV: ₹${tariff.energy}/${tariff.unit}${tariff.todAdjust?` + ₹${tariff.todAdjust.toFixed(2)} flat-24-hour time-of-day average`:''}${tariff.unit==='kVAh'?` ÷ ${I.powerFactor} power factor`:''}${customer?` + customer charge ₹${tariff.customerChargeMonth}/month`:''}. ${tariff.order}; ${tariff.effective}. ${tariff.excluded} High bound adds ₹0.30/kWh fuel adjustment`,tariff.url,'Medium');
    const floorPct=Math.round((tariff.billingDemandFloorShare??0.8)*100);
    put('demandChargeKvaMonth',tariff.demand,tariff.demand,tariff.demand*1.1,'INR/kVA/month',`${tariff.state} ${tariff.category} demand charge on billing demand (higher of recorded maximum and ${floorPct}% of contracted demand). ${tariff.order}${tariff.energyStatus==='unverified'?' Energy schedule marked unverified.':''}`,tariff.url,tariff.energyStatus==='unverified'?'Low':'Medium');
  } else {
    put('tariff',7,5.5,10,'INR/kWh',tariff?.partial?`Planning blended energy rate. ${tariff.state} ${tariff.category}: energy unverified. ${tariff.reference||''}`:plantState?`Planning blended energy rate; ${plantState} HT schedule not verified in this model`:'Planning blended energy rate; plant state unresolved');
    if(tariff?.demand!=null)put('demandChargeKvaMonth',tariff.demand,tariff.demand,tariff.demand*1.1,'INR/kVA/month',`${tariff.state} ${tariff.category} demand charge. ${tariff.order||''}`,tariff.url,'Medium');
    else put('demandChargeKvaMonth',450,250,700,'INR/kVA/month','HT demand-charge planning allowance; DISCOM tariff unconfirmed');
  }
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
  // Model 8.7: if PIL tap-off within 20 km road → pipeline injection from COD (full capacity). Cascade only when >20 km.
  const reach=GAIL_OFFTAKE.reachKm||{}, tapStraight=dist(analysis.tapoff), cgsKm=dist(analysis.cgs);
  const tapRoadRoute=live.routes?.routes?.find(r=>/tap|trunk|ipsv|gail/i.test(r.id||'')||/tap|trunk/i.test(r.label||''));
  const tapRoad=Number.isFinite(tapRoadRoute?.roadKm)?tapRoadRoute.roadKm
    :(Number.isFinite(tapStraight)?tapStraight*(PIPELINE.routeFactor?.base??1.35):null);
  const trunkOk=Number.isFinite(tapRoad)&&tapRoad<=(reach.trunk??20);
  const cgdOk=Number.isFinite(cgsKm)&&cgsKm<=(reach.cgd??40);
  if(!overrides.pipelineTarget){
    if(trunkOk)I.pipelineTarget='trunk';
    else if(cgdOk)I.pipelineTarget='cgd';
  }
  if(!overrides.deliveryMode&&(raw.deliveryMode==null||raw.deliveryMode==='cascade'||raw.deliveryMode==='interim')){
    I.deliveryMode=trunkOk?'trunk':(cgdOk?'cgd':'cascade');
  }
  I.interimDays=0;
  const pipelineTarget=I.deliveryMode==='cgd'?'cgd':I.deliveryMode==='trunk'?'trunk':I.pipelineTarget;
  const pipelineLead=pipelineTarget==='cgd'?analysis.cgs:analysis.tapoff;
  I.injectionPointStatusTrunk=normaliseInjectionStatus(featureStatus(analysis.tapoff));
  I.injectionPointStatusCgd=normaliseInjectionStatus(featureStatus(analysis.cgs));
  I.injectionPointStatus=normaliseInjectionStatus(featureStatus(pipelineLead));
  I.tapRoadKm=tapRoad;
  // Compression kWh after deliveryMode is known (no interim blend).
  if(!overrides.kwhPerKg&&MARGA_15TPD?.power){
    const P=MARGA_15TPD.power;
    const mode=I.deliveryMode==='cascade'?'cascade':'pipeline';
    const kwh=P.processKwhPerKg+(mode==='cascade'?P.cascadeCompressionKwhPerKg:P.pipelineCompressionKwhPerKg);
    const basis=`Model 8.7: ${P.processKwhPerKg} process + ${mode==='cascade'?P.cascadeCompressionKwhPerKg:P.pipelineCompressionKwhPerKg} final compression kWh/kg; billed ÷ PF ${I.powerFactor} × tariff ₹/kVAh`;
    put('kwhPerKg',kwh,P.processKwhPerKg+P.pipelineCompressionKwhPerKg,P.processKwhPerKg+P.cascadeCompressionKwhPerKg,'kWh/kg',basis);
  }
  const gasRoute=live.routes?.routes?.find(r=>r.id==='gas-cng');
  // Many outlets share the output; the nearest station alone cannot absorb a plant's daily production.
  const detour=detourFactor(gasRoute?.roadKm,dist(analysis.cng),{shrink:true});
  const dayKg=I.tpd*1000*I.utilisationPct/100,outlets=analysis.cascadeOutlets||[];
  const regionalRoad=!outlets.length&&!trunkOk&&!cgdOk?regionalCascadeKm(analysis):null;
  const fallbackKm=regionalRoad?.value??gasRoute?.roadKm??(dist(analysis.cng)??dist(analysis.mother)??25)*detour;
  const shortfallMode='limit';
  // Model 8.x: share outlet absorption with nearby registered plants (operational / under construction by default).
  const cascadePlants=(analysis.cascadePlants||analysis.plants75||[]).map(p=>p.f?{id:p.f.properties.id,name:p.f.properties.name,tpd:+p.f.properties.tpd||0,status:p.f.properties.status,lon:p.f.geometry?.coordinates?.[0],lat:p.f.geometry?.coordinates?.[1]}:p).filter(p=>p&&p.id!==I.ownPlantId);
  const plantGa=analysis.ga?.code||analysis.ga?.ga_code||null;
  const cascadePlantState=live.place?.state||I.plantState||null;
  const cascadeComp=cascadePlants.length?{plants:cascadePlants,pin:analysis.pt||null,utilisation:I.utilisationPct/100,cfg:CASCADE_COMPETITION,plantGa,plantState:cascadePlantState}:null;
  const allocOpts={detour,shortfallMode,competition:cascadeComp,ownPlantId:I.ownPlantId||'',plantGa,plantState:cascadePlantState,excludeIneligible:GAIL_SYNCHRO_CGD.excludeIneligible===true};
  const alloc=outlets.length?cascadeAllocation(outlets,dayKg,allocOpts):null,allocLow=outlets.length?cascadeAllocation(outlets,dayKg,{...allocOpts,absorption:'high'}):null,allocHigh=outlets.length?cascadeAllocation(outlets,dayKg,{...allocOpts,absorption:'low'}):null;
  const road=alloc?.weightedKm??fallbackKm;
  const detourNote=gasRoute?.roadKm?'(short routed trips shrink toward 1.35 so one near station does not set far outlets)':'detour / default 1.35';
  const compNote=alloc?.competitorsConsidered?`; ${alloc.competitorsConsidered} competing plant(s) share outlet absorption (${CASCADE_COMPETITION.split})`:'';
  const roadLow=Math.max(.1,allocLow?.weightedKm??regionalRoad?.low??road/1.35);
  const roadHigh=Math.max(road,allocHigh?.weightedKm??regionalRoad?.high??road*1.5);
  const roadBasis=alloc
    ? `Volume-weighted one-way road distance to ${alloc.outletsUsed} nearest operational outlets at ${OUTLET_ABSORPTION_KG_DAY.cng.base.toLocaleString('en-IN')} kg/day per CNG station and ${OUTLET_ABSORPTION_KG_DAY.mother.base.toLocaleString('en-IN')} kg/day per mother station (range ${OUTLET_ABSORPTION_KG_DAY.cng.low}–${OUTLET_ABSORPTION_KG_DAY.cng.high}; BGL FY25 context ${CASCADE_COMPETITION.absorptionNoteKgDay} kg/day); straight line × ${detour.toFixed(2)} ${detourNote}${compNote}${alloc.shortfallKgDay>0?`; ${Math.round(alloc.shortfallPct)}% of output has no outlet within ${alloc.maxKm} km`:''}. Model 9.0 cascade fleet replaces 1.5+0.08×km hire. Buyer acceptance unconfirmed`
    : regionalRoad
      ? `${regionalRoad.source}. No cascade outlet list or injection point is in reach; buyer acceptance unconfirmed.`
      : 'Nearest operational CNG/mother straight-line × 1.35; no outlet list available; buyer acceptance unconfirmed';
  put('roadKm',Math.max(.1,road),roadLow,roadHigh,'km',roadBasis,regionalRoad?.source||(outlets.length?'Network dataset':'assumptions'));
  if(regionalRoad&&!overrides.roadKm)Object.assign(records.roadKm,{step:'estimate',estimated:true,fetchedAt:regionalRoad.fetchedAt});
  // Credit transport pay per outlet distance band; mean-distance slab is a labelled comparison only.
  I.cascadeTransportPayKg=alloc&&!overrides.roadKm?round(alloc.transportPayKg):null;
  I.cascadeMeanSlabPayKg=alloc?.meanSlabPayKg!=null?round(alloc.meanSlabPayKg):null;
  // Model 9.0 cascade logistics (fleet / cascades / GAIL slabs) — editable priors stay unverified until quoted.
  const cascadeStations=(outlets||[]).map(o=>({
    name:o.name,operator:o.operator,ga:o.ga,lat:o.lat,lon:o.lon,type:o.type,
    straightKm:o.d,roadKm:Number.isFinite(o.roadKm)?o.roadKm:o.d*detour,
    absorptionKgDay:o.absorptionKgDay,kgDay:o.kgDay||o.absorptionKgDay,
  }));
  I.cascadeStations=cascadeStations;
  const C90=cascadeStations.length?cascadeLogistics({
    stations:cascadeStations,dayKg,
    opts:{operatingDays:I.days||330,detour},
  }):null;
  const P90=CASCADE_PRIORS_90;
  put('cascadePayloadKg',P90.usableKgTypeI.value,400,P90.usableKgTypeI.value*1.2,'kg/trip',`Model 9.0: usable kg per 4,500 WL Type I cascade (${P90.usableKgTypeI.source}). Status ${P90.usableKgTypeI.status}`);
  put('cascadeCycleHours',2*I.roadKm/P90.speedKmh.value+P90.swapHours.value+P90.fillBufferHours.value,2*I.roadKm/40+0.75,2*I.roadKm/25+2,'hours',`Model 9.0: 2×km/${P90.speedKmh.value} km/h + swap ${P90.swapHours.value} h + fill buffer ${P90.fillBufferHours.value} h`);
  put('truckKmRate',P90.dieselInrPerL.value/P90.kmPerLitre.value+P90.tollsInrPerKm.value,8,25,'INR/km',`Model 9.0 diesel ₹${P90.dieselInrPerL.value}/L ÷ ${P90.kmPerLitre.value} km/L + tolls ₹${P90.tollsInrPerKm.value}/km (${P90.dieselInrPerL.status})`);
  put('tripFixedCost',0,0,0,'INR/trip','Model 9.0: trip fixed cost folded into fleet capital recovery, drivers and panel');
  const vehicles=C90?.fleet?.trucks??1;
  put('cascadeAnnualCost',C90?Math.round(C90.cost.annualInr):(vehicles*14e5),0,0,'INR/year',C90
    ? `Model 9.0 cascade: ${C90.fleet.trucks} trucks + ${C90.fleet.cascades} cascades + ${C90.fleet.drivers} drivers; capital recovery ${P90.capitalRecovery.value}; gross ₹${C90.cost.grossInrPerKg!=null?C90.cost.grossInrPerKg.toFixed(2):'—'}/kg before GAIL payments (${P90.capitalRecovery.status})`
    : 'No cascade stations within 100 km');
  I.cascadeLogistics=C90?{
    version:'9.3.1',grossInrPerKg:C90.cost.grossInrPerKg,netInrPerKg:C90.cost.netInrPerKg,
    gailPayInrPerKg:C90.cost.gailPayInrPerKg,annualInr:C90.cost.annualInr,capexCr:C90.cost.capexCr,
    trucks:C90.fleet.trucks,cascades:C90.fleet.cascades,drivers:C90.fleet.drivers,
    stationsUsed:C90.alloc.stationsUsed,placeableShare:C90.placeableShare,absorbsAll:C90.absorbsAll,
    weightedRoadKm:C90.alloc.weightedRoadKm,rows:C90.alloc.rows.slice(0,25),lines:C90.cost.lines,
    gailPayNote:C90.cost.gailPayNote,priors:P90,
  }:null;
  I.cascadeLogisticsGrossKg=C90?.cost?.grossInrPerKg??null;
  I.cascadeLogisticsNetKg=C90?.cost?.netInrPerKg??null;
  const ladderRaw=outlets.length?cascadeRadiusLadder(outlets,dayKg,allocOpts):null;
  const ladder=ladderRaw?.map(row=>{
    const sub=cascadeStations.length?cascadeLogistics({
      stations:cascadeStations.filter(s=>(s.roadKm??s.straightKm*detour)<=row.radiusKm),
      dayKg,opts:{operatingDays:I.days||330,detour,maxOneWayKm:row.radiusKm},
    }):null;
    return {...row,grossHaulKg:sub?.cost?.grossInrPerKg!=null?round(sub.cost.grossInrPerKg):null};
  })||null;
  I.cascadePlan=alloc?{outletsUsed:alloc.outletsUsed,outletsNeeded:alloc.outletsNeeded,weightedKm:alloc.weightedKm,weightedKmNoCompetition:alloc.weightedKmNoCompetition,nearestKm:alloc.nearestKm,farthestKm:alloc.farthestKm,shortfallPct:alloc.shortfallPct,freeCapacityKgDay:alloc.freeCapacityKgDay,competitorsConsidered:alloc.competitorsConsidered,detour,detourRouted:Number.isFinite(gasRoute?.roadKm)&&dist(analysis.cng)>0.5,detourShrink:true,transportPayKg:alloc.transportPayKg,meanSlabPayKg:alloc.meanSlabPayKg,bands:alloc.bands,perOutletPay:true,crossStateOutlets:alloc.crossStateOutlets||0,ineligibleSkipped:alloc.ineligibleSkipped||0,concentration:alloc.concentration||null,vehicles,trips:C90?.alloc?.rows?.reduce((s,r)=>s+r.trips,0)??null,rows:alloc.rows.slice(0,25),ladder,model90:I.cascadeLogistics}:null;
  const pipeOpts={trunk:pipelineOption('trunk',dist(analysis.tapoff)),cgd:pipelineOption('cgd',dist(analysis.cgs))},PO=pipeOpts[pipelineTarget];
  I.pipelineOptions=pipeOpts;
  put('pipelineKm',PO.km,PO.kmLow,PO.kmHigh,'km',`${PO.label[0].toUpperCase()+PO.label.slice(1)}${PO.straightKm==null?' unavailable; 25 km fallback':` ${PO.straightKm.toFixed(1)} km straight`} × ${PIPELINE.routeFactor.base} route factor (${PIPELINE.routeFactor.low}–${PIPELINE.routeFactor.high}); operator route, pressure and eligibility unconfirmed`,PO.straightKm==null?'assumptions':'Network dataset');
  put('pipelineRateLakhKm',PO.rateLakhKm,PO.rateLow,PO.rateHigh,'lakh INR/km',`${pipelineTarget==='trunk'?'High-pressure steel spur to a trunk tap-off':'Steel spur to the CGD network'}: ₹${OFFTAKE_COSTING_81.steelSpurCrPerKm} Cr/km steel planning norm (GOBARdhan / Marga Excel); diameter, crossings and ROW unverified`);
  put('injectionSkidLakh',PO.skidLakh,PO.skidLow,PO.skidHigh,'lakh INR',pipelineTarget==='trunk'?`Tap-off / hot-tap and valve works, metering, GC, moisture/H₂S, odorisation: Marga Excel prior ₹${OFFTAKE_COSTING_81.injectionSkidCr} Cr`:`CGD tie-in, metering, gas-quality analysers and odorisation: Marga Excel prior ₹${OFFTAKE_COSTING_81.injectionSkidCr} Cr`);
  const injOm=OFFTAKE_COSTING_81.injectionOmInrPerKg;
  put('pipelineAnnualLakh',(I.pipelineKm*I.pipelineRateLakhKm+I.injectionSkidLakh)*.02+injOm*dayKg*I.days/1e5,3,40,'lakh INR/year',`2% of planning pipeline capital plus ₹${injOm}/kg injection O&M / network fee placeholder (Marga Excel)`);
  // Model 8.7: one lead-time band removed; injection from COD when tap ≤20 km road.
  put('pipelineLeadMonths',0,0,0,'months',trunkOk
    ? `Model 8.7: PIL tap-off ${Number.isFinite(tapRoad)?tapRoad.toFixed(1)+' km road':''} ≤ ${reach.trunk??20} km — pipeline injection from COD (full capacity); no interim cascade`
    : 'Model 8.7: tap-off beyond 20 km road — cascade basis; no pipeline lead scored');
  put('pipelineReadyYear',PIPELINE_PRIORS_90.readyYear.value,1,5,'project year',`Model 9.0: ${PIPELINE_PRIORS_90.readyYear.source}. Status ${PIPELINE_PRIORS_90.readyYear.status}`);
  const capex=plantCapexPrior(I);
  put('plantCapexCr',capex.value,capex.low,capex.high,'crore INR',`${I.tpd} TPD × ₹${round(capex.crPerTpd)} crore/TPD (Model 8.7 EPC 5.3 cr/TPD linear; machinery inside EPC). ${capex.basis}; range ×${CAPEX_CR_PER_TPD.low}–×${CAPEX_CR_PER_TPD.high}. No vendor quotation`,'assumptions','Medium');
  {
    const M=FLOOD_MITIGATION, mitCr=(M.platformRaiseM*M.plantFootprintAcres*M.fillLakhPerAcreMetre)/100;
    put('floodMitigationCapexCr',mitCr,mitCr*0.5,mitCr*2,'crore INR',`Flood platform raise ${M.platformRaiseM} m × ${M.plantFootprintAcres} acres × ₹${M.fillLakhPerAcreMetre} lakh/acre-m (library flood_mitigation); applied only when flood mitigation is selected`);
  }
  put('machineryCapexCr',I.plantCapexCr*MACHINERY_SHARE.value,I.plantCapexCr*MACHINERY_SHARE.low,I.plantCapexCr*MACHINERY_SHARE.high,'crore INR',`${MACHINERY_SHARE.value*100}% of plant EPC as aggregation/manure machinery share for central assistance (machinery is inside EPC); replace with the EPC machinery schedule`);
  {const PC=PROJECT_COST,R=PROJECT_COST_RANGE;
   put('plantLandAcres',I.tpd*PC.landAcresPerTpd,I.tpd*PC.landAcresPerTpd*R.low,I.tpd*PC.landAcresPerTpd*R.high,'acres',`${PC.landAcresPerTpd} acres per TPD (land-use checks only; value excluded from capex)`);
   // Model 8.7: land value removed everywhere from costs (manual override ignored).
   delete overrides.landLakhPerAcre; delete overrides.landCapexCr;
   put('landLakhPerAcre',0,0,0,'lakh INR/acre','Model 8.7: land value removed from capex, Site works, banner and score');
   I.landValueAssessment={value:0,base:0,factor:1,match:'excluded',step:'excluded',source:'Model 8.7: land value removed'};
   if(records.landLakhPerAcre)Object.assign(records.landLakhPerAcre,{step:'excluded',estimated:false,label:'excluded (Model 8.7)'});
   put('landCapexCr',0,0,0,'crore INR','Model 8.7: land cost excluded from project capital');
   I.landCapexCr=0; I.landLakhPerAcre=0;
   const base=I.plantCapexCr,misc=I.plantCapexCr*PC.preopMiscPctEpc/100,fee=(base+misc)*I.debtSharePct/100*PC.loanProcessingPctDebt/100,pre=misc+fee;
   put('preopCr',pre,pre*R.low,pre*R.high,'crore INR',`Pre-operative, engineering, commissioning and contingency ${PC.preopMiscPctEpc}% of EPC plus loan processing ${PC.loanProcessingPctDebt}% of debt; interest during construction is added to capital recovery`);}
  {const base=I.plantCapexCr;put('availableEquityCr',base*AVAILABLE_EQUITY.value,base*AVAILABLE_EQUITY.low,base*AVAILABLE_EQUITY.high,'crore INR',`Planning prior: ${Math.round(AVAILABLE_EQUITY.value*100)}% of plant EPC (land excluded). Replace with actual promoter equity`);}
  put('workingCapitalCr',I.tpd*.15,I.tpd*.08,I.tpd*.3,'crore INR','Working-capital planning allowance');
  {
    const S=tpdScale(I.tpd), L=S.labourLakhYr;
    put('labourLakhYr',L,L*OPEX_RANGE.low,L*OPEX_RANGE.high,'lakh INR/year',`Model 8.5 Marga: staff = ${S.staff} (30 + 2×TPD) at Rs ${OPEX.lakhPerHead} lakh each; feedstock collection is in the feedstock cost`);
    const M=I.plantCapexCr*OPEX.maintenancePctCapex;
    put('maintenanceLakhYr',M,M*OPEX_RANGE.low,M*OPEX_RANGE.high,'lakh INR/year',`Model 8.5: repairs ${OPEX.maintenancePctCapex}% of EPC/civil capital per year`);
    const chemKg=OPEX.chemicalsInrPerKg ?? MARGA_15TPD.opex.chemicalsInrPerKg;
    const chemLakh=I.tpd*1000*I.utilisationPct/100*I.days*chemKg/1e5;
    const projectExLand=I.plantCapexCr+(I.preopCr||0)+(I.deliveryMode==='cascade'?S.cascadeCapexCr:0);
    const ins=projectExLand*0.0035*100; // 0.35% of ₹ Cr → lakh
    const adminLakh=S.adminCrYr*100;
    const O=chemLakh+ins+adminLakh;
    put('otherOpexLakhYr',O,O*OPEX_RANGE.low,O*OPEX_RANGE.high,'lakh INR/year',`Model 8.5: chemicals Rs ${chemKg}/kg (₹${round(chemLakh)} lakh) + insurance 0.35% of project cost ex-land (₹${round(ins)} lakh) + admin ₹${S.adminCrYr} cr/yr (0.5 + 0.03×TPD)`);
    I.cascadeFillCapexCr=S.cascadeCapexCr;
    I.contractedKva=S.contractedKva;
    I.supplyKv=S.supplyKv;
    I.contractedKvaRaw=S.contractedKvaRaw;
  }
  {
    const R=FOM_MARKET.radiusKm,c25=live.land?.byRadius?.[25]?.[40],c50=live.land?.byRadius?.[50]?.[40],circle=Math.PI*R*R*247.10538;
    const km2=Number.isFinite(c25)&&Number.isFinite(c50)?c25+(c50-c25)*(R*R-625)/(2500-625):Number.isFinite(c25)?c25*R*R/625:null;
    if(km2!=null)put('fomAgriAcres',km2*247.10538,km2*247.10538*.7,km2*247.10538*1.3,'acres',`Satellite cropland within ${R} km, interpolated between the 25 and 50 km rings`);
    else put('fomAgriAcres',circle*FOM_CROPLAND_PRIOR.value,circle*FOM_CROPLAND_PRIOR.low,circle*FOM_CROPLAND_PRIOR.high,'acres',`Planning prior: ${Math.round(FOM_CROPLAND_PRIOR.value*100)}% of the ${R} km circle in cropland (land cover unavailable)`);
  }
  const gotArea=landAreaAt(live.land?.byRadius,I.radius);
  const area=gotArea?.area;
  const acct=landAccount(area,I.radius,(+I.conv?.[40]||0)/100,gotArea);
  const potential=acct?acct.interestedAcres.base:area?Object.entries(I.conv).reduce((s,[cls,pct])=>s+(area[cls]||0)*247.10538*pct/100,0):Math.PI*I.radius**2*247.10538*.005;
  const landLow=acct?acct.interestedAcres.low:potential*(area?.5:.2),landHigh=acct?acct.interestedAcres.high:potential*(area?1.3:3);
  // Mapped goshalas and dairy farms inside the supply radius give an estimated cow-dung supply (planning priors, never a contract).
  const lvx=live.livestock?.sites?livestockSupply(live.livestock.sites,I.radius):null,dungAuto=!!lvx&&lvx.count>0;
  for(const f of FEEDSTOCKS) {
    put(`feedstockRates.${f.id}.price`,f.price_inr_per_t,f.price_inr_per_t*.7,f.price_inr_per_t*1.5,'INR/t','Feedstock library planning benchmark');
    put(`feedstockRates.${f.id}.haul`,4,2,7,'INR/t-km','Feedstock road-haul planning allowance');
    put(`feedstockRates.${f.id}.km`,I.radius*.65,I.radius*.3,I.radius,'km','Area catchment planning distance');
    // No mill-specific surplus is invented: zero scenario means unproven supply for non-Napier.
    if(f.id==='cattle_dung'&&dungAuto){put('supply.cattle_dung.annualT',lvx.annualT.base,lvx.annualT.low,lvx.annualT.high,'t/year',`${lvx.count} mapped goshala, dairy and cattle sites within ${I.radius} km: herd × dung per head × collectable share × share the owner would supply. OSM has no herd size, so these are planning priors and a floor (unmapped sites add to it)`,'osm');continue;}
    put(`supply.${f.id}.annualT`,f.id==='napier'?potential*I.napierYield:0,f.id==='napier'?landLow*45:0,f.id==='napier'?landHigh*125:0,'t/year',f.id==='napier'?'Potential convertible acres × estimated Napier yield; not contracted':'Unquantified: no surplus evidence. Not counted as available; the score treats it as unresolved, not as zero',area?'land':'assumptions');
  }
  const validHit=hit&&Date.now()-Date.parse(hit.searched_at)<7*864e5;
  const si=validHit?hit.result?.score_inputs:null;
  const sourceMatch=si&&(hit.sources||[]).some(s=>s.url===si.source)&&Date.now()-Date.parse(si.data_date)<3*365*864e5&&si.locality&&String(si.locality).toLowerCase().includes(String(live.place?.district||'__unknown').toLowerCase());
  const procBase={pt:analysis.pt,weather,irrigationMm:irrMm,predictGroundwater:groundwaterEstimate,competition:sourceMatch?si.competing_cash_crops:'unknown'};
  // District bovine density from the Livestock Census snapshot, when the district has both head count and area.
  const census=live.livestockCensus,censusDensity=census&&Number.isFinite(census.dairyDensityPerKm2)&&census.dairyDensityPerKm2>0?census.dairyDensityPerKm2:null;
  if(censusDensity!=null)put('dairyDensityPerKm2',censusDensity,censusDensity*.8,censusDensity*1.2,'bovines/km²',`Livestock Census ${census.censusYear||'2019'}, ${census.district} district: ${Math.round(census.totalBovines).toLocaleString('en-IN')} bovines over ${Math.round(census.areaKm2).toLocaleString('en-IN')} km² (district average, not the catchment); switching × clamp(1 − density/${DAIRY_FODDER.densityZeroPerKm2}, ${DAIRY_FODDER.minFactor}, 1)`,census.source||'https://data.gov.in/','Medium');
  else put('dairyDensityPerKm2',0,0,DAIRY_FODDER.densityZeroPerKm2,'bovines/km²',`Not entered: Napier switching unchanged. Enter the Livestock Census 2019 district bovine density; switching × clamp(1 − density/${DAIRY_FODDER.densityZeroPerKm2}, ${DAIRY_FODDER.minFactor}, 1)`);
  // Model 8.9: own-project IDs default to Harivi; pin toggles persist on I.ownProjectExtraIds / ownProjectIncludeIds.
  if(!Array.isArray(I.ownProjectIds))I.ownProjectIds=[...(OWN_PROJECT_IDS||[])];
  const registryLoaded=Array.isArray(analysis.cascadePlants)||Array.isArray(analysis.plants75);
  const rivals=competitorPlants(analysis,I.ownPlantId,COMPETITION_RADIUS_KM);
  const manualComp=overrides.competingSupplyPct===true||(!I.estimationVersion&&+raw.competingSupplyPct>0);
  // Usable Napier supply in the 25 km catchment with competition zeroed (same figure the cover uses before allocation).
  const grossByFeed=Object.fromEntries(FEEDSTOCKS.map(f=>[f.id,overrides[`supply.${f.id}.annualT`]===true||I.evidence.feedstock===true?+I.supply[f.id]?.annualT||0:null]));
  if(dungAuto&&grossByFeed.cattle_dung==null)grossByFeed.cattle_dung=lvx.annualT.base;
  const usableAt25=I.mix.napier>0?procurementPlan({...I,radius:25,competingByFeed:{...I.competingByFeed,napier:0},manualOverrides:{...overrides}},live,procBase).selected.totalAvailableT*I.safetyFactor:0;
  if(I.mix.napier>0&&!(overrides['supply.napier.annualT']===true))grossByFeed.napier=usableAt25;
  const competition=feedCompetition(I,analysis.pt,rivals,grossByFeed);
  const autos=Object.values(competition.byFeed).map(x=>x.autoPct).filter(Number.isFinite),maxAuto=autos.length?Math.max(...autos):0;
  put('competingSupplyPct',maxAuto,maxAuto*.5,Math.min(COMPETITION.maxCompetitionPct,maxAuto*1.5),'%',`Model 8.9: registered CBG plants within ${COMPETITION_RADIUS_KM} km; Napier demand = TPD × ratio × days × status × feed-overlap × (1−km/100), ÷ usable 25 km supply. Own projects (${[...ownProjectSet(I)].join(', ')||'none'}) not counted. Capped at ${COMPETITION.maxCompetitionPct}%.`,'https://gobardhan.gov.in/');
  const userPct=manualComp||overrides.competingSupplyPct===true?I.competingSupplyPct:0;
  I.competingByFeed=Object.fromEntries(Object.entries(competition.byFeed).filter(([,x])=>x.autoPct!=null).map(([id,x])=>[id,round(Math.max(userPct,x.autoPct))]));
  // When the registry is loaded, competingSupplyPct is always known (even if 0).
  if(registryLoaded&&I.competingByFeed.napier==null&&I.mix.napier>0)I.competingByFeed.napier=round(Math.max(userPct,maxAuto));
  Object.assign(competition,{userPct,applied:I.competingByFeed,registryLoaded,usableSupplyT:usableAt25,ownProjectIds:[...ownProjectSet(I)]});
  const procurement=procurementPlan(I,live,procBase);
  const digestate=digestateMassBalance(I,live);
  const lfom=I.mix.napier>0?digestate:null;
  I.digestateRecycledM3Day=digestate?.recycledM3Day ?? 0;
  I.digestateMassBalance=digestate;
  const P=procurement.selected;
  if(!I.manualOverrides?.['supply.napier.monthlyWeights']){const peak=Math.max(1,...procurement.monthlyMm);I.supply.napier.monthlyWeights=procurement.monthlyMm.map(mm=>1-.35*(1-P.averageWater)*mm/peak);}
  put('napierYield',P.yieldT,Math.max(30,P.yieldT*.65),Math.min(180,P.yieldT*1.2),'t/acre/year','Catchment water/soil reliability-adjusted Napier yield');
  const autoPrice=Math.max(0,P.deliveredPerT-P.haulPerT);
  put('feedstockRates.napier.price',autoPrice,autoPrice*.7,autoPrice*1.5,'INR/t','Mill price Rs 1,100/t delivered within 15 to 20 km less haul (user, library napier_mill_price); shortfall carries explicit external-supply allowance');
  put('feedstockRates.napier.haul',2*I.farmTruckKmRate/Math.max(1,I.farmPayloadT),6,18,'INR/t-km','Two-way vehicle rate / usable fresh-biomass payload');
  put('feedstockRates.napier.km',P.averageRoadKm,P.averageRoadKm*.8,P.averageRoadKm*1.4,'km','Cost-weighted farm-to-plant route; routed where available, otherwise geodesic × 1.35');
  put('supply.napier.annualT',P.totalAvailableT*I.safetyFactor/Math.max(.01,1-competingPct(I,'napier')/100),P.totalAvailableT*I.safetyFactor*.6,P.totalAvailableT*I.safetyFactor*1.3,'t/year','Water- and switching-adjusted catchment supply before reserve; no owner availability asserted',area?'land':'assumptions');
  {const ownAcre=ownFarmAcreCost(I,{irrigationAcreYr:irrigationFromProcurement(procurement,I),roadKm:P.averageRoadKm});
   put('farmCostAcreYr',ownAcre,ownAcre*.8,ownAcre*1.3,'INR/acre/year','Own-leased acre: lease + establishment + manure + labour + misc + irrigation, plus harvest, loading, storage and haul per tonne at the catchment yield; no farmer margin (Napier operating book)');}
  I.procurementSummary={annualNapierCost:P.annualCost,score:P.score,coverage:P.coverage,shortfallT:P.shortfallT,deliveredPerT:P.deliveredPerT,averageRoadKm:P.averageRoadKm,volumeTpd:P.volumeTpd,downsideTpd:P.downsideTpd,landObserved:P.observed};
  const inventory=supplyPlan(I),dailyIntake=inventory.feeds.reduce((sum,f)=>sum+f.purchaseT,0)/I.days;
  const inventoryDays=dailyIntake>0?inventory.openingStockT/dailyIntake:0;
  put('seasonalBufferDays',Math.max(30,Math.ceil(inventoryDays)),Math.max(30,Math.ceil(inventoryDays*.8)),Math.min(365,Math.max(45,Math.ceil(inventoryDays*1.3))),'operating days','Seasonal opening stock / nameplate daily intake, with a 30-day working-stock minimum');
  I.inventorySummary={openingStockT:inventory.openingStockT,peakStockT:inventory.peakStockT,annualShortfallT:inventory.annualShortfallT,stockDays:inventoryDays};
  const powerAssessment=assessPower(I,{option,options,industry,candidates,catalogLead});
  const napierFraction=I.napierShare/100;
  // Unquantified non-Napier supply is unresolved (0–1 band), never scored as zero or as available.
  const others=FEEDSTOCKS.filter(f=>f.id!=='napier'&&(I.mix[f.id]||0)>0).map(f=>{
    const share=I.mix[f.id]/100,manualQ=overrides[`supply.${f.id}.annualT`]===true||I.evidence.feedstock===true,auto=!manualQ&&f.id==='cattle_dung'&&dungAuto,quantified=manualQ||auto;
    const required=I.tpd*share*f.t_per_tpd_cbg*I.days/(1-(f.storage_loss_pct||0)/100),available=(+I.supply[f.id]?.annualT||0)*(1-competingPct(I,f.id)/100)/I.safetyFactor;
    const cov=a=>a/Math.max(1,required);
    // Auto dung: the band comes from the low and high herd, collectable and supplied-share priors, with the same competition and reserve.
    const covLow=auto?cov(lvx.annualT.low*(1-competingPct(I,f.id)/100)/I.safetyFactor):null,covHigh=auto?cov(lvx.annualT.high*(1-competingPct(I,f.id)/100)/I.safetyFactor):null;
    return {id:f.id,name:f.name,share,quantified,auto,coverage:quantified?cov(available):null,coverageLow:covLow,coverageHigh:covHigh};
  });
  const otherFeedScore=others.reduce((s,o)=>s+o.share*(o.quantified?clamp(o.coverage):.5),0);
  const unresolvedShare=others.filter(o=>!o.quantified).reduce((s,o)=>s+o.share,0);
  const otherLow=others.reduce((s,o)=>s+(o.quantified?o.share*clamp(o.auto?o.coverageLow:o.coverage*.8):0),0),otherHigh=others.reduce((s,o)=>s+(o.quantified?o.share*clamp(o.auto?o.coverageHigh:o.coverage):o.share),0);
  const feedstock={value:P.score*napierFraction+otherFeedScore,low:P.low*napierFraction+otherLow,high:P.high*napierFraction+otherHigh,napierFraction,otherFeedScore,others,unresolvedShare};
  const water=waterAssessment(G,live.gw?.category,N.waterM3Day*I.days/1e4,I);
  const modelVersion=activeModelVersion(raw.scoringModel);
  I.manualOverrides=overrides;I.estimatedFields=Object.fromEntries(Object.keys(records).map(k=>[k,true]));I.estimationVersion=modelVersion;I.planningEstimate=true;
  // Prompt B: Napier H3 grid when cells (or a precomputed grid) are attached on live.
  let napierGrid=live.napierGrid||null;
  if(!napierGrid&&I.mix.napier>0&&analysis.pt&&Array.isArray(live.napierCells)){
    napierGrid=analyseNapierGrid(analysis.pt,{...I,napierLossPct:I.napierLossPct??10,signUpCapPct:I.signUpCapPct??15},live.napierCells,analysis);
  }
  const place={...(live.place||{})};
  if(analysis.pt){place.lon=analysis.pt[0];place.lat=analysis.pt[1];}
  const partialEst={napierGrid,procurement,competition,lfom};
  const farmerEconomics=I.mix.napier>0?farmerEconomicsForZone(I,partialEst,place):null;
  const cropMix=I.mix.napier>0&&analysis.pt
    ?cropMixForPin(analysis.pt,I,{...partialEst,farmerEconomics},place,{
      napierNetPerAcre:farmerEconomics?.napierNetWeighted
        ?? farmerEconomics?.zoneNapier?.netPerAcre
        ?? null,
    })
    :null;
  const guarantee=I.mix.napier>0?buildGuarantee(I,{...partialEst},place):null;
  return {pipelineTarget,pipelineCandidate:dist(pipelineLead)!=null,feedstock,procurement,competition,lfom,digestate,napierGrid,farmerEconomics,cropMix,guarantee,inputs:I,version:modelVersion,records,groundwater:G,weather,weatherFallback:!validRain,irrigationMm:irrMm,bores,oneBore,plantWaterDemand:N.waterM3Day,
    farmIrrigationM3Year:irrMm*4.046856*needs(I).acres,potentialAcres:potential,landLow,landHigh,
    power:powerAssessment,load:processLoad(I),tariffVerified:tariff?.verified===true&&tariff?.energy!=null,tariff:tariff||null,plantState,
    water,
    livestock:lvx?{...lvx,fetched:live.livestock.fetched,timestamp:live.livestock.timestamp,partial:Object.values(live.livestock.parts||{}).some(p=>!p.ok||p.limited)}:null,
    coverage:{land:live.land?.byRadius?'live':'estimate',livestock:!!lvx,groundwater:G.n>0,power:!!option,weather:!!validRain,ai:acceptedAIEstimates(hit,Date.now(),live.place||{}).length,napierGrid:!!napierGrid?.scoreInputs?.gridLoaded},
    warnings:[!G.n&&'No usable recent monitoring wells: groundwater uses a broad prior.',!option&&'No eligible mapped 11/33 kV candidate: connection budget is a fallback scenario.',unresolvedShare>0&&`${Math.round(unresolvedShare*100)}% of gas output relies on feedstock with no quantified surplus; treated as unresolved.`,!area&&(acct?'Land-cover lookup pending/unavailable: cropland prior with the same sub-pixel and fallow allowances, counted as unresolved.':'Land-cover lookup pending/unavailable: 0.5% catchment availability scenario.'),!validRain&&'Weather lookup pending/unavailable: generic rainfall/ET₀ scenario.'].filter(Boolean)};
}

// Sensitivity uses cost-input bounds with unchanged output/mix, not probabilistic simulation.
export function costSensitivity(E) {
  const paths=['farmCostAcreYr','salesDeductionPct','creditLossPct','buyerPaymentDays','farmerPaymentDays','seasonalBufferDays','kwhPerKg','tariff','waterPerTpd','waterPriceM3','waterCapexLakh','roadKm','truckKmRate','tripFixedCost','cascadeAnnualCost','compressionKwhKg','pipelineKm','pipelineRateLakhKm','injectionSkidLakh','pipelineAnnualLakh','connectionKm','lineLakhKm','powerFixedLakh','demandChargeKvaMonth','plantCapexCr','landCapexCr','labourLakhYr','maintenanceLakhYr','otherOpexLakhYr',...FEEDSTOCKS.flatMap(f=>['price','haul','km'].map(k=>`feedstockRates.${f.id}.${k}`))];
  const scenario=side=>{const I=structuredClone(E.inputs);for(const p of paths)if(E.records[p])write(I,p,E.records[p][side]);if(I.procurementSummary){const unit=o=>(+o.feedstockRates.napier?.price||0)+(+o.feedstockRates.napier?.haul||0)*(+o.feedstockRates.napier?.km||0);I.procurementSummary.annualNapierCost*=unit(I)/Math.max(1,unit(E.inputs));}return economics(I);};
  const low=scenario('low'),high=scenario('high');return {costLow:low.costKg,costHigh:high.costKg,marginLow:high.marginKg,marginHigh:low.marginKg};
}
