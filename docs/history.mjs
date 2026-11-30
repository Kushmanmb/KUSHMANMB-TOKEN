import {decimal,TOKEN,HOOK,USDC} from './chain.mjs';
export const KEY='kushmanmb:8453:reward-history:v1';
const scope=[TOKEN,HOOK,USDC].map(x=>x.toLowerCase()).join(':');
const uint=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(x);
export const empty=()=>({version:1,scope,rows:[],ranges:[]});
function cleanRow(r){
 if(!r||!/^0x[0-9a-f]{64}$/.test(r.transaction)||!/^0x[0-9a-f]{40}$/i.test(r.recipient)||!uint(r.raw)||BigInt(r.raw)===0n||BigInt(r.raw)>=2n**256n||!uint(r.logIndex)||!uint(r.transferIndex)||BigInt(r.transferIndex)>=BigInt(r.logIndex)||r.id!=='8453:'+r.transaction+':'+r.logIndex)throw Error('Invalid cached reward');
 return {id:r.id,transaction:r.transaction,recipient:r.recipient.toLowerCase(),raw:r.raw,logIndex:r.logIndex,transferIndex:r.transferIndex,usdc:decimal(r.raw,6),block:uint(r.block)?r.block:null};
}
function cleanRange(r){if(!r||!uint(r.start)||!uint(r.end)||BigInt(r.end)<BigInt(r.start))throw Error('Invalid coverage');return {start:r.start,end:r.end};}
export function mergeRanges(ranges){
 const sorted=ranges.map(cleanRange).sort((a,b)=>BigInt(a.start)<BigInt(b.start)?-1:BigInt(a.start)>BigInt(b.start)?1:0),out=[];
 for(const r of sorted){const last=out.at(-1);if(last&&BigInt(r.start)<=BigInt(last.end)+1n){if(BigInt(r.end)>BigInt(last.end))last.end=r.end;}else out.push({...r});}return out;
}
export function normalize(data){
 if(data?.version!==1||data.scope!==scope||!Array.isArray(data.rows)||!Array.isArray(data.ranges)||data.rows.length>5000||data.ranges.length>5000)throw Error('Invalid cache schema');
 const rows=new Map();for(const input of data.rows){const r=cleanRow(input),old=rows.get(r.id);if(old){if(old.block&&r.block&&old.block!==r.block)throw Error('Conflicting reward block');const block=old.block??r.block;if(JSON.stringify({...old,block})!==JSON.stringify({...r,block}))throw Error('Conflicting reward records');r.block=block;}rows.set(r.id,r);}
 return {...empty(),rows:[...rows.values()],ranges:mergeRanges(data.ranges)};
}
export function mergeHistory(previous,rows,coverage=null){const p=normalize(previous);return normalize({...p,rows:[...p.rows,...rows],ranges:coverage?[...p.ranges,coverage]:p.ranges});}
export function total(history){return decimal(normalize(history).rows.reduce((n,r)=>n+BigInt(r.raw),0n),6);}
export function load(storage){try{const raw=storage.getItem(KEY);return {history:raw?normalize(JSON.parse(raw)):empty(),warning:null};}catch{return {history:empty(),warning:'Cache unavailable or invalid; no cached data loaded.'};}}
export function save(storage,history){storage.setItem(KEY,JSON.stringify(normalize(history)));}

export function nextGap(history,start,end){const from=BigInt(start),to=BigInt(end);if(from<0n||to<from)throw Error('Invalid range');let cursor=from;for(const r of normalize(history).ranges){const a=BigInt(r.start),b=BigInt(r.end);if(b<cursor)continue;if(a>cursor){const stop=[to,a-1n,cursor+9999n].reduce((x,y)=>x<y?x:y);return {start:String(cursor),end:String(stop)};}cursor=b+1n;if(cursor>to)return null;}return {start:String(cursor),end:String(to<cursor+9999n?to:cursor+9999n)};}
export function cumulative(history){const groups=new Map();let undated=0n;for(const r of normalize(history).rows){if(r.block===null){undated+=BigInt(r.raw);continue;}groups.set(r.block,(groups.get(r.block)??0n)+BigInt(r.raw));}let sum=0n;const points=[...groups].sort((a,b)=>BigInt(a[0])<BigInt(b[0])?-1:1).map(([block,raw])=>({block,raw:String(sum+=raw),usdc:decimal(sum,6)}));return {points,undated:decimal(undated,6)};}
