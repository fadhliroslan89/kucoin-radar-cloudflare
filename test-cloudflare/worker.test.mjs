import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import worker,{selected,validTickers,normalizedCandles} from '../src/worker.mjs';
const originalFetch=globalThis.fetch;
after(()=>{globalThis.fetch=originalFetch});
const date=Date.now();
function kucoinBars(symbol='BTC-USDT'){
 const t=Math.floor(date/60000)*60;
 return Array.from({length:56},(_,i)=>{
  const start=t-i*60,open=100+(55-i)*0.02,close=open+0.01;
  return [String(start),String(open),String(close),String(close+.03),String(open-.03),'100','10000'];
 });
}
const symbols=[{symbol:'BTC-USDT',quoteCurrency:'USDT',enableTrading:true},{symbol:'SOL-USDT',quoteCurrency:'USDT',enableTrading:true},{symbol:'XMR-USDT',quoteCurrency:'USDT',enableTrading:true},{symbol:'FAKE-USDT',quoteCurrency:'USDT',enableTrading:false}];
const tickers=symbols.map((s,i)=>({symbol:s.symbol,last:String(100+i),buy:String(100+i-0.01),sell:String(100+i+0.01),volValue:String((i+1)*10000000),changeRate:'0.012'}));
globalThis.fetch=async input=>{
 const u=String(input);
 if(u.includes('/api/v2/symbols'))return Response.json({code:'200000',data:symbols});
 if(u.includes('/allTickers'))return Response.json({code:'200000',data:{time:Date.now(),ticker:tickers}});
 if(u.includes('/candles'))return Response.json({code:'200000',data:kucoinBars()});
 throw new Error('unexpected upstream '+u);
};
const env={ASSETS:{fetch:async req=>new Response('<h1>Original UI</h1>',{headers:{'content-type':'text/html'}})}};
const ctx={waitUntil:()=>{}};
const req=path=>new Request('https://kucoin-radar-cloudflare.test'+path);
const json=async path=>{const r=await worker.fetch(req(path),env,ctx);return [r.status,await r.json()];};
test('disabled symbol excluded',()=>{
 const data=validTickers({ticker:tickers},symbols);
 assert.equal(data.allowed.has('FAKE-USDT'),false);
 assert.equal(data.tickers.length,3);
});
test('selection is bounded',()=>assert.ok(selected(tickers).length<=18));
test('chart normalizer rejects corrupt values',()=>{
 assert.equal(normalizedCandles([['0','1','1','1','1','1'],['99','10','11','12','9','3']],30).length,1);
});
test('Cloudflare status is research-only NO_TRADE and Telegram is paused',async()=>{
 const [code,d]=await json('/api/status');
 assert.equal(code,200);assert.equal(d.marketRisk.status,'NO_TRADE');
 assert.equal(d.marketRisk.allowBuys,false);assert.equal(d.buyAlertsEnabled,false);
 assert.equal(d.telegramEnabled,false);assert.equal(d.pairs,3);
 assert.ok(d.rows.every(r=>r.status!=='BUY'));
});
test('widget honors 70+ selection and fail-closed gate',async()=>{
 const [code,d]=await json('/api/widget/summary');
 assert.equal(code,200); assert.equal(d.risk.buyAllowed,false);
 assert.ok(d.top.every(r=>r.score>=70));
});
test('upstream-check confirms ticker and symbols without deep scan',async()=>{
 const [code,d]=await json('/api/upstream-check');
 assert.equal(code,200);assert.equal(d.worker,'ONLINE');
 assert.equal(d.kucoinSymbols.ok,true);assert.equal(d.kucoinTickers.ok,true);
 assert.equal(d.kucoinSymbols.activeUsdtCount,3);
 assert.equal(d.kucoinTickers.tickerCount,4);
 assert.equal(d.marketRisk.allowBuys,false);
});
test('invalid and non-active symbol are rejected',async()=>{
 assert.equal((await json('/api/price?symbol=bad'))[0],400);
 assert.equal((await json('/api/price?symbol=FAKE-USDT'))[0],404);
});
test('chart and PaperLab price remain readable',async()=>{
 const [code,p]=await json('/api/price?symbol=BTC-USDT');
 assert.equal(code,200);assert.equal(p.symbol,'BTC-USDT');
 const [status,chart]=await json('/api/chart?symbol=BTC-USDT&tf=1m');
 assert.equal(status,200);assert.ok(chart.candles.length>0);
});
test('PaperLab and chart static assets supported',async()=>{
 const r=await worker.fetch(req('/paperlab/'),env,ctx);
 assert.equal(r.status,200);
 assert.equal(await r.text(),'<h1>Original UI</h1>');
});
