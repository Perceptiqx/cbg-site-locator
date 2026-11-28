// Maintainer rebuild. Stage and validate all outputs before replacing the research data.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {LOCATOR_URL,validateLocator} from '../shared/refresh-data.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const args=process.argv.slice(2),from=args.indexOf('--locator');let stage;
try{
  let raw;
  if(from>=0){if(!args[from+1])throw new Error('--locator needs a JSON path');raw=JSON.parse(await fs.readFile(path.resolve(args[from+1]),'utf8'));}
  else{const r=await fetch(LOCATOR_URL,{signal:AbortSignal.timeout(30000),headers:{accept:'application/json','user-agent':'cbg-siting-atlas/2.0'}});if(!r.ok)throw new Error(`GOBARdhan HTTP ${r.status}`);raw=await r.json();}
  const valid=validateLocator(raw);
  stage=await fs.mkdtemp(path.join(os.tmpdir(),'cbg-data-'));
  await fs.cp(path.join(root,'data'),path.join(stage,'data'),{recursive:true});
  await fs.mkdir(path.join(stage,'scripts'));
  for(const name of ['gobardhan_extract.py','make_data.py'])await fs.copyFile(path.join(root,'scripts',name),path.join(stage,'scripts',name));
  await fs.writeFile(path.join(stage,'data/gobardhan/gobardhan_locator_raw.json'),JSON.stringify(raw?.data?.plants?raw.data:raw));
  for(const [cmd,argv,cwd] of [['python3',['scripts/gobardhan_extract.py'],stage],['python3',['make_data.py'],path.join(stage,'scripts')]]){
    const r=spawnSync(cmd,argv,{cwd,encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||`${cmd} failed`);
  }
  await fs.rename(path.join(stage,'scripts/data.json'),path.join(stage,'data/data.json'));
  const output=path.join(stage,'web-data');
  const r=spawnSync(process.execPath,['scripts/build-data.mjs'],{cwd:path.join(root,'webapp'),env:{...process.env,RESEARCH_DIR:stage,DATA_OUT_DIR:output},encoding:'utf8'});
  if(r.status!==0)throw new Error(r.stderr||'Web data build failed');
  // Validation succeeded. Copy only generated public-data outputs; user browser state is untouched.
  for(const name of await fs.readdir(path.join(stage,'data/gobardhan')))if(name.endsWith('.csv')||name==='gobardhan_locator_raw.json')await fs.copyFile(path.join(stage,'data/gobardhan',name),path.join(root,'data/gobardhan',name));
  await fs.copyFile(path.join(stage,'data/data.json'),path.join(root,'data/data.json'));
  for(const name of await fs.readdir(output))await fs.copyFile(path.join(output,name),path.join(root,'webapp/public/data',name));
  console.log('Validated GOBARdhan public data rebuilt. Review the data diff before deployment. Other sources keep their existing dates.');
}catch(e){console.error(`Refresh stopped: ${e.message}. If access is blocked, use --locator with an official public export. No login-only endpoint is queried.`);process.exitCode=1;}
finally{if(stage)await fs.rm(stage,{recursive:true,force:true});}
