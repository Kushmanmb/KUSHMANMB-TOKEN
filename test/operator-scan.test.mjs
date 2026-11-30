import test from 'node:test';
import assert from 'node:assert/strict';
import {scanThroughWorker} from '../docs/operator-scan.mjs';
const token='test-operator-token-12345678901234567890';
const start='40990540',end='40990560';
const options={start,end,token,sleep:async()=>{}};
function page(url,overrides={}){
 const q=new URL(url,'https://example.test').searchParams;
 return new Response(JSON.stringify({start:q.get('start'),end:q.get('end'),coveredThrough:q.get('end'),complete:true,error:null,unmatched:0,rows:[],totalUSDC:'0.000000',...overrides}));
}
test('operator browser scan batches requests and paces between them',async()=>{const ranges=[],waits=[],progress=[];const result=await scanThroughWorker({...options,sleep:async ms=>waits.push(ms),onProgress:p=>progress.push(p.covered),fetcher:async(url,opts)=>{assert.ok(url.startsWith('/api/scan?'));assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');ranges.push(url);return page(url);}});assert.equal(result.complete,true);assert.deepEqual(ranges,['/api/scan?start=40990540&end=40990549','/api/scan?start=40990550&end=40990559','/api/scan?start=40990560&end=40990560']);assert.deepEqual(waits,[7000,7000]);assert.deepEqual(progress,['40990549','40990559','40990560']);});
test('operator scan retains completed coverage when rate limited',async()=>{let calls=0;const r=await scanThroughWorker({...options,fetcher:async url=>++calls===1?page(url):new Response(null,{status:429})});assert.equal(r.complete,false);assert.equal(r.coveredThrough,'40990549');assert.match(r.error,/Rate limit/);assert.equal(calls,2);});
test('operator scan stops on invalid credentials',async()=>{const r=await scanThroughWorker({...options,fetcher:async()=>new Response(null,{status:401})});assert.equal(r.coveredThrough,null);assert.match(r.error,/token rejected/);});
test('operator scan rejects invalid response coverage and totals',async()=>{for(const fields of [{coveredThrough:'40990550'},{totalUSDC:'1.000000'},{complete:false}]){const r=await scanThroughWorker({...options,fetcher:async url=>page(url,fields)});assert.equal(r.complete,false);assert.equal(r.coveredThrough,null);}});
test('operator scan stops after a completed page on cancellation',async()=>{const controller=new AbortController();let calls=0;const r=await scanThroughWorker({...options,signal:controller.signal,onProgress:()=>controller.abort(),fetcher:async url=>{calls++;return page(url);}});assert.equal(calls,1);assert.equal(r.coveredThrough,'40990549');assert.equal(r.error,'Scan stopped');});
test('operator scan rejects oversized ranges and missing credentials before network',async()=>{const never=()=>{throw Error('Unexpected network');};await assert.rejects(scanThroughWorker({...options,end:'40991040',fetcher:never}),/500/);await assert.rejects(scanThroughWorker({...options,token:'',fetcher:never}),/operator token/);});
