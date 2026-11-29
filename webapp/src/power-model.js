// screening-6.0: consumption, mapped access and utility confirmation are separate.
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v));
const stateName=s=>/telangana/i.test(s||'')?'Telangana':/andhra/i.test(s||'')?'Andhra Pradesh':'';
export function taggedVoltages(x){return [...new Set([...(x.voltages_kv||[]),x.voltage_kv,...String(x.voltage||'').split(/[;/]/).map(v=>Number(v)/1000)].filter(v=>Number.isFinite(v)&&v>0))];}
function assetState(x){return stateName(x.state)||(/APCPDCL|APSPDCL|APEPDCL|APTRANSCO|APIIC/i.test(x.operator||x.source||'')?'Andhra Pradesh':/TG[NPS]|TS[NPS]|TGTRANSCO/i.test(x.operator||'')?'Telangana':'');}
export function powerCandidates(live={}){
 const state=stateName(live.place?.state),rows=[...(live.osm?.lines||[]),...(live.osm?.substations||[]).filter(x=>x.kind==='substation')];
 const eligible=[],crossBorder=[],unknownVoltage=[];
 for(const x of rows){if(!Number.isFinite(x.d)||x.d<0)continue;const volts=taggedVoltages(x),terminal=volts.includes(11)?11:volts.includes(33)?33:null;
 const r={...x,voltages_kv:volts,connectionVoltageKv:terminal,assetState:assetState(x),jurisdiction:state&&assetState(x)?state===assetState(x)?'same-state':'cross-border':'unverified'};
 if(!terminal){unknownVoltage.push(r);continue;}if(r.jurisdiction==='cross-border')crossBorder.push(r);else eligible.push(r);
 }const order=(a,b)=>a.d-b.d;return {state,eligible:eligible.sort(order),crossBorder:crossBorder.sort(order),unknownVoltage:unknownVoltage.sort(order)};
}
export function assessPower(I,{lead=null,industry=null,candidates={}}={}){
 const route=Math.max(0,I.connectionKm||0),capitalLakh=route*(I.lineLakhKm||0)+(I.powerFixedLakh||0),burden=capitalLakh/Math.max(1,(I.plantCapexCr||0)*100);
 const access=1/(1+route/5),affordability=clamp(1-burden/.15),voltage=I.powerConfirmed?1:lead?(lead.kind==='substation'?.65:.75):0;
 const factors=[{label:'Connection route',weight:40,value:access,basis:'1 / (1 + route km / 5); distance is a route allowance until surveyed.'},{label:'Connection capital burden',weight:35,value:affordability,basis:'1 − connection capital / (15% of EPC capital), bounded to 0–1.'},{label:'Voltage / feasibility evidence',weight:25,value:voltage,basis:I.powerConfirmed?'User-confirmed feasibility; retain sanction and quotation.':lead?'Explicit 11/33 kV tag; feeder headroom, rights and sanction remain unconfirmed.':'No eligible voltage-tagged candidate; industry presence does not prove a feeder.'}];
 const unknown=!lead&&!I.powerConfirmed,value=unknown?.5:Math.min(I.powerConfirmed?.95:.8,factors.reduce((s,f)=>s+f.value*f.weight/100,0));
 return {value,low:unknown?.05:clamp(value-.2),high:unknown?.95:clamp(value+.15),status:unknown?'unknown':I.powerConfirmed?'confirmed':'mapped',confidence:unknown?'Unresolved':I.powerConfirmed?'User confirmed':'Mapped lead only',factors:unknown?[]:factors,capitalLakh,routeKm:route,lead:lead?{name:lead.name||lead.kind||'Mapped utility',d:lead.d,voltageKv:lead.connectionVoltageKv,sourceUrl:lead.sourceUrl||null,sourceDate:lead.sourceDate||null,jurisdiction:lead.jurisdiction,kind:lead.kind||'line'}:null,industry:industry?{name:industry.name,d:industry.d}:null,crossBorder:(candidates.crossBorder||[]).slice(0,6).map(x=>({name:x.name||'Mapped utility',d:x.d,voltageKv:x.connectionVoltageKv,state:x.assetState,sourceUrl:x.sourceUrl||null})),candidateCount:candidates.eligible?.length||0,unknownVoltageCount:candidates.unknownVoltage?.length||0,note:unknown?'Power access is unresolved. A neutral midpoint and broad 5–95 planning band prevent missing map data from being treated as proof of poor electricity supply.':I.powerConfirmed?'Route, capital burden and user confirmation determine the score; confirmation alone does not award 100.':'Mapped access and connection cost are scored; physical supply capacity is not inferred.'};
}
