import {createHmac,timingSafeEqual} from 'node:crypto';
const COOKIE='cbg_research_session';
const sign=v=>createHmac('sha256',process.env.RESEARCH_PASSCODE||'disabled').update(v).digest('base64url');
export function validPass(value) {const expected=process.env.RESEARCH_PASSCODE;if(!expected||typeof value!=='string')return false;const a=Buffer.from(value),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);}
export function sessionCookie(now=Date.now()) {const payload=String(now+8*3600000);return `${COOKIE}=${payload}.${sign(payload)}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=28800`;}
export function authenticated(request,now=Date.now()) {
  if(validPass(request.headers.get('x-research-passcode')))return true;
  if(!process.env.RESEARCH_PASSCODE)return false;
  const token=request.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if(!token)return false;const [expiry,mac,...rest]=token.split('.');if(rest.length||!/^\d{13}$/.test(expiry)||+expiry<=now||+expiry>now+8*3600000)return false;
  const expected=sign(expiry),a=Buffer.from(mac||''),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);
}
