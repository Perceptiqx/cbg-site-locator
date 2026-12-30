/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {esc} from './app.js';
import {input} from './scenario-ui.js';
import {FEEDSTOCKS} from './engine.js';
import {napierBookFor} from './napier-book.js';
import {NAPIER_BOOK as B} from './config/model-config.js';
import {villagesToCSV} from './napier-grid.js';
import {guaranteeCardHTML,farmerEconomicsHTML,fieldDataHTML} from './feedstock-c-ui.js';
import CATALOG from '../public/data/source_catalog.json' with {type:'json'};
const n=(x,d=0)=>Number.isFinite(x)?x.toLocaleString('en-IN',{maximumFractionDigits:d}):'Not observed';
const pct=(x,d=1)=>Number.isFinite(x)?`${(x*100).toLocaleString('en-IN',{maximumFractionDigits:d})}%`:'—';
const bandClass=b=>b==='green'?'ok':b==='amber'?'warn':b==='red'?'bad':'';
export function bookRows(b){
 const bands=b.bands.map(r=>({section:'Distance band',key:`${r.km} km`,farmGatePerT:r.farmGatePerT,haulPerT:r.haulPerT,costPlusDeliveredPerT:r.marketPerT,costPlusPerKgCbg:r.marketPerKg,flatContractPerT:r.flatPerT,farmerNetbackFlatPerT:r.farmerNetbackFlatPerT,ownLeaseDeliveredPerT:r.ownPerT,ownLeasePerKgCbg:r.ownPerKg,ownMinusBuyPerT:r.ownMinusMarketPerT}));
 const mixes=b.mixes.map(m=>({section:'Own-lease share',key:`${m.ownPct}% own lease`,costPlusDeliveredPerT:m.deliveredPerT,costPlusPerKgCbg:m.perKg,annualCr:m.annualCr,leasedAcres:m.leasedAcres,contractedAcres:m.contractedAcres}));
 return {rows:[...bands,...mixes],columns:['section','key','farmGatePerT','haulPerT','costPlusDeliveredPerT','costPlusPerKgCbg','flatContractPerT','farmerNetbackFlatPerT','ownLeaseDeliveredPerT','ownLeasePerKgCbg','ownMinusBuyPerT','annualCr','leasedAcres','contractedAcres']};
}
export function napierBookHTML(E,I){
 const b=napierBookFor(I,E.procurement),x=b.basis,f=b.farmer,v=b.volumes,rs=(a,d=0)=>(a<0?'-₹':'₹')+n(Math.abs(a),d);
 return `<h4>Napier operating book</h4><p>Delivered Napier price by distance, buying from farmers against holding your own lease. Basis: <b>${esc(x.mode)}</b> farm-gate ₹${n(x.farmGatePerT)}/t (from ₹${n(x.referenceDelivered)}/t delivered at about ${n(x.referenceKm,1)} km, less haul). The default price carries <b>no lease line</b>: it is what the market pays. Lease and growing costs only enter the own-lease column, or the buying price when you override the farm inputs.</p>
 <div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Straight-line km</th><th>Road km</th><th>Haul ₹/t</th><th>Cost-plus delivered ₹/t</th><th>₹/kg CBG</th><th>Flat contract ₹/t</th><th>Own lease ₹/t</th><th>₹/kg CBG</th><th>Own − buy ₹/t</th></tr></thead><tbody>${b.bands.map(r=>`<tr class="${r.km<=15?'':'dim'}"><th>${r.km}</th><td>${n(r.roadKm,1)}</td><td>${n(r.haulPerT)}</td><td>${n(r.marketPerT)}</td><td>${n(r.marketPerKg,1)}</td><td>${n(r.flatPerT)}${r.beyondReference?' <small>cost-plus</small>':''}</td><td>${n(r.ownPerT)}</td><td>${n(r.ownPerKg,1)}</td><td>${rs(r.ownMinusMarketPerT)}</td></tr>`).join('')}</tbody></table></div>
 <p class="hint">Rule of thumb: farm-gate ₹${n(x.farmGatePerT)}/t plus ₹${n(x.haulPerTPerKm,1)}/t per straight-line km (two-way haul at ₹${n(x.truckRate)}/km, ${n(x.payloadT)} t payload, road factor ${x.roadFactor}). Bands beyond ${n(B.flatContractMaxKm)} km are an extrapolation of the 15 to 20 km price, not a market quote.</p>
 <table class="fields"><tr><th>Own-lease acre</th><td>₹${n(f.growAcre)}/acre/year (lease ₹${n(I.leaseRateAcreYr)}, inputs ₹${n(f.growAcre-I.leaseRateAcreYr-f.irrigationAcreYr)}, irrigation ₹${n(f.irrigationAcreYr)}) at ${n(f.yieldT)} t/acre = ₹${n(f.farmSidePerT)}/t incl. harvest, loading and storage</td></tr>
 <tr><th>Farmer at farm-gate price</th><td>${rs(f.marginPerT)}/t (${rs(f.marginPerAcre)}/acre) when paying lease; ${rs(f.marginExLeasePerT)}/t on own land. Cost-plus ask ₹${n(f.askPerT)}/t (${n(I.farmerMarginPct)}% margin)</td></tr>
 <tr><th>Lease that equals buying</th><td>${b.leaseBreakEvenPerAcre>0?`₹${n(b.leaseBreakEvenPerAcre)}/acre/year`:'None: even a zero lease costs more than buying with these cost priors'}</td></tr>
 <tr><th>Walk-away distance</th><td>Napier above ${n(100*B.feedstockBudgetShareOfGas)}% of the gas price (₹${n(b.budgetPerT)}/t): ${b.walkAwayKm.market>0?n(b.walkAwayKm.market)+' km buying':'already over budget'}; ${b.walkAwayKm.own>0?n(b.walkAwayKm.own)+' km leasing':'over budget when leasing'}</td></tr></table>
 <h4>Buy / lease mix at ${n(x.refKm,1)} km</h4><div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Own lease share</th><th>Delivered ₹/t</th><th>₹/kg CBG</th><th>Napier ₹ cr/year</th><th>Leased acres</th><th>Contract acres incl. reserve</th></tr></thead><tbody>${b.mixes.map(m=>`<tr class="${b.selectedMix===m?'sel':''}"><th>${m.ownPct}%</th><td>${n(m.deliveredPerT)}</td><td>${n(m.perKg,1)}</td><td>${n(m.annualCr,2)}</td><td>${n(m.leasedAcres)}</td><td>${n(m.contractedAcres)}</td></tr>`).join('')}</tbody></table></div>
 <table class="fields"><tr><th>Fresh Napier</th><td>${n(v.requiredT)} t/year, ${n(v.tDay)} t/day, ${n(v.trucksPerDay)} truck loads/day</td></tr><tr><th>Acres</th><td>${n(v.acresTotal)} acres in total; about ${n(v.acresHarvestedPerDay,1)} acres cut per day at ${v.cutsPerYear} cuts a year</td></tr><tr><th>Stock and float</th><td>${n(v.stockDays)} days of stock = ${n(v.stockT)} t (₹${n(v.stockCr,2)} cr); farmer payments float ₹${n(v.farmerFloatCr,2)} cr</td></tr></table>
 <h4>Sensitivity at ${n(x.refKm,1)} km</h4><table class="cmp mini"><thead><tr><th>Change</th><th>Buying ₹/t</th><th>Own lease ₹/t</th></tr></thead><tbody>${b.sensitivities.map(s=>`<tr><th>${esc(s.label)}</th><td>${rs(s.marketPerT)}</td><td>${rs(s.ownPerT)}</td></tr>`).join('')}</tbody></table>
 <h4>Operating rules</h4><ul>${b.playbook.map(t=>`<li>${esc(t)}</li>`).join('')}</ul><button class="chip" data-export-napier-book>Download Napier book (CSV)</button><p class="hint">Planning priors, not quotes. Farm cost inputs are in the optional overrides below; the book recalculates when you change them.</p>`;
}
/** Legacy Napier suitability table — Workings only (not used in the Model 8.8 score). */
export function legacyNapierScoreHTML(E,I){
 const P=E?.procurement,S=P?.selected; if(!P||!S)return '';
 return `<div class="legacy-napier-score" data-feature="legacy-napier-score"><h4>Legacy Napier suitability (not used in the score)</h4>
 <div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Radius km</th><th>Potential irrigable ac</th><th>Supply / need</th><th>Road km</th><th>Delivered ₹/t</th><th>Legacy score</th></tr></thead><tbody>${P.byRadius.map(r=>`<tr class="${r.radius===I.radius?'sel':''}"><th>${r.radius}</th><td>${n(r.availableAcres)}</td><td>${n(r.coverage,2)}×</td><td>${n(r.averageRoadKm,1)}</td><td>${n(r.deliveredPerT)}</td><td>${n(r.score*100)} /100</td></tr>`).join('')}</tbody></table></div>
 <table class="cmp mini"><thead><tr><th>Factor</th><th>Suitability</th><th>Weight</th></tr></thead><tbody>${Object.entries(P.weights).map(([k,w])=>`<tr><th>${esc(k)}</th><td>${n(S.criteria[k]*100)}%</td><td>${w}%</td></tr>`).join('')}</tbody></table>
 <p class="hint">Land alone cannot produce 100. Water and supply bottlenecks reduce the weighted result. Evidence ceiling ${n(S.landEvidenceCap*100)}%: ${S.observed?'satellite land cover observed; irrigation and contracts still need verification':'land observations pending/unavailable'}. This legacy score is not part of the strategic Site score.</p></div>`;
}

/** Prompt B: feedstock need, ring numbers, sign-up share, start-here villages. */
export function napierGridHTML(G,I){
 if(!G)return `<h4>Napier land grid</h4><p class="hint">Loading H3 suitability tiles for this pin…</p>`;
 const N=G.need,H=G.headline||{},Z=G.zone||{};
 // Headline = 25 km ring (numbers panel). Zone share under the cell sign-up cap is ~always the cap % — not the ring figure.
 const ring25=(G.rings||[]).find(r=>r.radiusKm===25)||(G.rings||[]).find(r=>r.radiusKm===(I.radius||25));
 const share=ring25?.signUpShare??H.signUpShare??null;
 const band=(ring25?.signUpBand??H.signUpBand)||'unknown';
 return `<div class="napier-grid-panel" data-feature="napier-grid">
 <h4>Feedstock need</h4>
 <p>${n(N.tYr)} t/yr = ${n(N.ratio,1)} × ${n(N.tpd,1)} TPD × ${n(N.days)} days × (1 + ${n(N.lossPct,0)}% loss). Acres at 150 / 100 / 60 t/acre: <b>${n(N.acresAt[150])}</b> / ${n(N.acresAt[100])} / ${n(N.acresAt[60])}.</p>
 <div class="inputs">${input({...I,napierLossPct:I.napierLossPct??N.lossPct,signUpCapPct:I.signUpCapPct??15},'napierLossPct','Storage / handling loss %')}${input({...I,signUpCapPct:I.signUpCapPct??15},'signUpCapPct','Sign-up cap % of each cell')}</div>
 <p class="headline-metric ${bandClass(band)}">Sign-up share (25 km numbers) <b>${pct(share)}</b> <span class="chip ${bandClass(band)}">${esc(band)}</span> — acres needed × 1.25 ÷ suitable acres on the 25 km ring. Score uses the <b>10 km</b> ring. Under 10% green, 10–25% amber, over 25% red.</p>
 <h4>Numbers by road ring</h4>
 <div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Ring km</th><th>Suitable ac</th><th>Expected t/yr</th><th>Coverage ×</th><th>Sign-up share</th><th>Avg haul km</th></tr></thead>
 <tbody>${(G.rings||[]).map(r=>`<tr class="${r.radiusKm===(I.radius||25)?'sel':''}${r.radiusKm===10?' score-ring':''}"><th>${r.radiusKm}${r.radiusKm===10?' <small>score</small>':''}</th><td>${n(r.suitableAcres)}</td><td>${n(r.expectedT)}</td><td>${n(r.coverage,2)}</td><td class="${bandClass(r.signUpBand)}">${pct(r.signUpShare)}</td><td>${n(r.averageHaulKm,1)}</td></tr>`).join('')}</tbody></table></div>
 <h4>Procurement zone</h4>
 <p>${Z.meetsNeed?'Zone meets':'Zone short of'} need × 1.25 at ${n(I.signUpCapPct??15)}% sign-up cap: <b>${n(Z.gotT)}</b> / ${n(Z.targetT)} t/yr from ${n(Z.cells?.length||0)} cells · mean haul ${n(Z.averageHaulKm,1)} km · water assurance ${n(Z.waterAssured,2)}.</p>
 <h4>Start here villages</h4>
 ${(G.villages||[]).length?`<div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Village / mandal</th><th>Mandal</th><th>Road km</th><th>Suitable ac</th><th>Expected t/yr</th><th>Water</th></tr></thead>
 <tbody>${G.villages.map(v=>`<tr><th>${esc(v.village)}</th><td>${esc(v.mandal)}</td><td>${n(v.roadKm,1)}</td><td>${n(v.suitableAcres)}</td><td>${n(v.expectedT)}</td><td>${esc(v.waterSource)}</td></tr>`).join('')}</tbody></table></div>
 <button class="chip" data-export-napier-villages>Download villages (CSV)</button>`:'<p class="hint">No suitable cells in the procurement zone yet.</p>'}
 <p class="hint">Toggle <b>Napier land</b> in Map layers to colour H3 cells green / amber / red / grey. Tap a cell for factors and exclusion reason. Competition within 100 km reduces overlapping cell acres.</p>
 </div>`;
}
export function napierVillagesCSV(G){return villagesToCSV(G?.villages||[]);}

export function procurementHTML(E,I){
 const P=E.procurement,S=P.selected;
 return napierGridHTML(E.napierGrid,I)
  +guaranteeCardHTML(E.guarantee,I)
  +farmerEconomicsHTML(E.farmerEconomics)
  +fieldDataHTML(E.guarantee?.field||{nPlots:(I.fieldPlots||[]).length,signedAcres:0},I)
  +napierBookHTML(E,I)+`<h4>Farm procurement and sales balance</h4><p>Automatically analysed catchment zones within ${I.radius} km. These are representative growing areas, not surveyed parcels or landowner offers.</p>
 <div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Radius km</th><th>Potential irrigable ac</th><th>Supply cover</th><th>Road km</th><th>Delivered ₹/t</th></tr></thead><tbody>${P.byRadius.map(r=>`<tr class="${r.radius===I.radius?'sel':''}"><th>${r.radius}</th><td>${n(r.availableAcres)}</td><td>${n(r.coverage,2)}×</td><td>${n(r.averageRoadKm,1)}</td><td>${n(r.deliveredPerT)}</td></tr>`).join('')}</tbody></table></div>
 <p>${P.recommended?`Suggested catchment: <b>within ${P.recommended.radius} km</b>, the smallest radius meeting modelled demand within 5% of the lowest modelled cost. This is a screening comparison, not a land offer.`:`No tested radius meets modelled procurement demand; compare capacity or feedstock mix.`}</p><p>Chosen radius: <b>${n(S.requiredT)} t/year</b> procurement need; potential supply after irrigation, crop-switching and reserve <b>${n(S.totalAvailableT)} t/year</b>. Shortfall <b>${n(S.shortfallT)} t/year</b>. ${esc(P.supported)}. Potential output supported ${n(S.volumeTpd,1)} TPD; yield-stress scenario ${n(S.downsideTpd,1)} TPD, not a supply commitment.</p>
 <table class="fields"><tr><th>Lease cost</th><td>₹${n(I.leaseRateAcreYr)} /acre/year; ₹${n(I.leaseRateAcreYr*S.allocatedAcres/1e5,1)} lakh/year for estimated procurement area</td></tr><tr><th>Growing inputs before irrigation / harvest</th><td>₹${n(I.farmEstablishmentAcreYr+I.farmFertilizerAcreYr+I.farmLabourAcreYr+I.farmMiscAcreYr)} /acre/year, plus lease</td></tr><tr><th>Harvest / loading / storage</th><td>₹${n(I.farmHarvestT)} /t + ₹${n(I.farmLoadingT)} /t + ₹${n(I.farmStorageTMonth*I.farmStorageMonths)} /t</td></tr><tr><th>Farmer margin</th><td>${n(I.farmerMarginPct)}% on growing and harvest cost</td></tr><tr><th>Two-way biomass haul</th><td>2 × ${n(S.averageRoadKm,1)} km × ₹${n(I.farmTruckKmRate)}/vehicle-km ÷ ${n(I.farmPayloadT)} t payload</td></tr><tr><th>Total Napier procurement budget</th><td>₹${n(S.annualCost/1e7,2)} crore/year; includes loss, storage and an explicit outside-radius price allowance for any shortfall</td></tr><tr><th>Sales adjustments</th><td>${n(I.salesDeductionPct)}% quality/settlement allowance; buyer payment ${n(I.buyerPaymentDays)} days vs farmer ${n(I.farmerPaymentDays)} days; credit allowance ${n(I.creditLossPct)}%</td></tr></table>
 ${landAccountingHTML(P.landAccounting,S)}
 <div class="m88-unpacked"><h4 class="m88-unpacked-title">Spatial water and farm-to-plant cost evidence (${P.zones.filter(z=>z.radius<=I.radius).length} zones)</h4><div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Zone</th><th>Water level m / nearest well km</th><th>Irrigable ac</th><th>Irrigation ₹/ac/year</th><th>Road km / source</th><th>₹/t at plant</th></tr></thead><tbody>${P.zones.filter(z=>z.radius<=I.radius).map(z=>`<tr><th>${z.innerRadius}–${z.radius} km ${['NE','SE','SW','NW'][z.sector]}</th><td>${n(z.groundwater.depth,1)} / ${z.groundwater.n?n(z.groundwater.nearestKm,1):'prior'} · ${n(z.water*100)}% reliability</td><td>${n(z.usableAcres)}</td><td>${n(z.irrigationCostAcreYr)}</td><td>${n(z.roadKm,1)} / ${z.routed?'OSRM route':'1.35× straight line'}</td><td>${n(z.deliveredPerT)}</td></tr>`).join('')}</tbody></table></div><p class="hint">${esc(P.assumptions)} Groundwater samples are weighted at each zone location; the plant mandal category is not copied across farms.</p></div>
 <div class="m88-unpacked"><h4 class="m88-unpacked-title">Optional lease, farming and sales overrides</h4><div class="inputs">${[['leaseRateAcreYr','Lease ₹/acre/year'],['farmEstablishmentAcreYr','Annualised establishment ₹/acre/year'],['farmFertilizerAcreYr','Manure / fertiliser ₹/acre/year'],['farmLabourAcreYr','Cultivation labour ₹/acre/year'],['farmMiscAcreYr','Repairs / other cultivation ₹/acre/year'],['farmHarvestT','Harvest / chopping ₹/t'],['farmLoadingT','Loading ₹/t'],['farmStorageTMonth','Storage ₹/t/month'],['farmStorageMonths','Storage months'],['farmTruckKmRate','Biomass vehicle ₹/km'],['farmPayloadT','Usable biomass payload t'],['farmerMarginPct','Farmer margin %'],['buyerPaymentDays','Buyer payment days'],['farmerPaymentDays','Farmer payment days'],['salesDeductionPct','Sales quality / settlement allowance %'],['creditLossPct','Sales credit allowance %'],['seasonalBufferDays','Seasonal stock days']].map(([k,l])=>input(I,k,l)).join('')}</div></div>`;
}
export function landSourcesHTML(place={}){
 const state=String(place.state||'');
 const list=CATALOG.sources.filter(s=>!s.states||s.states.some(x=>state.includes(x))||!state);
 return `<h4>Land records and source coverage</h4><p>Satellite zones show growing potential, not ownership. Authorised parcel records can add owner and survey details. Your imported records stay in this browser.</p><div class="source-cards">${list.map(s=>`<details class="source-card"><summary><span>${esc(s.name)}</span><small>${esc(s.integration)}</small></summary><p>${esc(s.provides)}</p><p><b>Access:</b> ${esc(s.access)}</p><a href="${esc(s.url)}" target="_blank" rel="noopener">Open official source</a></details>`).join('')}</div><p class="hint">Source catalog reviewed ${CATALOG.reviewed_on}. Restricted portals require official access or a licensed agreement. A generic pin cannot reliably identify a legal survey number.</p>`;
}

export function competitionHTML(C,I){
 if(!C)return '';
 const feeds=Object.keys(C.byFeed),name=id=>FEEDSTOCKS.find(f=>f.id===id)?.name||id,pct=v=>v==null?'Not calculable':`${n(v,1)}%`;
 const napierRows=(C.byFeed.napier?.rows||[]).slice().sort((a,b)=>b.tonnes-a.tonnes);
 const rows=(napierRows.length?napierRows:C.plants).slice(0,60).map(p=>{
  const r=p.rows?p.rows.find(x=>x.feedId==='napier')||p.rows[0]:p;
  const excluded=r.excluded||p.excluded,counted=r.counted!==false&&!excluded;
  const tonnes=counted?(r.tonnes??p.countedT??0):0;
  return `<tr class="${excluded?'muted own-project':''}"><th>${esc(p.name||r.name)}<small>${esc(p.id||r.id)}</small>${excluded?' <em>not counted</em>':''}</th>
   <td>${n(r.d??p.d,1)}</td><td>${n(r.tpd??p.tpd,1)}</td><td>${esc(r.status||p.status||'unknown')} <small>×${n(r.statusWeight,1)}</small></td>
   <td>${esc(r.feedstock||p.feedstock||'not stated')}<small>overlap ×${n(r.overlap??r.match,1)}</small></td>
   <td>${n(tonnes)}</td>
   <td><label class="m88-check"><input type="checkbox" data-m88-own-project="${esc(p.id||r.id)}" ${excluded?'checked':''}> This is our project</label></td></tr>`;
 }).join('');
 const radius=C.competitionRadiusKm||C.competitorRadiusKm||100;
 return `<h4 id="m88-detail-competition">Competing plants within ${n(radius,0)} km</h4><p>Model 8.9: counted Napier demand = TPD × ${n(I.napierRatio||28.6,1)} × days × status × feed overlap × (1 − km/${n(radius,0)}). Own projects stay listed and greyed as not counted. Sort by counted t/yr.</p>
 ${rows?`<div class="tbl-wrap"><table class="cmp mini"><thead><tr><th>Plant</th><th>km</th><th>TPD</th><th>Status</th><th>Feed</th><th>Counted t/yr</th><th>Own project</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="hint">No registered plants within range.</p>'}
 <table class="fields">${feeds.map(id=>{const x=C.byFeed[id];return `<tr><th>${esc(name(id))}</th><td>${n(x.competingT)} t/yr of ${x.grossT==null?'unquantified':n(x.grossT)+' t/yr'} usable supply → automatic ${pct(x.autoPct)}; applied ${C.applied?.[id]==null?`global ${n(I.competingSupplyPct,1)}%`:`${n(C.applied[id],1)}%`}</td></tr>`;}).join('')}${C.userPct>0?`<tr><th>Your entry</th><td>${n(C.userPct,1)}%: used where it is larger than the automatic value</td></tr>`:''}</table>
 <p class="hint">Napier/energy grass overlap 1.0 · crop residue 0.3 · mixed/unknown 0.5 · dung, press mud, MSW, industrial 0. Capped at ${C.maxPct}% of usable supply.</p>`;
}

/** Model 8.9 LFOM mass-balance and ICAR land-need table for Workings / Everything we checked. */
export function lfomHTML(L,I){
 if(!L)return '';
 const n1=(v,d=1)=>Number.isFinite(v)?v.toLocaleString('en-IN',{maximumFractionDigits:d}):'—';
 return `<h4 id="m88-detail-lfom">Liquid manure (LFOM) mass balance</h4>
 <p class="hint">Wet digestate = fresh feed − raw biogas mass. Liquid = digestate − solid FOM (${n1(3.2,1)} kg per kg CBG). Surplus after recycle share goes to land at the ICAR dose.</p>
 <table class="cmp mini"><thead><tr><th>Step</th><th>Value</th></tr></thead><tbody>
 <tr><th>Fresh feed</th><td>${n1(L.feedTDay,1)} t/day</td></tr>
 <tr><th>Raw biogas</th><td>${n1(L.rawNm3Day,0)} Nm³/day at ${n1(L.ch4Share*100,0)}% CH₄ (density ${n1(L.densityKgNm3,3)} kg/Nm³) → ${n1(L.biogasTDay,2)} t/day</td></tr>
 <tr><th>Wet digestate</th><td>${n1(L.wetDigestateTDay,1)} t/day</td></tr>
 <tr><th>Solid FOM</th><td>${n1(L.solidFomTDay,1)} t/day</td></tr>
 <tr><th>Liquid fraction</th><td>${n1(L.liquidTDay,1)} t/day</td></tr>
 <tr><th>Recycled as dilution</th><td>${n1(L.recycledTDay,1)} t/day (${n1(L.recycleShare*100,0)}% · editable below)</td></tr>
 <tr><th>Surplus LFOM</th><td>${n1(L.surplusM3Yr,0)} m³/year</td></tr>
 </tbody></table>
 <h4>ICAR land need</h4>
 <table class="cmp mini"><thead><tr><th>Input</th><th>Value</th></tr></thead><tbody>
 <tr><th>Dose</th><td>${n1(L.doseLHa,0)} L/ha per application</td></tr>
 <tr><th>Applications per crop</th><td>${n1(L.appsPerCrop,1)}</td></tr>
 <tr><th>Crops per year</th><td>${n1(L.cropsPerYear,0)}</td></tr>
 <tr><th>Annual dose</th><td>${n1(L.m3PerHaYr,2)} m³/ha/yr</td></tr>
 <tr><th>Land needed</th><td>${n1(L.landNeededHa,0)} ha (${n1(L.landNeededAcres,0)} acres)</td></tr>
 <tr><th>Share of cultivated land</th><td>${n1((L.share25||0)*100,1)}% within 25 km · ${n1((L.share50||0)*100,1)}% within 50 km</td></tr>
 </tbody></table>
 <p class="hint">${esc(L.source||'ICAR package of practices')}</p>
 <label class="inp"><span>Recycle share (0–1)</span><input type="number" data-k="lfomRecycleShare" min="0" max="1" step="0.05" value="${n1(L.recycleShare,2)}"></label>`;
}

/** Model 8.1 land accounting inside the catchment radius: what is removed and what is left as cultivated or procurable land. */
function landAccountingHTML(A,S){
 if(!A)return '';
 const ac=km2=>n(km2*247.10538,0),pct=km2=>A.circleKm2>0?`${n(km2/A.circleKm2*100,0)}%`:'';
 const g=A.groups,L=A.observed?[
  ['Cropland (class map)',g.crop,'start'],['Buildings, roads and industry (built area)',g.built,'removed'],['Water and flooded vegetation',g.water,'removed'],['Trees',g.trees,'removed'],['Rangeland and bare ground (unused or non-agricultural)',g.unused,'removed'],['Snow, ice and other',g.other,'removed']
 ]:[];
 return `<h4>Land accounting within ${n(A.radiusKm,0)} km</h4><p class="hint">${esc(A.basis)}</p>
 ${L.length?`<table class="cmp mini"><thead><tr><th>Class</th><th>km²</th><th>Acres</th><th>Share of circle</th><th>Treatment</th></tr></thead><tbody>${L.map(([label,km2,t])=>`<tr><th>${esc(label)}</th><td>${n(km2,0)}</td><td>${ac(km2)}</td><td>${pct(km2)}</td><td>${t==='start'?'Candidate':'Removed'}</td></tr>`).join('')}</tbody></table>`:''}
 <table class="cmp mini"><thead><tr><th>Cultivated and procurable land</th><th>Pessimistic</th><th>Base</th><th>Optimistic</th></tr></thead><tbody>
 <tr><th>Cultivated acres (after roads, tracks, bunds, farmsteads and fallow)</th><td>${n(A.cultivatedAcres.low,0)}</td><td>${n(A.cultivatedAcres.base,0)}</td><td>${n(A.cultivatedAcres.high,0)}</td></tr>
 <tr><th>Procurable acres (${n(A.interestedShare*100,0)}% of cultivated)</th><td>${n(A.interestedAcres.low,0)}</td><td>${n(A.interestedAcres.base,0)}</td><td>${n(A.interestedAcres.high,0)}</td></tr></tbody></table>
 <p class="hint">The feedstock uncertainty band comes from this accounting: cultivated land at its pessimistic and optimistic allowance. ${A.observed?'':'Land cover is unavailable, so the whole band is unresolved.'}</p>`;
}
