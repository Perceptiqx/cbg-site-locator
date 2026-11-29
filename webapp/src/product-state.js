export const MAP_GROUPS=[
 {id:'pipelines',label:'Pipelines',layers:['pipelines'],color:'#b87500',note:'Schematic routes; verify the alignment'},
 {id:'injection',label:'Injection points',layers:['ipsv'],color:'#0b8068',note:'Listed tap-offs and sectionalising valves'},
 {id:'buyers',label:'Gas stations',layers:['cng','cgs','mother','infra'],color:'#4774d4',note:'Mapped outlets and city gates; acceptance unconfirmed'},
 {id:'plants',label:'CBG plants',layers:['plants'],color:'#2c9272',note:'Registered projects, including planned plants'},
 {id:'resources',label:'Industries & mills',layers:['sources'],color:'#8661ad',note:'Public industry snapshot, researched mills and utilities; leads, not confirmed supply'},
];
export function initialVisibility(layers,saved={},migrated=false){return Object.fromEntries(layers.map(l=>[l.id,migrated?(saved[l.id]??(l.id==='sites')):l.id==='sites']));}
export function groupState(group,visible){const n=group.layers.filter(id=>visible[id]).length;return n===0?'off':n===group.layers.length?'on':'mixed';}
export function groupCount(group,raw){return group.layers.reduce((n,id)=>n+(raw[id]?.features?.length||0),0);}
