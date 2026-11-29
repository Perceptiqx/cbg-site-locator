import {SOURCE_IDS,normalizeIndustry,safeURL} from './industry-model.js';
export function parseCSV(input){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<input.length;i++){const c=input[i];if(c==='"'){if(quoted&&input[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&input[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}else cell+=c;}
 if(quoted)throw Error('Unclosed CSV quote');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
 const header=rows.shift()?.map(v=>v.replace(/^\uFEFF/,'').trim())||[];
 if(!header.length||new Set(header).size!==header.length)throw Error('CSV requires unique headers');
 return rows.map(r=>Object.fromEntries(header.map((h,i)=>[h,r[i]??''])));
}
export function importIndustries(content,{sourceId,sourceUrl,sourceDate}={}){
 if(typeof content==='string'&&content.length>15e6)throw Error('Industry export exceeds 15 MB');
 let value=content;if(typeof content==='string'){const t=content.trim();value=t.startsWith('{')||t.startsWith('[')?JSON.parse(t):{records:parseCSV(t)};}
 const rows=Array.isArray(value)?value:value.records||value.features;
 sourceId=sourceId||value.sourceId;sourceUrl=sourceUrl||value.sourceUrl;sourceDate=sourceDate||value.sourceDate;
 if(!SOURCE_IDS.includes(sourceId)||!safeURL(sourceUrl)||!sourceDate||!Number.isFinite(Date.parse(sourceDate)))throw Error('Export requires known sourceId, HTTPS sourceUrl and sourceDate');
 if(!Array.isArray(rows)||rows.length>10000)throw Error('Export must contain at most 10000 records');
 const records=rows.map(r=>normalizeIndustry(r,{id:sourceId,url:sourceUrl,sourceDate})).filter(Boolean);
 if(rows.length&&!records.length)throw Error('No valid business records found');
 return {records,source:{id:sourceId,status:'imported',records:records.length,url:sourceUrl,sourceDate,checkedAt:new Date().toISOString()}};
}
