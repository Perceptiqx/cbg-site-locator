// Maintainer ingestion pipeline. Produces a reviewable public snapshot; never writes private site records.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {GET,snapshotRecords} from '../api/industries.js';
import {dedupeIndustries,km} from '../shared/industry-model.js';
import {importIndustries} from '../shared/industry-import.js';
const root=fileURLToPath(new URL('../',import.meta.url)),args=process.argv.slice(2);
const arg=(k,d)=>{const n=args.indexOf('--'+k);return n<0?d:args[n+1];};
const output=path.resolve(root,arg('out','public/data/industry_snapshot.json'));
const contexts=arg('contexts')?JSON.parse(await fs.readFile(path.resolve(arg('contexts')),'utf8')):[{lat:Number(arg('lat')),lon:Number(arg('lon')),r:Number(arg('radius',50)),state:arg('state',''),district:arg('district','')}];
if(!Array.isArray(contexts)||contexts.length>24||contexts.some(c=>!Number.isFinite(c.lat)||!Number.isFinite(c.lon)))throw Error('Supply --lat/--lon, or --contexts with at most 24 public catchment locations');
let previous;try{previous=JSON.parse(await fs.readFile(output,'utf8'));}catch{previous={records:[],sources:[]};}
let records=snapshotRecords(previous),sources=[];
for(const c of contexts){
 const q=new URLSearchParams({lat:c.lat,lon:c.lon,r:c.r||50,state:c.state||'',district:c.district||'',refresh:Date.now()});
 const r=await GET(new Request('http://localhost/api/industries?'+q)),d=await r.json();if(!r.ok)throw Error(d.error);
 const complete=new Set(d.sources.filter(s=>s.status==='updated').map(s=>s.id));
 // Replace only refreshed complete catchments. Limited/failed sources preserve last-good records.
 records=records.filter(x=>!complete.has(x.sourceId)||!(x.point?km(x.point,[c.lon,c.lat])<=(c.r||50):x.district?.toLowerCase()===String(c.district||'').toLowerCase()));
 records.push(...d.records);sources.push(...d.sources.map(s=>({...s,catchment:{lat:c.lat,lon:c.lon,r:c.r||50,district:c.district}})));
 console.log(JSON.stringify({district:c.district,records:d.records.length,sources:d.sources.map(s=>({id:s.id,status:s.status,records:s.records}))}));
}
if(arg('imports')){
 const manifest=JSON.parse(await fs.readFile(path.resolve(arg('imports')),'utf8'));
 if(!Array.isArray(manifest)||manifest.length>30)throw Error('Import manifest must contain at most 30 files');
 for(const f of manifest){const imported=importIndustries(await fs.readFile(path.resolve(f.path),'utf8'),f);records.push(...imported.records);sources.push(imported.source);}
}
records=dedupeIndustries(records);
const snapshot={version:1,generatedAt:new Date().toISOString(),records,sources};
await fs.mkdir(path.dirname(output),{recursive:true});const temp=output+'.tmp';await fs.writeFile(temp,JSON.stringify(snapshot,null,2)+'\n');await fs.rename(temp,output);
console.log(JSON.stringify({snapshot:output,records:records.length,mapped:records.filter(r=>r.point).length,notice:'Review the diff before publishing. Unlocated records remain address-only.'}));
