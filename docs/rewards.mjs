import {TOKEN,USDC,HOOK,TX,decimal} from './chain.mjs';
export const REWARD='0x35b5031218696db1dfd903223a47f38e66a1998e14a942a5d60fddaa49a685fc';
export const TRANSFER='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
const hex=(v,n)=>typeof v==='string'&&new RegExp('^0x[0-9a-f]{'+n+'}$','i').test(v);
const addr=w=>hex(w,64)&&/^0x0{24}/i.test(w)?'0x'+w.slice(-40):null;
export function reconcile(receipt){
 if(receipt?.status!=='0x1'||!hex(receipt.transactionHash,64)||!Array.isArray(receipt.logs))throw Error('Invalid successful receipt');
 const logs=receipt.logs.filter(l=>l&&!l.removed&&eq(l.transactionHash,receipt.transactionHash)&&/^0x[0-9a-f]+$/i.test(l.logIndex)).sort((a,b)=>BigInt(a.logIndex)<BigInt(b.logIndex)?-1:1);
 const seen=new Set(),rows=[];let window=[];
 for(const l of logs){const index=BigInt(l.logIndex).toString();if(seen.has(index))throw Error('Duplicate receipt log');seen.add(index);
 if(eq(l.address,HOOK)&&eq(l.topics?.[0],REWARD)){
  const preceding=window;window=[];
  if(l.topics.length!==1||!hex(l.data,1088))continue;
  const w=i=>'0x'+l.data.slice(2+i*64,66+i*64);
  const coin=addr(w(0)),currency=addr(w(1)),recipient=addr(w(2));
  if(!eq(coin,TOKEN)||!eq(currency,USDC)||!recipient||eq(recipient,'0x'+'0'.repeat(40)))continue;
  const amount=BigInt(w(7));if(amount===0n)continue;
  // Exclude ambiguous overlapping referral recipients and non-currency creator rewards.
  const overlap=[3,4,5,6].some(i=>eq(addr(w(i)),recipient));
  const matches=preceding.filter(t=>eq(t.address,USDC)&&t.topics?.length===3&&eq(t.topics[0],TRANSFER)&&eq(addr(t.topics[1]),HOOK)&&eq(addr(t.topics[2]),recipient)&&hex(t.data,64)&&BigInt(t.data)===amount);
  if(overlap||BigInt(w(8))!==0n||matches.length!==1)continue;
  rows.push({id:'8453:'+receipt.transactionHash.toLowerCase()+':'+index,transaction:receipt.transactionHash.toLowerCase(),logIndex:index,transferIndex:BigInt(matches[0].logIndex).toString(),recipient,block:/^0x[0-9a-f]+$/i.test(receipt.blockNumber)?BigInt(receipt.blockNumber).toString():null,raw:amount.toString(),usdc:decimal(amount,6)});
 }else window.push(l);
 }return rows;
}
export async function verifyHistorical(fetcher=fetch){
 let id=0;async function rpc(method,params=[]){const i=++id;const response=await fetcher('https://mainnet.base.org',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:i,method,params}),signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('RPC unavailable');const r=await response.json();if(r.id!==i||r.error||r.result==null)throw Error('Invalid RPC response');return r.result;}
 if(BigInt(await rpc('eth_chainId'))!==8453n)throw Error('Wrong chain');
 const receipt=await rpc('eth_getTransactionReceipt',[TX]);if(!eq(receipt.transactionHash,TX)||BigInt(receipt.blockNumber)!==40990542n)throw Error('Unexpected receipt');
 return reconcile(receipt);
}
export function rewardCSV(rows){const unique=new Map(rows.map(r=>[r.id,r]));return 'chain,transaction,event_log,transfer_log,recipient,usdc\n'+[...unique.values()].map(r=>[8453,r.transaction,r.logIndex,r.transferIndex,r.recipient,r.usdc].join(',')).join('\n')+'\n';}
