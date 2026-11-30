import {empty,mergeHistory,total} from './history.mjs';
const block=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(x);
const delay=(ms,signal)=>new Promise((resolve,reject)=>{
 if(signal?.aborted){reject(Error('Scan stopped'));return;}
 const done=()=>{signal?.removeEventListener('abort',abort);resolve();};
 const timer=setTimeout(done,ms);
 function abort(){clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(Error('Scan stopped'));}
 signal?.addEventListener('abort',abort,{once:true});
});
export async function scanThroughWorker({start,end,token,fetcher=(...args)=>globalThis.fetch(...args),signal,onProgress=()=>{},sleep=delay}){
 if(!block(start)||!block(end)||BigInt(end)<BigInt(start)||BigInt(end)-BigInt(start)>=500n)throw Error('Choose 1 to 500 inclusive blocks');
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32,256}$/.test(token))throw Error('Enter a valid operator token');
 const from=BigInt(start),to=BigInt(end);let covered=null,unmatched=0,error=null,history=empty();
 for(let cursor=from;cursor<=to;){
  const stop=cursor+9n<to?cursor+9n:to;
  try{
   if(signal?.aborted)throw Error('Scan stopped');
   const r=await fetcher('/api/scan?start='+cursor+'&end='+stop,{method:'POST',headers:{Authorization:'Bearer '+token},credentials:'omit',cache:'no-store',redirect:'error',signal});
   if(r.status===401)throw Error('Operator token rejected');
   if(r.status===429)throw Error('Rate limit reached. Resume after at least 60 seconds.');
   if(!r.ok)throw Error('Worker scan HTTP '+r.status);
   const page=await r.json();
   if(page?.complete!==true)throw Error('Worker did not complete this batch');
   if(page.start!==String(cursor)||page.end!==String(stop)||page.coveredThrough!==String(stop)||page.error!==null||!Number.isSafeInteger(page.unmatched)||page.unmatched<0||page.unmatched>1000||!Array.isArray(page.rows)||page.rows.length>1000||page.rows.some(r=>!block(r?.block)||BigInt(r.block)<cursor||BigInt(r.block)>stop))throw Error('Invalid Worker scan response');
   const validated=mergeHistory(empty(),page.rows);
   if(total(validated)!==page.totalUSDC)throw Error('Invalid Worker scan total');
   history=mergeHistory(history,validated.rows,{start:String(cursor),end:String(stop)});
   covered=String(stop);unmatched+=page.unmatched;
   onProgress({covered,end,rows:validated.rows,range:{start:String(cursor),end:String(stop)}});
   cursor=stop+1n;
   if(cursor<=to)await sleep(7000,signal);
  }catch(e){error=signal?.aborted?'Scan stopped':e?.message==='Failed to fetch'?'Worker unavailable':e?.message??'Scan unavailable';break;}
 }
 return {start,end,coveredThrough:covered,complete:covered===end,error,unmatched,rows:history.rows,totalUSDC:total(history)};
}
