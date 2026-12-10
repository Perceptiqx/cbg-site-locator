// Share the location, never the browser-local scenario or its evidence.
export function siteLink(pt, href) {
 const url = new URL(href);
 url.search = ''; url.hash = '';
 url.searchParams.set('site', [pt[1], pt[0]].join(','));
 return url.href;
}
export function sharedSitePoint(href) {
 const values = new URL(href).searchParams.get('site')?.split(',');
 if (values?.length !== 2 || values.some(v => !v.trim() || !Number.isFinite(Number(v)))) return null;
 const [lat, lon] = values.map(Number);
 return Math.abs(lon) <= 180 && Math.abs(lat) <= 90 ? [lon, lat] : null;
}

// Old shortcuts now land on the corresponding new card rather than an unrelated
// (sometimes hidden) analyst disclosure with the old section name.
const cards = {
 summary:'decision-verdict', 'full-detail':'decision-score-parts', score:'todo-table', verify:'todo-table',
 economics:'money-price-to-profit', breakdown:'money-price-to-profit', investment:'money-bank',
 workbench:'money-plant-size', sensitivity:'money-what-if',
};
// Scroll only the analysis viewport, never the page or the underlying map.
export function jumpToAnalysis(section,root=document.getElementById('panel-body')){
 if(!root)return false;
 root.dispatchEvent?.(new CustomEvent('analysis-navigate',{bubbles:true,detail:{section}}));
 const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 if(section==='overview'){root.scrollTo({top:0,behavior:reduced?'instant':'smooth'});return true;}
 if(!/^[a-z-]+$/.test(section))return false;
 const target=root.querySelector(`#m88-${cards[section] || section}`) || root.querySelector(`details[data-sec="${section}"]`);if(!target)return false;
 for(let d=target.closest?.('details');d;d=d.parentElement?.closest('details'))d.open=true;
 if('open' in target)target.open=true;
 const top=root.scrollTop+target.getBoundingClientRect().top-root.getBoundingClientRect().top-12;
 root.scrollTo({top:Math.max(0,top),behavior:reduced?'instant':'smooth'});
 return true;
}
// Async source updates retain the reader's current section and position.
const detailKey=d=>d.dataset.sec||d.dataset.feature||`${d.closest('details.sec')?.dataset.sec||'root'}:${d.querySelector(':scope > summary')?.textContent.replace(/\d[\d.,–]*/g,'#').trim()}`;
export function captureReadingPosition(el){
 const root=el.closest?.('#panel-body');if(!root)return null;
 const top=root.getBoundingClientRect().top;
 const sections=[...el.querySelectorAll('details[data-sec]')].filter(d=>!d.closest?.('[data-analysis-view]')?.hidden && d.getBoundingClientRect().height!==0);
 const anchor=sections.filter(s=>s.getBoundingClientRect().top<=top+40).at(-1);
 return {root,scrollTop:root.scrollTop,key:anchor?.dataset.sec,offset:anchor?anchor.getBoundingClientRect().top-top:0,expanded:new Map([...el.querySelectorAll('details')].map(d=>[detailKey(d),d.open]))};
}
export function restoreReadingPosition(el,state){
 if(!state)return;
 for(const d of el.querySelectorAll('details')){const key=detailKey(d);if(state.expanded.has(key))d.open=state.expanded.get(key);}
 const anchor=state.key?el.querySelector(`details[data-sec="${state.key}"]`):null;
 state.root.scrollTop=anchor?state.root.scrollTop+anchor.getBoundingClientRect().top-state.root.getBoundingClientRect().top-state.offset:state.scrollTop;
}
