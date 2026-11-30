import {scanRewards} from '../docs/scanner.mjs';
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra}});
const validBlock=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(x);
function transportFailure(error){
 const message=String(error?.message??'');
 if(error?.name==='TimeoutError'||error?.name==='AbortError'||/timed?\s*out|timeout/i.test(message))return 'timeout';
 if(/certificate|\bTLS\b|\bSSL\b/i.test(message))return 'tls';
 if(/DNS|ENOTFOUND|EAI_AGAIN|resolve host/i.test(message))return 'dns';
 if(/illegal invocation/i.test(message))return 'runtime-binding';
 if(/internal error/i.test(message))return 'runtime-internal';
 if(/ECONN|connection|socket/i.test(message))return 'connection';
 if(/redirect/i.test(message))return 'redirect';
 return 'unknown-transport';
}
async function authorized(request,secret){
 const value=request.headers.get('Authorization')??'';
 if(typeof secret!=='string'||secret.length<32||secret.length>256||value.length>263||!value.startsWith('Bearer '))return false;
 const encoder=new TextEncoder();
 const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(value.slice(7))),crypto.subtle.digest('SHA-256',encoder.encode(secret))]);
 const x=new Uint8Array(a),y=new Uint8Array(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
export async function handle(request,env,upstream=(...args)=>globalThis.fetch(...args)){
 const url=new URL(request.url);
 if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
 if(url.pathname==='/api/health'&&request.method==='GET')return json({ok:true,chain:8453,scanAccess:'operator-only'});
 if(url.pathname!=='/api/scan')return json({error:'Not found'},404);
 if(request.method!=='POST')return json({error:'Method not allowed'},405,{Allow:'POST'});
 const origin=request.headers.get('Origin');
 if(origin&&origin!==url.origin)return json({error:'Origin denied'},403);
 if(!env.ALCHEMY_API_KEY||!env.SCAN_OPERATOR_TOKEN||!env.SCAN_LIMITER)return json({error:'Scanner not configured'},503);
 if(!await authorized(request,env.SCAN_OPERATOR_TOKEN))return json({error:'Unauthorized'},401);
 const start=url.searchParams.get('start'),end=url.searchParams.get('end');
 if([...url.searchParams.keys()].length!==2||!validBlock(start)||!validBlock(end)||BigInt(end)<BigInt(start)||BigInt(end)-BigInt(start)>=10n)return json({error:'Choose 1 to 10 inclusive blocks'},400);
 let stage='rate-limit',upstreamStatus=null,transport=null,redirectTarget=null;
 try{
  const limit=await env.SCAN_LIMITER.limit({key:'operator-scan'});
  if(!limit.success)return json({error:'Scan rate limit reached'},429,{'Retry-After':'60'});
  stage='scan-initialization';
  let calls=0;
  const result=await scanRewards({start,end,batchSize:10,fetcher:async(_,options)=>{
   if(++calls>12)throw Error('Upstream request budget reached');
   const method=JSON.parse(options.body).method;
   stage=method;upstreamStatus=null;transport=null;redirectTarget=null;
   try{
    const endpoint='https://base-mainnet.g.alchemy.com/v2/'+encodeURIComponent(env.ALCHEMY_API_KEY);
    const response=await upstream(endpoint,{...options,redirect:'manual'});
    upstreamStatus=response.status??null;
    if(upstreamStatus>=300&&upstreamStatus<400){
     transport='redirect';
     const location=response.headers?.get('Location');
     redirectTarget='missing-or-invalid';
     if(location){try{redirectTarget=new URL(location,endpoint).origin===new URL(endpoint).origin?'same-origin':'different-origin';}catch{}}
     throw Error('Upstream redirect blocked');
    }
    return response;
   }catch(error){transport??=transportFailure(error);throw Error('Upstream unavailable');}
  }});
  if(!result.complete)return json({...result,error:'Scan incomplete; see diagnostic stage',stage,upstreamStatus,...(transport?{transport}:{}),...(redirectTarget?{redirectTarget}:{})});
  return json(result);
 }catch{return json({error:'Scan unavailable',stage,upstreamStatus,...(transport?{transport}:{}),...(redirectTarget?{redirectTarget}:{})},502);}
}
export default {fetch(request,env){return handle(request,env);}};
