import {json,fail} from './_lib/util.js';
import {authenticated,validPass,sessionCookie} from './_lib/research-auth.js';
export const GET=request=>json({unlocked:authenticated(request)});
const attempts=new Map();
export async function POST(request) {
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return fail('Same-origin research required',403);
 const key=request.headers.get('x-forwarded-for')?.split(',')[0]||'shared',now=Date.now(),a=attempts.get(key);
 if(a&&now-a.t<900000&&a.n>=10)return fail('Too many unlock attempts. Try again later.',429);
 if(attempts.size>1000)for(const [k,v] of attempts)if(now-v.t>=900000)attempts.delete(k);
 attempts.set(key,a&&now-a.t<900000?{t:a.t,n:a.n+1}:{t:now,n:1});
 let d;try{d=await request.json();}catch{return fail('JSON required');}
 if(!validPass(d?.passcode))return fail('Wrong or missing passcode.',401);
 attempts.delete(key);const r=json({unlocked:true});r.headers.set('set-cookie',sessionCookie());return r;
}
