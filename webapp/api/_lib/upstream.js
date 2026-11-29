import {AsyncLocalStorage} from 'node:async_hooks';
const context=new AsyncLocalStorage();
let active=0;const queue=[];
export const requestSignal=()=>context.getStore();
export const withRequestBudget=(work,ms=45000,signal)=>context.run(AbortSignal.any([AbortSignal.timeout(ms),signal].filter(Boolean)),work);
export async function upstream(work,signal=requestSignal()) {
  signal?.throwIfAborted();
  if(active<2)active++;else await new Promise((resolve,reject)=>{
    const entry={resolve:()=>{signal?.removeEventListener('abort',abort);resolve();}};
    const abort=()=>{const i=queue.indexOf(entry);if(i>=0)queue.splice(i,1);reject(signal.reason);};
    queue.push(entry);signal?.addEventListener('abort',abort,{once:true});
  });
  try{signal?.throwIfAborted();return await work(signal);}finally{const next=queue.shift();if(next)next.resolve();else active--;}
}
