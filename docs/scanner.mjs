import {TOKEN,HOOK,USDC,decimal} from './chain.mjs';
import {REWARD,reconcile} from './rewards.mjs';
const eq=(a,b)=>typeof a==='string'&&a.toLowerCase()===b.toLowerCase();
const quantity=n=>'0x'+n.toString(16);
const addressWord=a=>a.slice(2).toLowerCase().padStart(64,'0');
const isQuantity=x=>typeof x==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(x);
export async function scanRewards({start,end,fetcher=fetch,batchSize=500,onProgress=()=>{},sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>500)throw Error('Batch size must be an integer from 1 to 500');
 const span=BigInt(batchSize)-1n;
 const from=BigInt(start),to=BigInt(end);
 if(from<0n||to<from||to-from>=10000n)throw Error('Choose an inclusive range of at most 10,000 blocks');
 let id=0;
 async function rpc(method,params=[]){
  for(let attempt=0;attempt<3;attempt++){
   const requestId=++id;
   const res=await fetcher('https://mainnet.base.org',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params}),signal:AbortSignal.timeout(12000)});
   if(res.status===429){
    const retry=res.headers?.get('Retry-After');
    const seconds=retry==null?NaN:Number(retry);
    const delay=retry==null?1000*2**attempt:Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(retry)-Date.now());
    if(attempt===2||!Number.isFinite(delay)||delay>10000)throw Error(method+' rate limited (HTTP 429); retry later or use a supported RPC provider');
    await sleep(Math.max(1000*2**attempt,delay));continue;
   }
   if(!res.ok)throw Error(method+' HTTP '+(res.status??'failure'));
   const r=await res.json();
   if(r.id!==requestId)throw Error(method+' invalid RPC response');
   if(r.error?.code===-32011)throw Error(method+' request limit reached (RPC -32011); retry later');
   if(r.error||r.result==null)throw Error(method+' RPC error');
   return r.result;
  }
  throw Error(method+' retry limit reached');
 }
 if(BigInt(await rpc('eth_chainId'))!==8453n)throw Error('Wrong chain');
 const final=await rpc('eth_getBlockByNumber',['finalized',false]);
 if(!isQuantity(final?.number)||to>BigInt(final.number))throw Error('Range must end at or before finalized block');
 const rows=new Map(),unmatched=new Set();let covered=from-1n,error=null;
 for(let cursor=from;cursor<=to;){
  const stop=cursor+span<to?cursor+span:to;
  try{
   const logs=await rpc('eth_getLogs',[{address:HOOK,topics:[REWARD],fromBlock:quantity(cursor),toBlock:quantity(stop)}]);
   if(!Array.isArray(logs)||logs.length>=1000)throw Error('Log result too large or invalid');
   const candidates=new Map();
   for(const l of logs){
    if(!l||l.removed||!eq(l.address,HOOK)||!eq(l.topics?.[0],REWARD)||!isQuantity(l.blockNumber)||BigInt(l.blockNumber)<cursor||BigInt(l.blockNumber)>stop||!isQuantity(l.logIndex)||!/^0x[0-9a-f]{64}$/i.test(l.blockHash)||l.topics.length!==1||!/^0x[0-9a-f]{64}$/i.test(l.transactionHash)||!/^0x[0-9a-f]{1088}$/i.test(l.data))throw Error('Malformed reward log');
    if(l.data.slice(2,66).toLowerCase()!==addressWord(TOKEN))continue;
    if(l.data.slice(66,130).toLowerCase()!==addressWord(USDC)||BigInt('0x'+l.data.slice(450,514))===0n)continue;
    const key=l.transactionHash.toLowerCase()+':'+BigInt(l.logIndex);
    const previous=candidates.get(key);if(previous&&(!eq(previous.data,l.data)||!eq(previous.blockHash,l.blockHash)))throw Error('Conflicting event');candidates.set(key,l);
   }
   const groups=new Map();for(const l of candidates.values()){const hash=l.transactionHash.toLowerCase();if(!groups.has(hash))groups.set(hash,[]);groups.get(hash).push(l);}
   if(groups.size>50)throw Error('Too many receipts; reduce block range');
   const pageRows=new Map(),pageUnmatched=new Set();
   for(const [hash,events] of groups){
    const receipt=await rpc('eth_getTransactionReceipt',[hash]);
    if(!eq(receipt.transactionHash,hash)||events.some(l=>!eq(receipt.blockHash,l.blockHash)||BigInt(receipt.blockNumber)!==BigInt(l.blockNumber)))throw Error('Receipt block mismatch');
    if(!Array.isArray(receipt.logs)||events.some(l=>!receipt.logs.some(t=>eq(t.address,l.address)&&eq(t.transactionHash,l.transactionHash)&&eq(t.blockHash,l.blockHash)&&t.logIndex===l.logIndex&&eq(t.data,l.data)&&t.topics?.length===1&&eq(t.topics[0],REWARD))))throw Error('Receipt event mismatch');const matched=reconcile(receipt);
    for(const l of events){const key='8453:'+hash+':'+BigInt(l.logIndex);const row=matched.find(r=>r.id===key);if(row)pageRows.set(key,row);else pageUnmatched.add(key);}
   }
   for(const [key,row] of pageRows)rows.set(key,row);
   for(const key of pageUnmatched)unmatched.add(key);
   covered=stop;onProgress({covered:covered.toString(),end:to.toString()});cursor=stop+1n;
  }catch(e){error=e.message;break;}
 }
 const records=[...rows.values()];
 return {start:from.toString(),end:to.toString(),coveredThrough:covered>=from?covered.toString():null,complete:covered===to,error,unmatched:unmatched.size,rows:records,totalUSDC:decimal(records.reduce((n,r)=>n+BigInt(r.raw),0n),6)};
}
