export const FARM_DEFAULTS={leaseRateAcreYr:25000,farmEstablishmentAcreYr:4000,farmFertilizerAcreYr:14000,farmLabourAcreYr:10000,farmMiscAcreYr:4000,farmHarvestT:300,farmLoadingT:100,farmStorageTMonth:100,farmStorageMonths:1,farmTruckKmRate:50,farmPayloadT:10,farmerMarginPct:15,salesDeductionPct:3,buyerPaymentDays:45,farmerPaymentDays:7,creditLossPct:1,seasonalBufferDays:30};

// Standard planning rates for hybrid Napier in AP/Telangana (30 Nov 2026 review). Planning priors, not local quotes.
export const FARM_SOURCES={
 leaseRateAcreYr:'Irrigated two-crop land cash rent in Krishna/Guntur is about Rs 15,000 to 30,000 per acre per year; rents rose Rs 2,000 to 5,000 in 2025 (Indian Journal of Agricultural Economics 2021 survey; The Hindu 27 Oct 2025 tenant-farmer survey). Rs 25,000 taken as the upper-middle of that range',
 farmEstablishmentAcreYr:'Setts for 13,500 plants cost about Rs 6,075/acre (TNAU agritech) plus land preparation, spread over a 3 to 5 year ratoon life',
 farmFertilizerAcreYr:'10 t manure at planting, 30 kg N after every cut, P and K basal (TNAU cumbu-Napier schedule), 6 to 8 cuts a year at current urea/DAP prices',
 farmLabourAcreYr:'Weeding, irrigation and fertiliser application labour, excluding cutting (cutting is priced per tonne)',
 farmMiscAcreYr:'Repairs, plant protection and gap filling',
 farmHarvestT:'Manual cutting and chaff-cutter chopping, standard contract rate per tonne',
 farmTruckKmRate:'10 t truck Rs 42 to 62 per km (Eicher 19 to 22 ft, Mukund Logistics); 12 t tractor-trolley or 6-tyre truck Rs 30 to 35 per km in Krishna/Guntur. Rs 50 per vehicle-km, charged both ways, gives Rs 200 per tonne at 20 road km, inside the Rs 250 to 350/t quoted for under 15 km (GrowDiesel, Nov 2026)'
};
