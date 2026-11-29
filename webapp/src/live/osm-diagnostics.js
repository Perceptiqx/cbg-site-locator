// Part-specific diagnostics prevent an industry timeout from masquerading as a power failure.
export function osmDiagnostics(osm,part){
 const s=osm?.parts?.[part];
 if(!s)return {state:'unknown',issue:false,detail:'',radiusKm:null};
 return {state:s.stale?'stale':s.ok===false?'unavailable':s.limited?'limited':'ready',issue:s.stale||s.ok===false||!!s.limited,detail:s.error||'',radiusKm:s.radiusKm??null,stationRadiusKm:s.stationRadiusKm??null,lineRadiusKm:s.lineRadiusKm??null};
}
