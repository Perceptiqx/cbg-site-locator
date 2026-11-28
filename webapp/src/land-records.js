// Only user-authorised exported parcel records, retained in browser-local scenarios.
// Identity numbers, passbooks and phone numbers are intentionally outside the schema.
const text=(v,n=160)=>typeof v==='string'?v.trim().slice(0,n):'';
const url=v=>{try{const u=new URL(v);return u.protocol==='https:'?u.href:'';}catch{return '';}};
function areaAcres(ring){
 if(!Array.isArray(ring)||ring.length<4)return 0;
 const latitude=ring.reduce((s,c)=>s+c[1]/ring.length,0),kx=111320*Math.cos(latitude*Math.PI/180),ky=110570;
 let area=0;for(let i=0,j=ring.length-1;i<ring.length;j=i++)area+=ring[j][0]*kx*ring[i][1]*ky-ring[i][0]*kx*ring[j][1]*ky;
 return Math.abs(area)/2/4046.8564224;
}
export function parseFarmRecords(input){
 const features=input?.type==='FeatureCollection'?input.features:input?.type==='Feature'?[input]:null;
 if(!Array.isArray(features)||features.length>100)throw new Error('Import a GeoJSON collection with at most 100 parcels');
 return features.map(f=>{
  const g=f?.geometry,p=f?.properties||{};let at,derivedAcres=0;
  if(g?.type==='Point')at=g.coordinates;
  else if(g?.type==='Polygon'){
   const ring=g.coordinates?.[0];if(!Array.isArray(g.coordinates)||!g.coordinates.every(r=>Array.isArray(r)&&r.length>=4&&r.length<=5000&&r.every(c=>Array.isArray(c)&&c.length>=2&&c.slice(0,2).every(Number.isFinite)))||!Array.isArray(ring)||ring.length<4||ring.length>5000||!ring.every(c=>Array.isArray(c)&&c.length>=2&&c.slice(0,2).every(Number.isFinite)&&c[0]>=66&&c[0]<=99&&c[1]>=5&&c[1]<=38))throw new Error('Invalid India parcel polygon');
   at=ring.reduce((s,c)=>[s[0]+c[0]/ring.length,s[1]+c[1]/ring.length],[0,0]);derivedAcres=Math.max(0,areaAcres(ring)-(g.coordinates.slice(1).reduce((s,r)=>s+areaAcres(r),0)));
  }else throw new Error('Each parcel needs a Point or Polygon geometry');
  if(!Array.isArray(at)||at.length<2||!at.slice(0,2).every(Number.isFinite)||at[0]<66||at[0]>99||at[1]<5||at[1]>38)throw new Error('Parcel coordinates must lie in India');
  const acres=Number.isFinite(+p.acres)&&+p.acres>0?+p.acres:derivedAcres;
  if(!(acres>0)||acres>100000)throw new Error('Point parcels need positive acres; polygons may derive approximate area');
  const record={survey_number:text(p.survey_number||p.survey_no),owner_name:text(p.owner_name||p.pattadar_name),land_type:text(p.land_type),source_url:url(p.source_url),record_date:text(p.record_date,30),record_id:text(p.record_id,100)};
  return {name:text(p.name)||record.survey_number||'Imported parcel',lat:at[1],lon:at[0],acres,irrigableAcres:Math.min(acres,Math.max(0,+p.irrigableAcres||0)),geometry:g,areaBasis:+p.acres>0?'Imported recorded extent':'Approximate polygon geometry area',record};
 });
}
