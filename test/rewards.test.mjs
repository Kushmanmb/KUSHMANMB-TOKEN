import test from 'node:test';
import assert from 'node:assert/strict';
import {TOKEN,OWNER,HOOK,USDC,TX} from '../docs/chain.mjs';
import {REWARD,TRANSFER,reconcile,rewardCSV} from '../docs/rewards.mjs';
import {scanRewards} from '../docs/scanner.mjs';
const word=n=>BigInt(n).toString(16).padStart(64,'0');
const aw=a=>a.slice(2).toLowerCase().padStart(64,'0');
const block=40990542,blockHash='0x'+'ab'.repeat(32);
const base={transactionHash:TX,blockNumber:'0x'+block.toString(16),blockHash,removed:false};
function fixture(coin=TOKEN){
 const transfer={...base,address:USDC,logIndex:'0x406',topics:[TRANSFER,'0x'+aw(HOOK),'0x'+aw(OWNER)],data:'0x'+word(1)};
 const reward={...base,address:HOOK,logIndex:'0x408',topics:[REWARD],data:'0x'+[aw(coin),aw(USDC),aw(OWNER),word(0),word(0),word(0),word(0),word(1),...Array(9).fill(word(0))].join('')};
 return {...base,status:'0x1',logs:[transfer,reward]};
}
test('documented reward shape reconciles one raw USDC unit',()=>{const rows=reconcile(fixture());assert.equal(rows.length,1);assert.equal(rows[0].usdc,'0.000001');assert.equal(rows[0].logIndex,'1032');assert.equal(rows[0].transferIndex,'1030');});
test('other coin is excluded despite matching transfer',()=>assert.deepEqual(reconcile(fixture(OWNER)),[]));
test('missing transfer is not revenue',()=>{const r=fixture();r.logs.shift();assert.deepEqual(reconcile(r),[]);});
test('duplicate receipt logs are rejected',()=>{const r=fixture();r.logs.push(r.logs[0]);assert.throws(()=>reconcile(r),/Duplicate/);});
test('ambiguous transfers are not counted',()=>{const r=fixture();r.logs.push({...r.logs[0],logIndex:'0x407'});assert.deepEqual(reconcile(r),[]);});
test('failed receipts are rejected',()=>assert.throws(()=>reconcile({...fixture(),status:'0x0'})));
test('CSV deduplicates verified rows',()=>{const rows=reconcile(fixture());assert.equal(rewardCSV([...rows,...rows]).trim().split('\n').length,2);});
function mock(handler){return async(url,options)=>{const q=JSON.parse(options.body);assert.equal(url,'https://mainnet.base.org');const result=await handler(q);return {ok:true,json:async()=>({id:q.id,result})};};}
test('scanner deduplicates repeated events and reports coverage',async()=>{const r=fixture();const fetcher=mock(q=>{switch(q.method){case 'eth_chainId':return '0x2105';case 'eth_getBlockByNumber':return {number:'0x'+(block+1000).toString(16)};case 'eth_getLogs':return [r.logs[1],r.logs[1]];case 'eth_getTransactionReceipt':return r;default:throw Error('Unexpected RPC');}});const s=await scanRewards({start:block,end:block,fetcher});assert.equal(s.complete,true);assert.equal(s.rows.length,1);assert.equal(s.totalUSDC,'0.000001');assert.equal(s.coveredThrough,String(block));});
test('scanner preserves only completed page coverage on RPC failure',async()=>{let pages=0;const fetcher=mock(q=>{if(q.method==='eth_chainId')return '0x2105';if(q.method==='eth_getBlockByNumber')return {number:'0x'+(block+1000).toString(16)};if(q.method==='eth_getLogs'){if(++pages===2)throw Error('Rate limit');return [];}throw Error('Unexpected RPC');});const s=await scanRewards({start:block,end:block+500,fetcher});assert.equal(s.complete,false);assert.equal(s.coveredThrough,String(block+499));assert.equal(s.error,'Rate limit');});
test('scanner rejects excessive range before network access',async()=>{await assert.rejects(scanRewards({start:0,end:10000,fetcher:()=>{throw Error('Unexpected network');}}),/10,000/);});
test('scanner rejects wrong chain',async()=>{await assert.rejects(scanRewards({start:block,end:block,fetcher:mock(()=> '0x1')}),/Wrong chain/);});

test('scanner retries HTTP 429 with bounded backoff and preserves incomplete coverage',async()=>{let attempts=0;const delays=[];const fetcher=async(_,options)=>{const q=JSON.parse(options.body);if(q.method==='eth_getLogs'){attempts++;return {ok:false,status:429,headers:{get:()=> '2'}};}const result=q.method==='eth_chainId'?'0x2105':{number:'0x'+(block+1000).toString(16)};return {ok:true,json:async()=>({id:q.id,result})};};const s=await scanRewards({start:block,end:block,fetcher,sleep:async ms=>delays.push(ms)});assert.equal(attempts,3);assert.deepEqual(delays,[2000,2000]);assert.equal(s.complete,false);assert.equal(s.coveredThrough,null);assert.match(s.error,/eth_getLogs rate limited/);});
test('scanner stops rather than ignoring a long Retry-After',async()=>{let attempts=0;const fetcher=async(_,options)=>{const q=JSON.parse(options.body);if(q.method==='eth_getLogs'){attempts++;return {ok:false,status:429,headers:{get:()=> '120'}};}const result=q.method==='eth_chainId'?'0x2105':{number:'0x'+(block+1000).toString(16)};return {ok:true,json:async()=>({id:q.id,result})};};const s=await scanRewards({start:block,end:block,fetcher,sleep:()=>{throw Error('Should not retry');}});assert.equal(attempts,1);assert.equal(s.complete,false);assert.match(s.error,/HTTP 429/);});

test('provider-specific batch sizing covers range in ten-block pages',async()=>{const ranges=[];const fetcher=mock(q=>{if(q.method==='eth_chainId')return '0x2105';if(q.method==='eth_getBlockByNumber')return {number:'0x'+(block+1000).toString(16)};if(q.method==='eth_getLogs'){ranges.push([BigInt(q.params[0].fromBlock),BigInt(q.params[0].toBlock)]);return [];}throw Error('Unexpected RPC');});const s=await scanRewards({start:block,end:block+20,batchSize:10,fetcher});assert.equal(s.complete,true);assert.deepEqual(ranges,[[BigInt(block),BigInt(block+9)],[BigInt(block+10),BigInt(block+19)],[BigInt(block+20),BigInt(block+20)]]);});
test('invalid batch size rejected before RPC',async()=>{await assert.rejects(scanRewards({start:0,end:1,batchSize:0,fetcher:()=>{throw Error('Unexpected network');}}),/Batch size/);});
