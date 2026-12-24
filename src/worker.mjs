/**
 * KuCoin Radar — Cloudflare Free compatibility release.
 * Read-only, fail-closed. Does not send Telegram or exchange orders.
 * Scans up to 8 selected pairs with 1-minute candles on demand; all remaining
 * tickers are visible as DATA (never a fabricated momentum or BUY signal).
 */
import scanner from '../lib/scanner.js';
import breakout from '../lib/breakout.js';
import riskEngine from '../lib/market-risk-gate.js';
import widgets from '../lib/widget-summary.js';

const { DEFAULTS, rowFromTicker, number } = scanner;
const { candlesFromKucoin, analyze: analyzeBreakout } = breakout;
const { assessMarket, guardRows } = riskEngine;
const { makeWidgetSummary } = widgets;
const API = 'https://api.kucoin.com';
const localCache = new Map();
const CFG = { ...DEFAULTS };
const RISK_REASON = 'Mod migrasi Cloudflare — signal BUY dan Telegram BUY dihentikan sehingga audit lengkap.';
const SAFE_GATE = Object.freeze({status:'NO_TRADE',allowBuys:false,code:'CLOUDFLARE_REVIEW',reason:RISK_REASON});
const TF = Object.freeze({'1m':['1min',60],'5m':['5min',300],'15m':['15min',900],'30m':['30min',1800],'1h':['1hour',3600],'4h':['4hour',14400]});
const int = (x,lo,hi,fallback)=>{ const n=Number(x); return Number.isInteger(n)&&n>=lo&&n<=hi?n:fallback;};
const isPair = x=> /^[A-Z0-9]{1,20}-USDT$/.test(x||'');
const errorText=e=>String(e?.message||e||'unknown').slice(0,160);
const respond=(value,status=200,cache=false)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':cache?'public,max-age=15':'no-store','x-content-type-options':'nosniff','access-control-allow-origin':'*'}});

// HTTP 429 from KuCoin is a rate limit, NOT an offline Worker.
// Use per-isolate request coalescing and conservative cooldown. Cache is
// best-effort (individual Cloudflare colos do not share this memory).
const pendingUpstream = new Map();
let kucoinCooldownUntil = 0;
let consecutiveRateLimits = 0;
const MAX_COOLDOWN_MS = 10 * 60_000;
function upstreamError(message, code, retryMs=0) {
  const err = new Error(message);
  err.code = code;
  err.retryAfterSeconds = Math.max(0,Math.ceil(retryMs / 1000));
  return err;
}
function cooldownRemaining() { return Math.max(0, kucoinCooldownUntil - Date.now()); }
function calc429Delay(headers, failures) {
  let requested = 0;
  const after = headers.get('retry-after');
  if(after) {
    const seconds=Number(after);
    if(Number.isFinite(seconds)) requested=Math.max(0,seconds*1000);
    else { const t=Date.parse(after); if(Number.isFinite(t))requested=Math.max(0,t-Date.now()); }
  }
  const reset=Number(headers.get('gw-ratelimit-reset'));
  if(Number.isFinite(reset)&&reset>0) requested=Math.max(requested,reset); // milliseconds per KuCoin docs
  return Math.min(MAX_COOLDOWN_MS,Math.max(requested,60_000 * 2**Math.min(Math.max(failures-1,0),3)));
}
async function upstream(endpoint, ctx, ttl=30) {
  const url = new URL(endpoint,API).toString();
  const now=Date.now();
  // Fresh successful cache entries remain usable; there is never a stale-to-live fallback.
  const warm=localCache.get(url);
  if(warm && now-warm.at<ttl*1000) return warm.data;
  const bucket=globalThis.caches?.default;
  const key=new Request(url);
  if(bucket && ttl>0) {
    try {
      const found=await bucket.match(key);
      if(found) {
        const data=await found.json();
        localCache.set(url,{data,at:Date.now()});
        return data;
      }
    }catch{}
  }
  // Never hammer the upstream during a known limit window.
  if(cooldownRemaining()>0)
    throw upstreamError('KuCoin HTTP 429 — had permintaan; cuba semula selepas cooldown', 'KUCOIN_RATE_LIMIT',cooldownRemaining());
  if(pendingUpstream.has(url))return pendingUpstream.get(url);
  const task=(async()=>{
    try {
      const response=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(6500)});
      if(response.status===429) {
        consecutiveRateLimits++;
        const delay=calc429Delay(response.headers,consecutiveRateLimits);
        kucoinCooldownUntil=Math.max(kucoinCooldownUntil,Date.now()+delay);
        throw upstreamError('KuCoin HTTP 429 — terlalu banyak permintaan','KUCOIN_RATE_LIMIT',delay);
      }
      if(!response.ok)throw upstreamError('KuCoin HTTP '+response.status,'KUCOIN_HTTP_'+response.status);
      const body=await response.json();
      if(body?.code==='429000') {
        consecutiveRateLimits++;
        const delay=calc429Delay(response.headers,consecutiveRateLimits);
        kucoinCooldownUntil=Math.max(kucoinCooldownUntil,Date.now()+delay);
        throw upstreamError('KuCoin code 429000 — terlalu banyak permintaan','KUCOIN_RATE_LIMIT',delay);
      }
      if(body?.code!=='200000')throw upstreamError('KuCoin code '+(body?.code||'unknown'),'KUCOIN_API_ERROR');
      consecutiveRateLimits=0;
      localCache.set(url,{data:body.data,at:Date.now()});
      if(localCache.size>220)localCache.delete(localCache.keys().next().value);
      if(bucket && ctx && ttl>0) {
        const saved=new Response(JSON.stringify(body.data),{headers:{'cache-control':`public,max-age=${ttl}`,'content-type':'application/json'}});
        ctx.waitUntil(bucket.put(key,saved).catch(()=>{}));
      }
      return body.data;
    } catch(err) {
      if(err?.code)throw err;
      throw upstreamError(errorText(err),'KUCOIN_NETWORK_ERROR');
    }
  })();
  pendingUpstream.set(url,task);
  try { return await task; }
  finally { pendingUpstream.delete(url); }
}

function validTickers(data,listed){
  const allowed = new Set((Array.isArray(listed)?listed:[]).filter(x=>x.quoteCurrency==='USDT'&&x.enableTrading===true&&x.symbol?.endsWith('-USDT')&&!x.st&&!x.callauctionIsEnabled).map(x=>x.symbol));
  const tickers=(Array.isArray(data?.ticker)?data.ticker:[]).filter(t=>allowed.has(t.symbol)&&number(t.last)>0);
  return {allowed,tickers};
}
function selected(tickers){
  const sorted=[...tickers].sort((a,b)=>(Number(b.volValue)||0)-(Number(a.volValue)||0));
  const positive=[...tickers].filter(t=>Number(t.changeRate)>0).sort((a,b)=>Number(b.changeRate)-Number(a.changeRate));
  const pref=['BTC-USDT','ETH-USDT','SOL-USDT','XRP-USDT','BNB-USDT'];
  const map=new Map(tickers.map(t=>[t.symbol,t]));
  const chosen=[...pref.map(s=>map.get(s)).filter(Boolean),...sorted.slice(0,18),...positive.slice(0,15)];
  return [...new Set(chosen.map(t=>t.symbol))].slice(0,8);
}
function fromBars(ticker,raw,now){
  // Only completed 1-minute candles; the live price comes from the current ticker.
  const bars=candlesFromKucoin(raw,now).sort((a,b)=>a.at-b.at);
  const history = new Map(bars.map(c=>[c.at,c.close]));
  const row=rowFromTicker(ticker,history,now,CFG);
  if(!row) return null;
  row.breakout=analyzeBreakout(new Map(bars.map(c=>[c.at,c])),now,CFG,row);
  return {row,bars};
}
function emptyBreakout(){return {coverage:'NOT_MONITORED',signal:'NONE',rank:0};}
async function snapshot(ctx){
  const now=Date.now();
  const [symbols,book]=await Promise.all([upstream('/api/v2/symbols',ctx,3600),upstream('/api/v1/market/allTickers',ctx,60)]);
  const {allowed,tickers}=validTickers(book,symbols);
  if(!allowed.size||!tickers.length)throw Error('KuCoin symbols/tickers returned no active USDT pairs');
  const latest=Number(book?.time)||now;
  if(!Number.isFinite(latest)||latest<now-90000||latest>now+10000)throw Error('KuCoin ticker timestamp missing or stale');
  const set=new Set(selected(tickers));
  const bySymbol=new Map(tickers.map(t=>[t.symbol,t]));
  const candles=new Map();
  const failed=[];
  const pick=[...set];
  // Limit the work to 8 selected pairs in batches of 4, avoiding bursts
  // that can exhaust KuCoin rate limits; fail closed on missing candles.
  // All candidates are independent. A failed candle becomes DATA (never BUY).
  for(let i=0;i<pick.length;i+=4){
    if(cooldownRemaining()>0) { failed.push(...pick.slice(i)); break; }
    const slice=pick.slice(i,i+4);
    const results=await Promise.all(slice.map(async s=>{
      const end=Math.floor(now/60000)*60;
      try{ return {s,data:await upstream(`/api/v1/market/candles?type=1min&symbol=${encodeURIComponent(s)}&startAt=${end-55*60}&endAt=${end}`,ctx,55)}; }
      catch(e){return {s,error:errorText(e)}};
    }));
    for(const res of results){ if(res.error)failed.push(res.s); else candles.set(res.s,res.data); }
  }
  // Worker Free CPU is limited. Show only deeply verified candidates here,
  // while reporting the full active-pair universe separately as 'pairs'.
  const rows=[];
  for(const t of tickers.filter(t=>set.has(t.symbol))){
    let row;
    if(candles.has(t.symbol))row=fromBars(t,candles.get(t.symbol),now)?.row;
    if(!row){row=rowFromTicker(t,null,now,CFG);if(!row)continue;row.status='DATA';row.breakout=emptyBreakout();}
    if(!row.breakout)row.breakout=emptyBreakout();
    row.entryQuality={status:'DATA',reason:'Signal BUY dinyahaktifkan dalam mod migrasi Cloudflare.'};
    rows.push(row);
  }
  rows.sort((a,b)=>b.score-a.score||b.volume-a.volume);
  const originalRisk=assessMarket({rows,updatedAt:latest,now,liveBuyAlertsEnabled:false});
  const gate={...SAFE_GATE,upstreamRisk:originalRisk.code,sampleCount:originalRisk.sampleCount||0};
  const safeRows=guardRows(rows,{marketRisk:gate,now,requireVerifiedAge:true});
  // Force safe status even if a candidate passes a market-only rule.
  for(const row of safeRows) if(row.status==='BUY')row.status='AVOID';
  return {now,latest,allowed,tickers:bySymbol,rows:safeRows,coverage:candles.size,detailLimit:pick.length,failures:failed.length,marketRisk:gate};
}
function summaryState(s){return {lastUpdate:s.latest,marketRisk:s.marketRisk,rows:s.rows,allowed:s.allowed,error:null};}
function publicStatus(s){
  return {strategyVersion:'cf-1.0-review-only',marketRisk:s.marketRisk,buyAlertsEnabled:false,updatedAt:s.latest,now:s.now,pairs:s.allowed.size,fetched:s.rows.length,
    bootstrap:{done:s.coverage,total:s.allowed.size,active:s.coverage<s.detailLimit,failures:s.failures},error:s.failures>=s.detailLimit?'Data candle KuCoin tidak tersedia':null,
    mock:false,telegramEnabled:false,telegram:{configured:false,mode:'paused',lastError:null},defaults:CFG,
    hunter:{monitored:s.coverage,ready:s.rows.filter(r=>r.breakout?.coverage==='READY').length,limit:8,lastRefreshed:s.now,failures:s.failures},alerts:[],rows:s.rows};
}
function normalizedCandles(raw,limit){
  return (Array.isArray(raw)?raw:[]).map(x=>{
    const [t,o,c,h,l,v]=Array.isArray(x)?x.map(Number):[];
    return Number.isFinite(t)&&t>0&&o>0&&c>0&&v>=0&&h>=Math.max(o,c,l)&&l<=Math.min(o,c,h)?{time:t*1000,open:o,high:h,low:l,close:c,volume:v}:null;
  }).filter(Boolean).sort((a,b)=>a.time-b.time).slice(-limit);
}
async function withMarket(method,url,env,ctx){
  if(method!=='GET' && method!=='HEAD')return respond({error:'Method not allowed'},405);
  try{
    if(url.pathname==='/api/health')return respond({ok:true,processAlive:false,mode:'edge-request-driven',marketFresh:null,note:'Workers has no continuously running Node process. Check /api/status for ticker readiness.'});
    if(url.pathname==='/api/diagnostics')return respond({processAlive:false,runtime:'cloudflare-workers',scannerMode:'request-driven',tradeExecution:false,telegramSending:false,marketRisk:SAFE_GATE,serverClock:Date.now()});
    if(url.pathname==='/api/upstream-check'){
      // Probe public upstream endpoints without doing any candle scan, and return
      // only summary metadata; no API keys or account secrets are involved.
      const probe=async (path,ttl)=>{
        const started=Date.now();
        try{
          const data=await upstream(path,ctx,ttl);
          const result={ok:true,elapsedMs:Date.now()-started};
          if(path.endsWith('/symbols')){
            result.symbolCount=Array.isArray(data)?data.length:0;
            result.activeUsdtCount=Array.isArray(data)?data.filter(x=>x.quoteCurrency==='USDT'&&x.enableTrading===true).length:0;
          }else{
            result.tickerCount=Array.isArray(data?.ticker)?data.ticker.length:0;
            result.tickerAgeSeconds=data?.time?Math.round((Date.now()-Number(data.time))/1000):null;
          }
          return result;
        }catch(error){return {ok:false,elapsedMs:Date.now()-started,error:errorText(error),code:error?.code||'UPSTREAM_ERROR',retryAfterSeconds:error?.retryAfterSeconds||0};}
      };
      const [symbols,tickers]=await Promise.all([
        probe('/api/v2/symbols',3600),probe('/api/v1/market/allTickers',60)
      ]);
      return respond({worker:'ONLINE',kucoinSymbols:symbols,kucoinTickers:tickers,upstreamState:tickers.code==='KUCOIN_RATE_LIMIT'?'RATE_LIMITED':(tickers.ok?'OK':'UNAVAILABLE'),cooldownSeconds:Math.ceil(cooldownRemaining()/1000),
        recommendation:!symbols.ok||!tickers.ok?'Data KuCoin tidak dapat dicapai dari Cloudflare Worker. Semak status HTTP atau timeout.':
        'Upstream ticker OK. Jika /api/status masih gagal, semak candle scan atau had permintaan.',
        marketRisk:SAFE_GATE});
    }
    if(url.pathname==='/api/status'||url.pathname==='/api/widget/summary'){
      const s=await snapshot(ctx);
      return respond(url.pathname==='/api/status'?publicStatus(s):makeWidgetSummary(summaryState(s),{now:s.now,mock:false}));
    }
    if(url.pathname==='/api/price'||url.pathname==='/api/chart'||url.pathname==='/api/history'){
      const symbol=String(url.searchParams.get('symbol')||'').trim().toUpperCase();
      if(!isPair(symbol))return respond({error:'Gunakan format COIN-USDT'},400);
      const [symbols,book]=await Promise.all([upstream('/api/v2/symbols',ctx,3600),upstream('/api/v1/market/allTickers',ctx,60)]);
      const {allowed,tickers}=validTickers(book,symbols);
      if(!allowed.has(symbol))return respond({error:'Pair tidak aktif atau bukan USDT Spot'},404);
      const ticker=tickers.find(t=>t.symbol===symbol),price=number(ticker?.last),at=Number(book?.time),now=Date.now();
      if(!(price>0)||!at||now-at>90000)return respond({error:'Ticker KuCoin belum tersedia atau lapuk'},503);
      if(url.pathname==='/api/price')return respond({symbol,price,ask:number(ticker.sell)||null,updatedAt:at,ageSeconds:Math.round((now-at)/1000),source:'KuCoin Spot public market data',mock:false});
      if(url.pathname==='/api/history'){
        const end=Math.floor(now/60000)*60,raw=await upstream(`/api/v1/market/candles?type=1min&symbol=${encodeURIComponent(symbol)}&startAt=${end-52*60}&endAt=${end}`,ctx,30);
        const points=candlesFromKucoin(raw,now).sort((a,b)=>a.at-b.at).map(b=>({time:b.at,price:b.close}));
        return respond({symbol,points});
      }
      const tf=String(url.searchParams.get('tf')||'30m');
      if(!Object.prototype.hasOwnProperty.call(TF,tf))return respond({error:'Timeframe tidak sah'},400);
      const limit=url.searchParams.get('limit')==='320'?320:115,[type,sec]=TF[tf];
      const end=Math.floor(now/30000)*30;
      const raw=await upstream(`/api/v1/market/candles?type=${type}&symbol=${encodeURIComponent(symbol)}&startAt=${end-sec*(limit+8)}&endAt=${end}`,ctx,30);
      const candles=normalizedCandles(raw,limit);
      if(!candles.length)return respond({error:'Tiada candle sah dari KuCoin'},503);
      return respond({symbol,timeframe:tf,candles,lastPrice:price,ask:number(ticker.sell)||null,
        latestStatus:'DATA',lastPriceUpdatedAt:at,ageSeconds:Math.round((now-at)/1000),chartFetchedAt:now,chartAgeSeconds:0,
        mock:false,source:'KuCoin Spot public OHLCV',note:'Analisis sahaja. Harga terakhir bukan harga eksekusi.'});
    }
    return respond({error:'API tidak dijumpai'},404);
  }catch(error){
    return respond({error:'Data pasaran tidak tersedia: '+errorText(error),errorCode:error?.code||'UPSTREAM_ERROR',retryAfterSeconds:error?.retryAfterSeconds||Math.ceil(cooldownRemaining()/1000),marketRisk:SAFE_GATE,buyAlertsEnabled:false},503);
  }
}
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/'))return withMarket(request.method,url,env,ctx);
    // Worker assets binding lets this run on Workers (not a Node HTTP server).
    if(['/paperlab','/paperlab/'].includes(url.pathname))url.pathname='/paperlab/index.html';
    if(['/live','/live/'].includes(url.pathname))url.pathname='/live/index.html';
    if(['/chart','/chart/'].includes(url.pathname))url.pathname='/chart/index.html';
    if(url.pathname==='/')url.pathname='/index.html';
    const response=await env.ASSETS.fetch(new Request(url.toString(),request));
    if(response.status!==200)return response;
    const headers=new Headers(response.headers);
    headers.set('x-content-type-options','nosniff');
    headers.set('referrer-policy','no-referrer');
    if(url.pathname.endsWith('.html')||url.pathname.endsWith('sw.js'))headers.set('cache-control','no-cache, must-revalidate');
    return new Response(response.body,{status:response.status,headers});
  }
};
export {selected,validTickers,normalizedCandles,withMarket};
