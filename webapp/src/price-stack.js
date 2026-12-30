// Gas price and delivery payments, kept as separate lines. The administered price is a policy benchmark in Rs/MMBtu;
// Rs/kg figures follow from the energy basis. Compression and transport payments are separate amounts whose
// application under the ACP arrangement must be confirmed in the agreement.
import {COMPRESSION_PAY,TRANSPORT_PAY_BANDS,TRANSPORT_PAY_ROUTES,PRICE_SCHEMES} from './config/model-config.js';
import {transportPay} from './delivery-model.js';
const ACP=PRICE_SCHEMES.acp_gobardhan;
export function transportBandLabel(km,bands=TRANSPORT_PAY_BANDS){
 const k=Number.isFinite(km)?Math.max(0,km):0,i=bands.findIndex(b=>b.maxKm==null||k<=b.maxKm),b=bands[i]||bands.at(-1),lo=i>0?bands[i-1].maxKm:0;
 return b.maxKm==null?`above ${lo} km`:i===0?`0 to ${b.maxKm} km, including ${b.maxKm} km`:`above ${lo} km up to and including ${b.maxKm} km`;
}
export function priceStack(I,grossKg,down={}){
 const gross=grossKg,deduction=gross*(I.salesDeductionPct||0)/100,credit= (gross-deduction)*(I.creditLossPct||0)/100,net=gross-deduction-credit;
 const tp=transportPay(I.roadKm);
 // Plant compression is in kwhPerKg (process + final compression). Off-site booster alone uses compressionKwhKg.
 const plantCompKwh=Number.isFinite(I.compressionKwhKg)&&I.compressionKwhKg>0?I.compressionKwhKg
  :(I.deliveryMode==='cascade'?0.3:0.22);
 const compressionCost=plantCompKwh*(I.tariff||0);
 const route=(mode,label,comp,transport)=>({mode,label,compressionPay:comp,transportPay:transport,policyTotal:gross+comp+transport,
  status:mode==='trunk'?'compression payment inferred from the CGD tie-in row; not published for a GAIL trunk':'published in the GAIL synchronisation schedule (1 Nov 2026 to 30 Apr 2027); application under ACP unconfirmed'});
 const routes=[
  route('cascade','Cascade to a CGD station',COMPRESSION_PAY.cascade,TRANSPORT_PAY_ROUTES.includes('cascade')?tp:0),
  route('cgd','CGD tie-in pipeline',COMPRESSION_PAY.cgd,0),
  route('trunk','GAIL trunk tap-off',COMPRESSION_PAY.trunk,0)].filter(r=>!(Number.isFinite(I.roadKm)&&I.roadKm>150&&r.mode==='cascade'));
 return {
  acp:{inrPerMmbtu:ACP.inrPerMmbtu,mmbtuPerKg:ACP.mmbtuPerKg,refInrPerKg:ACP.refInrPerKg,grossKg:gross,basis:'Policy benchmark. About Rs 98/kg at 95% methane, excluding taxes and compression; billing depends on measured energy content and the approved pricing arrangement.'},
  salesAllowancePct:I.salesDeductionPct||0,salesAllowanceKg:deduction,creditLossPct:I.creditLossPct||0,creditLossKg:credit,netKg:net,
  netBasis:'Model 8.7 base case: top-line price less sales deduction 3% and credit loss 1%.',
  downside:{priceKg:down.priceKg,allowPriceKg:down.allowPriceKg,creditKg:down.creditKg,tornado:down.tornado,badYear:down.badYear,basis:'Tornado individuals + one bad-year combo (no RSS).'},
  energyPerPct:gross*.01,
  transport:{oneWayRoadKm:I.roadKm,bandLabel:transportBandLabel(I.roadKm),inrPerKg:tp,appliesTo:TRANSPORT_PAY_ROUTES,
   bands:TRANSPORT_PAY_BANDS,note:'Rs per kg, not per km. Measured one-way from the plant to the delivery point. Transport up to 50 km is included in GAIL\'s procurement price; hauling still costs the plant money. The slab accompanies GAIL\'s Rs 1,478/MMBtu synchronisation price; handbook cl. 3.2.3 provides separate CGD compensation under the ACP, but a combined ACP slab is not published.'},
  compression:{cashCostKg:compressionCost,kwhKg:plantCompKwh,note:`The payment is income to the producer. Plant compression electricity is ₹${compressionCost.toFixed(2)}/kg (${plantCompKwh} kWh/kg × tariff).`},
  routes,
  caveats:[
   'The Rs 2,110/MMBtu price does not expire at 50 km. The 50 km threshold concerns only the cascade transport payment.',
   'The above-75 km transport slab does not by itself guarantee acceptance at every distance.',
   'The Rs 2/kg pipeline figure is a compression payment, not a pipeline transportation tariff. Connection investment, ownership and maintenance depend on the connection agreement.',
   'The 75 km pipeline-assistance limit concerns eligible infrastructure support, not gas-price validity.',
   'Totals below follow only if the agreement adopts both the compression payment and the transport slab.']};
}
