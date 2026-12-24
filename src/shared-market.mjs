/** KuCoin Atlas V1.0.3 - D1 shared ticker ingestion. Fail-closed. */
const API='https://api.kucoin.com';
const SYMBOLS='/api/v2/symbols';
const TICKERS='/api/v1/market/allTickers';
const MAX_AGE_MS=120000;
const BASE_COOLDOWN_MS=60000;
const MAX_COOLDOWN_MS=15*60000;
const parse = s => { try { return JSON.parse(s); } catch { return null; } };
const nowMs=()=>Date.now();

async function one(db,key){ return db.prepare('SELECT payload, updated_at, retry_at, failures, state, error FROM market_cache WHERE cache_key=?').bind(key).first(); }
async function save(db,key,payload,updatedAt,state='OK',retryAt=0,failures=0,error='') {
  await db.prepare(`INSERT INTO market_cache (cache_key,payload,updated_at,retry_at,failures,state,error)
  VALUES (?,?,?,?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET
  payload=excluded.payload,updated_at=excluded.updated_at,retry_at=excluded.retry_at,
  failures=excluded.failures,state=excluded.state,error=excluded.error`)
    .bind(key,JSON.stringify(payload),updatedAt,retryAt,failures,state,error).run();
}
async function markFailed(db,key,old,httpStatus,retryAfterMs){
  const count=(Number(old?.failures)||0)+1;
  const cooldown=Math.min(MAX_COOLDOWN_MS,Math.max(retryAfterMs||0,BASE_COOLDOWN_MS*2**Math.min(count-1,4)));
  const state=httpStatus===429?'RATE_LIMITED':'UPSTREAM_ERROR';
  await save(db,key,parse(old?.payload),Number(old?.updated_at)||0,state,nowMs()+cooldown,count,`HTTP ${httpStatus}`);
  return {key,state,cooldownSeconds:Math.ceil(cooldown/1000)};
}
function retryAfter(response){
  const h=response.headers.get('retry-after');
  if(!h)return 0;
  const sec=Number(h);
  if(Number.isFinite(sec))return Math.max(0,sec*1000);
  const date=Date.parse(h);
  return Number.isFinite(date)?Math.max(0,date-nowMs()):0;
}
async function fetchAndStore(db,key,path,minimumInterval){
  const old=await one(db,key);
  const now=nowMs();
  if(old?.retry_at>now)return {key,state:old.state,skipped:true,cooldownSeconds:Math.ceil((old.retry_at-now)/1000)};
  if(old?.state==='OK'&&old.updated_at>now-minimumInterval)return {key,state:'OK',skipped:true};
  let response;
  try {response=await fetch(API+path,{headers:{accept:'application/json'},signal:AbortSignal.timeout(8000)});}
  catch(e){return markFailed(db,key,old,0,0);}
  if(!response.ok)return markFailed(db,key,old,response.status,retryAfter(response));
  let body;
  try {body=await response.json();}catch{return markFailed(db,key,old,0,0);}
  if(body?.code!=='200000')return markFailed(db,key,old,0,0);
  if(key==='tickers' && (!Array.isArray(body.data?.ticker)||!Number.isFinite(Number(body.data?.time))))return markFailed(db,key,old,0,0);
  if(key==='symbols'&&!Array.isArray(body.data))return markFailed(db,key,old,0,0);
  const timestamp=key==='tickers'?Number(body.data.time):now;
  if(key==='tickers'&&(timestamp<now-90000||timestamp>now+10000))return markFailed(db,key,old,0,0);
  await save(db,key,body.data,timestamp,'OK');
  return {key,state:'OK',updatedAt:timestamp};
}
export async function scheduledMarketSync(env){
  if(!env.MARKET_DB)throw Error('MARKET_DB D1 binding is required');
  // One scheduled bulk-ticker request per minute, never once per visitor.
  const symbols=await fetchAndStore(env.MARKET_DB,'symbols',SYMBOLS,30*60000);
  const tickers=await fetchAndStore(env.MARKET_DB,'tickers',TICKERS,45000);
  return {symbols,tickers};
}
export async function readSharedMarket(env){
  if(!env.MARKET_DB)return {ok:false,state:'NOT_CONFIGURED'};
  const [s,t]=await Promise.all([one(env.MARKET_DB,'symbols'),one(env.MARKET_DB,'tickers')]);
  const now=nowMs();
  const latest=Number(t?.updated_at)||0;
  const symbols=parse(s?.payload),book=parse(t?.payload);
  const ageSeconds=latest?Math.max(0,Math.round((now-latest)/1000)):null;
  const fresh=Array.isArray(symbols)&&Array.isArray(book?.ticker)&&ageSeconds!==null&&ageSeconds*1000<=MAX_AGE_MS;
  return {ok:!!fresh,state:!fresh?(t?.state||'NO_FRESH_DATA'):'OK',symbols:fresh?symbols:null,
    book:fresh?book:null,ageSeconds,updatedAt:latest||null,
    cooldownSeconds:t?.retry_at>now?Math.ceil((t.retry_at-now)/1000):0,
    error:t?.error||null,source:'KuCoin Spot via scheduled D1 cache'};
}
