export const TOKEN='0xE0fe07F1DB692f4ae87FfD7D35447C03d28aeD4E';
export const OWNER='0x1Ff3D91737E5b0d8aaA0A5F652F86e9C36675ceC';
export const USDC='0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const HOOK='0xC8d077444625eB300A427a6dfB2b1DBf9b159040';
export const POOL='0x0e6a14b4663204201a35cd542c5064017344419d21c13c3b375c9eb04b32fb20';
export const STATE='0xa3c0c9b65bad0b08107aa264b0f3db444b867a71';
export const TX='0xd15c8baa9a463840d00a95792b03e504ba58ee0d549be583b8faa926a28ee5b6';
export function decimal(n,d){const s=BigInt(n).toString().padStart(d+1,'0');return d?s.slice(0,-d)+'.'+s.slice(-d):s;}
export function price(sqrt){const s=BigInt(sqrt);if(s<=0n)throw Error('Invalid pool price');return decimal((2n**192n*10n**30n)/(s*s),18);}
export const snapshot={sqrt:'363867432270188741732657866382969977632',liquidity:'1045534025557701',balance:'9945713462923045698726006',reward:'1'};
export function decodeString(hex){if(!/^0x[0-9a-f]+$/i.test(hex)||hex.length<130)throw Error('Invalid ABI string');const offset=Number(BigInt('0x'+hex.slice(2,66)))*2+2;if(!Number.isSafeInteger(offset)||offset<66||offset+64>hex.length)throw Error('Invalid offset');const length=Number(BigInt('0x'+hex.slice(offset,offset+64)));if(!Number.isSafeInteger(length)||length>256||offset+64+2*length>hex.length)throw Error('Invalid length');return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(hex.slice(offset+64,offset+64+2*length).match(/../g)||[],x=>parseInt(x,16)));}
export async function readState(fetcher=fetch){let id=0;async function rpc(method,params=[]){const requestId=++id;const response=await fetcher('https://mainnet.base.org',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params}),signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('RPC unavailable');const data=await response.json();if(data.error||data.id!==requestId||typeof data.result!=='string')throw Error('Invalid RPC response');return data.result;}
if(BigInt(await rpc('eth_chainId'))!==8453n)throw Error('Wrong chain');const block=await rpc('eth_blockNumber');if(!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(block))throw Error('Invalid block number');const code=await rpc('eth_getCode',[TOKEN,block]);if(!/^0x(?:[0-9a-f]{2})+$/i.test(code))throw Error('Token contract code unavailable');const call=(data,to=TOKEN)=>rpc('eth_call',[{to,data},block]);const [name,symbol,decimals,supply,balance]=await Promise.all([call('0x06fdde03'),call('0x95d89b41'),call('0x313ce567'),call('0x18160ddd'),call('0x70a08231'+OWNER.slice(2).padStart(64,'0'))]);if(![decimals,supply,balance].every(x=>/^0x[0-9a-f]{64}$/i.test(x)))throw Error('Invalid token ABI word');if(BigInt(decimals)!==18n)throw Error('Unexpected decimals');const identity=await readIdentity(call);let pool=null;try{if(identity.poolMatch!==true)throw Error('Pool configuration not confirmed');const [slot,liq]=await Promise.all([call('0xc815641c'+POOL.slice(2),STATE),call('0xfa6793d5'+POOL.slice(2),STATE)]);pool=decodePool(slot,liq);}catch{}return {identity,pool,block:BigInt(block).toString(),name:decodeString(name),symbol:decodeString(symbol),supply:decimal(BigInt(supply),18),balance:decimal(BigInt(balance),18)};}

export function decodePool(slot,liquidity){
 if(!/^0x[0-9a-f]{256}$/i.test(slot)||!/^0x[0-9a-f]{64}$/i.test(liquidity))throw Error('Invalid pool response');
 const w=i=>BigInt('0x'+slot.slice(2+i*64,66+i*64));
 const sqrt=w(0),raw=BigInt(liquidity),tick=w(1),fee=w(3),protocol=w(2);
 const signed=tick>=2n**255n?tick-2n**256n:tick;
 if(sqrt===0n||sqrt>=2n**160n||raw>=2n**128n||signed< -887272n||signed>887272n||fee>1000000n||protocol>=2n**24n)throw Error('Invalid pool values');
 return {price:price(sqrt),liquidity:raw.toString(),tick:signed.toString(),lpFee:decimal(fee,4),protocolFeeRaw:protocol.toString()};
}

export const MANAGER='0x498581fF718922c3f8e6A244956aF099B2652b2b';
export function decodeAddress(value){if(!/^0x0{24}[0-9a-f]{40}$/i.test(value))throw Error('Invalid ABI address');return '0x'+value.slice(-40).toLowerCase();}
export function decodePoolKey(value){if(!/^0x[0-9a-f]{320}$/i.test(value))throw Error('Invalid pool key');const w=i=>'0x'+value.slice(2+i*64,66+i*64);const fee=BigInt(w(2)),tick=BigInt.asIntN(256,BigInt(w(3)));if(fee>16777215n||tick<=0n||tick>8388607n)throw Error('Invalid pool key values');return {currency0:decodeAddress(w(0)),currency1:decodeAddress(w(1)),fee:Number(fee),tickSpacing:Number(tick),hook:decodeAddress(w(4))};}
export function matchesRecordedPool(key,manager){return key.currency0===USDC.toLowerCase()&&key.currency1===TOKEN.toLowerCase()&&key.fee===10000&&key.tickSpacing===200&&key.hook===HOOK.toLowerCase()&&manager===MANAGER.toLowerCase();}
export async function readIdentity(call){const safe=async(fn)=>{try{return await fn();}catch{return null;}};const [key,manager,payout,uri,owner,quoteDecimals]=await Promise.all([safe(async()=>decodePoolKey(await call('0x683e76e0'))),safe(async()=>decodeAddress(await call('0xdc4c90d3'))),safe(async()=>decodeAddress(await call('0x3fb80b15'))),safe(async()=>decodeString(await call('0xe8a3d485'))),safe(async()=>{const x=await call('0x2f54bf6e'+OWNER.slice(2).padStart(64,'0'));if(!/^0x[0-9a-f]{64}$/i.test(x)||BigInt(x)>1n)throw Error('Invalid bool');return BigInt(x)===1n;}),safe(async()=>BigInt(await call('0x313ce567',USDC))===6n)]);return {key,manager,payout,uri,owner,quoteDecimals,poolMatch:key&&manager&&quoteDecimals!==null?matchesRecordedPool(key,manager)&&quoteDecimals:null};}
