import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4281);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-pagination');
const date = '2026-12-12T00:00:00.000Z';
const title = 'QA 假資料螢幕';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const key = 'source:' + id;
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmDelay=Number(process.env.QA_WARMUP_DELAY_MS || 0);
assert(Number.isInteger(warmDelay) && warmDelay>=0 && warmDelay<=60000);
const warmupTimeout=90000;
const svg = (fill) => '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="' + fill + '"/><path fill="none" stroke="#fff" stroke-width="10" d="M120 75h240v150H120zM240 225v35m-50 0h100"/></svg>';
const fixturePhoto = i => ({id: 'qa-image-' + i, url: origin+'/__qa-photo-'+i+'.svg', thumbnailUrl: origin+'/__qa-photo-'+i+'.svg'});
const item = {kind:'source',id,key,title,description:'QA 公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[fixturePhoto(1),fixturePhoto(2)],thumbnailUrl:fixturePhoto(1).thumbnailUrl,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,date,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const categories = [{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null}]}];
const fixtureCursor='qa-page-60';
const makeItem=(n=>{const itemId='5aaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0');return {...item,id:itemId,key:'source:'+itemId,title:'合成探索商品 '+n};});
const initialItems=Array.from({length:60},(_,i)=>makeItem(i+1));
const nextItems=[makeItem(61)];
const newItems=Array.from({length:60},(_,i)=>makeItem(i+101));
function discovery(search) {
  const q = search.get('q') || '';
  const empty = q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200 || +(search.get('min') || '0') > 1200;
  return {items:empty?[]:[item],categories,nextCursor:null,snapshot:'qa-static',total:empty?0:1,counts:{listing:0,source:empty?0:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!(search.get('min')||search.get('max'))};
}
before(async () => {
  await mkdir(output, {recursive:true});
  // Development render only: no env values or hooks from a user's shell are propagated.
  const env = {PATH:process.env.PATH, HOME:process.env.HOME, VITE_API_URL:origin};
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js','--mode','dispatch18-mock','--host','127.0.0.1','--port',String(port),'--strictPort'], {env, stdio:['ignore','pipe','pipe']});
  for (const stream of [vite.stdout,vite.stderr]) stream.on('data', d => { viteLog += d; });
  // Wait for this Vite process's own ready banner, not another process on the same port.
  const end = Date.now() + 30000;
  while (!viteLog.includes(origin)) {
    if (vite.exitCode != null || Date.now() > end) throw Error('Vite did not start: '+viteLog);
    await new Promise(r=>setTimeout(r,100));
  }
  browser = await chromium.launch({
    headless:true,
    ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),
    args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1']
  });
  await warmup();
}, {timeout:150000});
after(async () => {
  try { await browser?.close(); } finally {vite?.kill('SIGTERM');}
  await writeFile(join(output,'vite.log'),viteLog);
  if(warmupRecord)await writeFile(join(output,'warmup.json'),JSON.stringify(warmupRecord,null,2)+'\n');
  await writeFile(join(output,'result.json'),JSON.stringify(evidence,null,2)+'\n');
});
async function setupCase(name,width,isWarmup=false) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
    });
    const options={failSearch:false,delayFirst:false,searchDelay:null,scenario:name,cursorReadCount:0,refresh:false};
    let delayed=false;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      if (req.method()!=='GET') {record.unexpected.push(req.method()+' '+path);return route.abort('blockedbyclient');}
      // Analytics is out of scope and its isolated sandbox would otherwise attempt a third-party script.
      if (path==='/analytics-frame.html') return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (path==='/__qa-photo-1.svg'||path==='/__qa-photo-2.svg') return route.fulfill({status:200,contentType:'image/svg+xml',body:svg(path.endsWith('1.svg')?'#317993':'#B6682D')});
      if (isWarmup && warmDelay && !delayed && req.isNavigationRequest() && req.frame()===page.mainFrame()) {
        delayed=true;
        await new Promise(r=>setTimeout(r,warmDelay));
      }
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams),credentialed:Boolean(req.headers()['authorization']||req.headers()['cookie'])};
      record.requests.push(entry);
      if (entry.credentialed) {record.unexpected.push('credentials '+path);return route.abort('blockedbyclient');}
      if (path==='/api/discovery') {
        if (options.delayFirst && !options.searchDelay) await new Promise(resolve=>{options.searchDelay=resolve;});
        if (options.scenario!=='warmup'){
          const requested=u.searchParams.get('cursor');
          if (!requested){
            const rows=options.refresh?newItems:initialItems;
            entry.status=200;
            return route.fulfill({json:{...discovery(u.searchParams),items:rows,counts:{listing:0,source:options.refresh?rows.length:61,external:0},total:options.refresh?rows.length:61,nextCursor:options.refresh?null:fixtureCursor,snapshot:options.refresh?'qa-updated':'qa-initial'}});
          }
          if(requested!==fixtureCursor){record.unexpected.push('bad cursor '+requested);return route.abort();}
          options.cursorReadCount++;
          if(options.scenario==='scroll-prefetch-preserves-first-page-and-adds-last-item'){
            await new Promise(resolve=>{options.releaseMore=resolve;});
          }
          if(options.cursorReadCount===1&&options.scenario==='failed-next-page-stops-auto-and-allows-manual-retry'){
            entry.status=503;return route.fulfill({status:503,json:{code:'DISCOVERY_UNAVAILABLE'}});
          }
          if(options.scenario==='changed-snapshot-restores-with-explicit-refresh'){
            options.refresh=true;entry.status=409;
            return route.fulfill({status:409,json:{errorCode:'DISCOVERY_RESULTS_CHANGED'}});
          }
          entry.status=200;
          return route.fulfill({json:{...discovery(u.searchParams),items:nextItems,counts:{listing:0,source:61,external:0},total:61,nextCursor:null,snapshot:'qa-initial'}});
        }
        if (options.failSearch) {entry.status=503;return route.fulfill({status:503,json:{errorCode:'DISCOVERY_UNAVAILABLE'}});}
        entry.status=200;return route.fulfill({status:200,json:discovery(u.searchParams)});
      }
      if (path==='/api/product-interest') {entry.status=200;return route.fulfill({status:200,json:{capturedAt:date,windowDays:7,items:u.searchParams.get('keys')?.split(',').filter(k=>k===key).map(productKey=>({productKey,canLike:true,likedCount:3,inquiringCount:1,inquiryKind:'PROXY',own:null})) || []}});}
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    const reads=()=>record.requests.filter(x=>x.path==='/api/discovery');
    return {page,context,reads,snap,record,options};
}
async function warmup() {
    const started=Date.now();
    const {page,context,record}=await setupCase('warmup',390,true);
    warmupRecord=record;
    try {
      page.setDefaultTimeout(warmupTimeout);
      await page.goto(origin+'/explore',{timeout:warmupTimeout});
      await page.getByRole('button',{name:title,exact:true}).waitFor({state:'visible'});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      assert.deepEqual(record.consoleErrors,[]);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;throw error;
    } finally {
      record.elapsedMs=Date.now()-started; record.injectedDelayMs=warmDelay;
      await context.close();
    }
}
function qa(name,width,scenario) {
  test(name,{timeout:90000},async()=>{
    const {page,context,reads,snap,record,options}=await setupCase(name,width);
    try {
      await scenario({page,options,reads,snap,record});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      // An explicitly mocked HTTP failure is an expected browser resource message, not an app exception.
      assert.deepEqual(record.consoleErrors.filter(s=>![503,409].some(code=>s.includes(String(code))&&record.requests.some(r=>r.status===code))),[]);
      record.result='PASS';
    } catch (e) {record.result='FAIL';record.error=e.message;await snap('failure').catch(()=>{});throw e;}
    finally {evidence.push(record);await context.close();}
  });
}
const product = page => page.getByRole('button',{name:title,exact:true});
const shown = locator => locator.waitFor({state:'visible'});
const absent = locator => locator.waitFor({state:'hidden'});
const query = page => new URL(page.url()).searchParams;
const bodyFits = page => page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const exact=(p,text)=>p.getByText(text,{exact:true});
const cards=p=>p.locator('[data-product-key]');
async function initial(page,reads){
 await page.goto(origin+'/explore');
 await shown(btn(page,'合成探索商品 1'));
 assert.equal(await cards(page).count(),60);
 assert.equal(reads().length,1);
 await shown(exact(page,'已顯示 60 / 61'));
}
qa('scroll-prefetch-preserves-first-page-and-adds-last-item',390,async({page,reads,snap,options})=>{
 await initial(page,reads);
 const more=btn(page,'探索更多商品');
 await more.scrollIntoViewIfNeeded();
 const load=btn(page,'讀取中…');
 try {await shown(load);assert(await load.isDisabled());}
 finally {
   const deadline=Date.now()+6000;
   while(!options.releaseMore&&Date.now()<deadline)await new Promise(r=>setTimeout(r,50));
   options.releaseMore?.();
 }
 await shown(btn(page,'合成探索商品 61'));
 assert.deepEqual(reads().map(r=>r.query.cursor??null),[null,fixtureCursor]);
 assert.equal(await cards(page).count(),61);
 assert.equal(await cards(page).first().getAttribute('data-product-key'),initialItems[0].key);
 assert.equal(await cards(page).last().getAttribute('data-product-key'),nextItems[0].key);
 await absent(more);await shown(exact(page,'公開來源為商品參考，庫存、商品狀況及交易條件需向原賣家確認。'));await snap('auto-appended');
});
qa('failed-next-page-stops-auto-and-allows-manual-retry',390,async({page,reads,snap})=>{
 await initial(page,reads);
 await btn(page,'探索更多商品').scrollIntoViewIfNeeded();
 await shown(exact(page,'下一頁尚未讀取，已載入的商品仍保留。'));
 assert.equal(await cards(page).count(),60);await shown(btn(page,'合成探索商品 1'));
 const retry=btn(page,'重試下一頁');
 await retry.scrollIntoViewIfNeeded();await snap('next-page-unknown');
 assert.deepEqual(reads().map(r=>r.status),[200,503]);
 await retry.click();await shown(btn(page,'合成探索商品 61'));
 assert.deepEqual(reads().map(r=>r.query.cursor??null),[null,fixtureCursor,fixtureCursor]);
 assert.equal(await cards(page).count(),61);await absent(retry);
});
qa('changed-snapshot-restores-with-explicit-refresh',390,async({page,reads,snap})=>{
 await initial(page,reads);
 await btn(page,'探索更多商品').scrollIntoViewIfNeeded();
 await shown(exact(page,'商品資料已有更新，請重新讀取以取得一致的結果。'));
 assert.equal(await cards(page).count(),60);
 await btn(page,'重新讀取').click();await shown(btn(page,'合成探索商品 101'));
 assert.equal(await btn(page,'合成探索商品 1').count(),0);
 assert.equal(await cards(page).count(),60);
 assert.deepEqual(reads().map(r=>[r.status,r.query.cursor??null]),[[200,null],[409,fixtureCursor],[200,null]]);
 await snap('fresh-snapshot');
});
