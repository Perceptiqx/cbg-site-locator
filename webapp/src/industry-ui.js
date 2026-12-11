import {esc} from './app.js';
import {industrySummary,safeURL,residueScenario} from '../shared/industry-model.js';
const n=v=>v.toLocaleString('en-IN',{maximumFractionDigits:1});
const capacityCell=r=>{
  const base=r.capacityText?esc(r.capacityText):r.capacityTpd==null?'—':n(r.capacityTpd)+' t/day';
  const s=residueScenario(r);
  return s?`${base}<br><small>${esc(s.stream)} ~${n(s.base)} ${s.unit}/day (scenario)</small>`:base;
};

/** One sortable / filterable industry table (Model 8.8.2) — no per-lead fold-outs. */
export function industryHTML(data,rows,{category='all',role='all',sort='km',dir='asc'}={}){
  const s=industrySummary(rows);
  const shown=rows.filter(r=>(category==='all'||r.profile.category===category)&&(role==='all'||r.profile.role===role));
  const categories=[...new Map(rows.map(r=>[r.profile.category,r.profile.label])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
  const mul=dir==='desc'?-1:1;
  const sorted=[...shown].sort((a,b)=>{
    if(sort==='name')return mul*String(a.name||'').localeCompare(String(b.name||''));
    if(sort==='category')return mul*String(a.profile.label||'').localeCompare(String(b.profile.label||''));
    if(sort==='role')return mul*String(a.profile.role||'').localeCompare(String(b.profile.role||''));
    const ak=a.distanceKm,bk=b.distanceKm;
    if(ak==null&&bk==null)return 0;
    if(ak==null)return 1;
    if(bk==null)return -1;
    return mul*(ak-bk);
  });
  const head=(key,label)=>`<th scope="col"><button type="button" class="industry-sort" data-industry-sort="${key}" data-industry-dir="${sort===key&&dir==='asc'?'desc':'asc'}"${sort===key?` aria-sort="${dir==='ascending'?'ascending':'descending'}"`:''}>${esc(label)}${sort===key?(dir==='asc'?' ↑':' ↓'):''}</button></th>`;
  const body=sorted.slice(0,100).map(r=>`<tr data-industry-id="${esc(r.id)}">
    <th scope="row">${esc(r.name)}<small>${esc(r.activity||r.profile.label||'')}</small><small>${esc(r.locationPrecision||'')}</small></th>
    <td>${r.distanceKm==null?'Address only':n(r.distanceKm)}</td>
    <td>${esc(r.profile.label)}</td>
    <td>${esc(r.profile.role)}</td>
    <td>${esc(r.status||'Not published')}</td>
    <td>${capacityCell(r)}<br><small>Procurable surplus: ${r.procurableTpd==null?'unquantified':n(r.procurableTpd)+' t/day'}${r.supplyConfirmed?' (imported confirmation — verify)':' (unconfirmed)'}</small></td>
    <td>${r.evidence.map(e=>safeURL(e.url)?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener noreferrer">'+esc(e.sourceId)+'</a>':esc(e.sourceId||'')).filter(Boolean).join(' · ')||'—'}</td>
  </tr>`).join('');
  return '<div class="industry-intel" data-feature="industry-table"><h4>Industry intelligence</h4><p>'+n(s.mapped)+' mapped leads · '+n(s.addressOnly)+' district address records · '+n(s.feedstockLeads)+' possible feedstock sources · '+n(s.buyerLeads)+' possible gas buyers</p><p class="hint">Only mapped locations are filtered to this radius. Address-only records are district leads. Allotment, registration and consent do not establish current surplus or buyer acceptance.</p>'+
    '<div class="inputs"><label class="inp"><span>Industry category</span><select data-industry-category><option value="all">All categories</option>'+categories.map(([id,name])=>'<option value="'+id+'" '+(category===id?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label><label class="inp"><span>Decision role</span><select data-industry-role>'+[['all','All leads'],['feedstock','Feedstock leads'],['buyer','Gas-buyer / utility leads'],['unknown','Unclassified']].map(([id,label])=>'<option value="'+id+'" '+(role===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label></div>'+
    '<button class="chip" data-industry-map>Show pin industries (Map layers)</button> <button class="chip" data-industry-refresh>Refresh industry sources</button> <button class="chip" data-industry-export>Export industry leads</button>'+
    '<p class="hint">Showing '+Math.min(100,sorted.length)+' of '+sorted.length+' matching records'+(data?.truncated?' · API result limit reached':'')+'. Category counts are not supply tonnage or a scoring bonus.</p>'+
    '<div class="tbl-wrap"><table class="cmp mini industry-table"><thead><tr>'+head('name','Name')+head('km','km')+head('category','Category')+head('role','Role')+'<th scope="col">Status</th><th scope="col">Capacity / stream</th><th scope="col">Source</th></tr></thead><tbody>'+
    (body||'<tr><td colspan="7">No matching industry leads in this filter.</td></tr>')+
    '</tbody></table></div>'+
    '<div class="m88-unpacked" data-sec="industry-connectors"><h4 class="m88-unpacked-title">Connector coverage and freshness</h4><p class="hint">Successful fetch dates are not survey dates. Unavailable sources preserve the deployed snapshot and last good session data.</p>'+(data?.sources||[]).map(p=>'<p><b>'+esc(p.id)+'</b> · '+esc(p.status)+' · '+n(p.records||0)+' records<br><small>'+esc(p.message||p.error||'')+'</small></p>').join('')+'</div></div>';
}
