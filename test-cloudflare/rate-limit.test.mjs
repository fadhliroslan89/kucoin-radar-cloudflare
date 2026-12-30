import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.mjs';
const old=globalThis.fetch;
after(()=>{globalThis.fetch=old;});
const urls=[];
globalThis.fetch=async input=>{
  const url=String(input);urls.push(url);
  if(url.includes('/symbols'))return Response.json({code:'200000',data:[{symbol:'BTC-USDT',quoteCurrency:'USDT',enableTrading:true}]});
  if(url.includes('/allTickers'))return new Response(JSON.stringify({code:'429000',msg:'Too many requests'}),{
    status:429,headers:{'gw-ratelimit-reset':'500','content-type':'application/json'}
  });
  throw new Error('unexpected '+url);
};
const env={ASSETS:{fetch:async()=>new Response('ok')}};
const ctx={waitUntil:()=>{}};
const req=p=>new Request('https://test.workers.dev'+p);
test('KuCoin 429 stops scan, reports explicit cooldown and NO TRADE',async()=>{
  const r=await worker.fetch(req('/api/status'),env,ctx);
  assert.equal(r.status,503);
  const d=await r.json();
  assert.equal(d.errorCode,'KUCOIN_RATE_LIMIT');
  assert.ok(d.retryAfterSeconds>=1);
  assert.equal(d.marketRisk.status,'NO_TRADE');
  assert.equal(d.marketRisk.allowBuys,false);
  assert.equal(d.buyAlertsEnabled,false);
  assert.equal(urls.filter(u=>u.includes('allTickers')).length,1);
});
test('repeated polls and diagnostic check honor cooldown without upstream hammering',async()=>{
  const second=await worker.fetch(req('/api/status'),env,ctx);
  const d=await second.json();
  assert.equal(second.status,503);
  assert.equal(d.errorCode,'KUCOIN_RATE_LIMIT');
  const p=await worker.fetch(req('/api/upstream-check'),env,ctx);
  assert.equal(p.status,200);
  const check=await p.json();
  assert.equal(check.worker,'ONLINE');
  assert.equal(check.upstreamState,'RATE_LIMITED');
  assert.ok(check.cooldownSeconds>0);
  assert.equal(urls.filter(u=>u.includes('allTickers')).length,1);
});
