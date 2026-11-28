import {json} from './_lib/util.js';
export async function GET(){return json({research:{openai:!!process.env.OPENAI_API_KEY,anthropic:!!process.env.ANTHROPIC_API_KEY,passcode:!!process.env.RESEARCH_PASSCODE},refresh:{gobardhan:true,megha:true},keysStored:'server-environment-only'});}
