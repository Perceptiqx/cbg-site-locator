// Public business leads only. Counts never establish supply, buyer acceptance or power headroom.
export const INDUSTRY_VERSION=1;
export const SOURCE_IDS=['tgrac','apiic','ocmms','udyam','fssai','disclosures'];
export const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=66&&p[0]<=99&&p[1]>=5&&p[1]<=38;
export const text=v=>String(v??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,800);
const norm=v=>text(v).toLowerCase().replace(/[^a-z0-9\u0c00-\u0c7f]/g,'');
export const safeURL=u=>{try{const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password?x.href:'';}catch{return '';}};
export function field(row,...names){const entries=Object.entries(row||{});for(const n of names){const v=entries.find(([k])=>norm(k)===norm(n))?.[1];if(v!=null&&String(v).trim()!=='')return v;}return '';}
export function km(a,b){const r=Math.PI/180,dlat=(b[1]-a[1])*r,dlon=(b[0]-a[0])*r;return 12742.0176*Math.asin(Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dlon/2)**2));}
export function bounds(pt,r){const dy=r/110.57,dx=r/(111.32*Math.cos(pt[1]*Math.PI/180));return [pt[0]-dx,pt[1]-dy,pt[0]+dx,pt[1]+dy];}
export function representative(g){
 if(g?.type==='Point')return validPoint(g.coordinates)?g.coordinates:null;
 const ring=g?.type==='Polygon'?g.coordinates?.[0]:g?.type==='MultiPolygon'?g.coordinates?.[0]?.[0]:null;
 if(!ring?.length)return null;const p=ring.find(validPoint);return p||null; // Boundary vertex, explicitly labelled; not a surveyed factory entrance.
}
const PROFILES=[
 ['sugar',/sugar|jaggery|sugarcane|press.?mud/i,'Sugar processing','Press mud; cane residues','feedstock','Seasonal; bagasse may already fuel captive boilers.'],
 ['palm',/palm|oilfed|pome/i,'Oil-palm processing','POME; EFB requires separate compatibility review','feedstock','Check effluent treatment, competing use and EPC suitability.'],
 ['distillery',/distill|ethanol|brewery|breweries/i,'Distillery / brewery','Spent wash / process organics','feedstock','Existing biomethanation, treatment commitments and composition must be checked.'],
 ['feed',/feed.?mill|animal.?feed|cattle.?feed|poultry.?feed/i,'Animal-feed processing','Processing losses only; no poultry litter assumed','feedstock','A feed factory does not establish livestock manure supply.'],
 ['dairy',/dairy|milk processing|milk products|creamer|whey/i,'Dairy processing','Whey / biodegradable effluent; no dung assumed','feedstock','Processor and livestock farm are distinct facilities.'],
 ['poultry',/poultry|broiler|layer farm|hatchery|hatcheries/i,'Poultry','Litter / manure lead','feedstock','Collection method, ammonia and competing fertiliser sales matter.'],
 ['rice',/rice mill|ricemill|rice milling|paddy milling|parboil/i,'Rice milling','Husk / bran; straw is a separate farm supply chain','feedstock','Do not assume all milling residues suit the selected digester.'],
 ['food',/food|fruit|vegetable|starch|bakery|biscuit|slaughter|abattoir|meat|cold storage|seed processing/i,'Food / agro processing','Biodegradable rejects / organic effluent lead','feedstock','Separate packaging, contamination and current reuse.'],
 ['oil',/edible.?oil|oil.?mill|coconut|solvent extraction/i,'Edible-oil processing','Process residues / cake lead','feedstock','Saleable cake is not automatically available waste.'],
 ['thermal',/textile|dyeing|ceramic|glass|steel|metal|cement|paper|boiler|kiln|foundry|brick/i,'Industrial thermal user','No digestible residue assumed','buyer','Potential gas buyer / utility lead only; fuel demand and acceptance unconfirmed.'],
 ['other',/.*/,'Unclassified industry','Not identified','unknown','Verify activity, factory location and current operation.']
];
export function profile(activity,name=''){const specific=PROFILES.find(p=>p[0]!=='other'&&p[1].test(activity||''));const p=specific||PROFILES.find(p=>p[1].test(name));return {category:p[0],label:p[2],residues:p[3],role:p[4],caution:p[5],basis:specific?'Published activity / tag classification':'Name inference; activity unverified'};}
export function statusKind(s){s=text(s).toLowerCase();return /inactive|closed|cancel|rejected|expired|not operating|not working|not operational/.test(s)?'inactive':/operating|operational|working|active/.test(s)?'operating':/proposed|establish|cte|construction|pending/.test(s)?'proposed':/vacant|unallott/.test(s)?'vacant':/allott/.test(s)?'allotted':/operating|operational|active/.test(s)?'operating':'unknown';}
export function normalizeIndustry(raw,source,checkedAt=new Date().toISOString()){
 const r=raw.properties||raw.attributes||raw;
 const name=text(field(r,'name','EnterpriseName','entreprene','ALLOTED_TO','Industry Name','company_name','fbo_name','operator'));
 const activityValue=field(r,'activity','Activities','line_of_ac','Line of Activity','Industry Type','kind','type','product','business_category','nic_description');
 const activity=text(typeof activityValue==='object'?JSON.stringify(activityValue):activityValue);
 const point=representative(raw.geometry)||(validPoint(r.point)?r.point:[Number(field(r,'lon','longitude')),Number(field(r,'lat','latitude'))]);
 const at=validPoint(point)?point:null;
 if(!name||/^(null|undefined|vacant|not allotted)$/i.test(name))return null;
 const status=text(field(r,'status','operatingStatus','PLOT_STATU','status_of_','Application Status','licence_status'));
 const id=text(field(r,'id','sourceRecordId','OBJECTID_1','OGR_FID','UDYAM','registration_number','application_id','licence_number'))||raw.id||norm(name+field(r,'address','CommunicationAddress','plot_numbe','PLOT_NO'));
 const sourceDate=text(field(r,'sourceDate','record_date','UPDATED_DATETIME','MODIFIED_DATE','RegistrationDate','consent_date'))||source.sourceDate||null;
 const capacity=Number(field(r,'capacity_tpd','capacityTpd')),surplus=Number(field(r,'procurable_tpd','procurableTpd'));
 // No generic raw object is retained: identity/contact/demographic fields are deliberately excluded.
 return {id:String(id).startsWith(source.id+':')?String(id):source.id+':'+id,name,activity,address:text(field(r,'address','CommunicationAddress','Industry Address')),district:text(field(r,'district','District Name')),state:text(field(r,'state'))||source.state||'',park:text(field(r,'indus_park','IP_NAME')),plot:text(field(r,'plot_numbe','PLOT_NO')),point:at,locationPrecision:at?(text(field(r,'locationPrecision','precision'))||(raw.geometry?.type==='Point'?'source point':raw.geometry?'industrial plot boundary point':'provided coordinates')):'address only; not mapped',status,statusKind:statusKind(status),sourceId:source.id,sourceUrl:safeURL(field(r,'sourceUrl','source','source_url')||source.url),sourceDate,checkedAt:r.checkedAt||checkedAt,profile:profile(activity,name),capacityText:text(field(r,'capacityText','capacity')),capacityTpd:capacity>0?capacity:null,procurableTpd:surplus>=0&&String(field(r,'procurable_tpd','procurableTpd'))!==''?surplus:null,supplyConfirmed:field(r,'supply_confirmed')===true,evidence:[{sourceId:source.id,id:String(id),url:safeURL(source.url),date:sourceDate}],quantified:false};
}
export function dedupeIndustries(rows){
 const out=[],byId=new Map(),buckets=new Map();for(const r of rows.filter(Boolean)){const key=norm(r.name),bucket=buckets.get(key)||[];const match=byId.get(r.id)||bucket.find(x=>(x.point&&r.point&&km(x.point,r.point)<.3)||(!x.point&&!r.point&&x.address&&norm(x.address)===norm(r.address)));if(!match){const copy=structuredClone(r);out.push(copy);byId.set(r.id,copy);bucket.push(copy);buckets.set(key,bucket);continue;}for(const e of r.evidence||[])if(!match.evidence.some(x=>x.sourceId===e.sourceId&&x.id===e.id))match.evidence.push(e);if(!match.activity&&r.activity){match.activity=r.activity;match.profile=r.profile;}if(match.statusKind==='unknown'&&r.statusKind!=='unknown'){match.status=r.status;match.statusKind=r.statusKind;}}return out;
}
export function selectIndustries(rows,pt,r){return dedupeIndustries(rows).filter(x=>x.statusKind!=='vacant').map(x=>({...x,distanceKm:x.point?km(pt,x.point):null})).filter(x=>x.distanceKm==null||x.distanceKm<=r).sort((a,b)=>(a.distanceKm??1e6)-(b.distanceKm??1e6));}
export function mergeIndustryLeads(publicRows=[],osm=[]){
 return dedupeIndustries([...publicRows,...osm.map(x=>normalizeIndustry({name:x.name,activity:x.type||x.kind,geometry:{type:'Point',coordinates:x.c||x.at},id:x.id},{id:'osm',url:'https://www.openstreetmap.org/'+x.id})).filter(Boolean)]);
}
export function industrySummary(rows){const mapped=rows.filter(x=>x.point),eligible=mapped.filter(x=>!['inactive','proposed','vacant'].includes(x.statusKind));return {total:rows.length,mapped:mapped.length,addressOnly:rows.length-mapped.length,feedstockLeads:eligible.filter(x=>x.profile.role==='feedstock').length,buyerLeads:eligible.filter(x=>x.profile.role==='buyer').length,confirmedSupplyTpd:eligible.filter(x=>x.supplyConfirmed&&Number.isFinite(x.procurableTpd)).reduce((s,x)=>s+x.procurableTpd,0)};}

export function residueScenario(r){
 const cap=r.capacityText||'',n=Number(cap.replace(/,/g,'').match(/([0-9.]+)\s*(?:TCD|TPH)/i)?.[1]);
 if(!(n>0)||r.statusKind==='inactive')return null;
 if(r.profile.category==='sugar'&&/TCD/i.test(cap))return {stream:'Press mud',unit:'t/day',low:n*.03,base:n*.035,high:n*.04,basis:'Rated cane throughput × 3–4% press-mud planning allowance (base 3.5%). Actual crushing, season, collection and competing use are unknown.'};
 if(r.profile.category==='palm'&&/TPH.*FFB|FFB.*TPH/i.test(cap))return {stream:'POME',unit:'m³/day',low:n*16*.55,base:n*20*.65,high:n*20*.75,basis:'Rated FFB t/hour × 16–20 processing hours × 0.55–0.75 m³ POME/t FFB planning allowance. Actual throughput, treatment and available share are unknown.'};
 return null;
}
