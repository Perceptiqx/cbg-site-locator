// At most two live site jobs. Queued work is discarded when the selected pin closes.
let active=0;const queue=[];
export async function siteJob(work,signal) {
 signal?.throwIfAborted();
 if(active<2)active++;else await new Promise((resolve,reject)=>{
  const job={resolve:()=>{signal?.removeEventListener('abort',abort);resolve();}};
  const abort=()=>{const i=queue.indexOf(job);if(i>=0)queue.splice(i,1);reject(signal.reason);};
  queue.push(job);signal?.addEventListener('abort',abort,{once:true});
 });
 try{signal?.throwIfAborted();return await work();}finally{const next=queue.shift();if(next)next.resolve();else active--;}
}
