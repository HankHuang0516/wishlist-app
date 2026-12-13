import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4436);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-search-presentation-race');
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
const categories = [{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null},{id:'phones',label:'手機',en:'Phones',count:0,thumbnailUrl:null}]},{id:'books',label:'書籍',en:'Books',icon:'book',count:0,children:[{id:'comics',label:'漫畫',en:'Comics',count:0,thumbnailUrl:null}]}];
const listingId='88888888-8888-4888-8888-888888888881';
const zeroId='88888888-8888-4888-8888-888888888882';
const listItem={...item,id:listingId,key:'listing:'+listingId,kind:'listing',title:'QA 站內全新檯燈',condition:'NEW',
 price:1234.5,priceText:'1234.5',detailPath:'/listings/'+listingId};
const giftItem={...listItem,id:zeroId,key:'listing:'+zeroId,title:'QA 免費分享檯燈',price:0,priceText:'0',detailPath:'/listings/'+zeroId,condition:'USED'};
const unknown={...item,condition:'UNKNOWN',price:null,currency:null,priceText:null,priceUnitVerified:false};
function discovery(search) {
  const q=search.get('q'),sort=search.get('sort');
  const distinguished=q==='QA過時'?(sort==='price-desc'?'QA 新排序結果':'QA 已過時結果'):q==='QA 📦'?'QA 表情搜尋商品':q==='QA待清除'?'QA 不該回來商品':title;
  const rows=[{...unknown,title:distinguished}];
  return {items:rows,categories,nextCursor:null,snapshot:'qa-'+(q||'all')+'-'+(sort||'latest'),total:rows.length,
    counts:{listing:0,source:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:false};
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
    const options={hold:null};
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
        const held=options.hold;
        if(held?.matches(u.searchParams)){
          held.started();
          await held.release.promise;
          entry.status=200;
          try {return await route.fulfill({status:200,json:discovery(u.searchParams)});}
          catch(error) {if(!/aborted|already handled|Target closed|Target page|Interception|Invalid Interception/i.test(String(error)))throw error;}
          finally {held.delivered();}
          return;
        }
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
      assert.deepEqual(record.consoleErrors.filter(s=>!(s.includes('503')&&record.requests.some(r=>r.status===503))),[]);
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

const exact=(p,text)=>p.getByText(text,{exact:true});
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const searchBox=p=>p.getByRole('textbox',{name:'搜尋商品或品牌',exact:true});
const awaitSearchValue=(p,value)=>p.waitForFunction(v=>document.querySelector('input[aria-label="搜尋商品或品牌"]')?.value===v,value);
const awaitSearchResponse=(p,q)=>p.waitForResponse(r=>{
 const u=new URL(r.url());return u.origin===origin&&u.pathname==='/api/discovery'&&u.searchParams.get('q')===q&&r.status()===200;
});
const sortBox=p=>p.getByRole('combobox',{name:'排序',exact:true});
const listing=p=>p.getByTestId('discovery-products');
const busy=p=>p.getByText('正在尋找好物…',{exact:true});
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
function hold(options,matches){
 const began=deferred(),release=deferred(),finished=deferred();
 options.hold={matches,started:began.resolve,release,delivered:finished.resolve};
 return {began,release,finished};
}
const flush=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
qa('search-normalizes-whitespace-without-losing-emoji',390,async({page,reads,snap})=>{
 await page.goto(origin+'/explore?main=electronics&q=QA');
 await shown(product(page));
 const box=searchBox(page);
 await box.fill('   ');await Promise.all([awaitSearchResponse(page,null),box.press('Enter')]);
 await awaitSearchValue(page,'');await shown(product(page));
 await box.fill('  QA 📦  ');await box.press('Enter');
 await shown(btn(page,'QA 表情搜尋商品'));
 await awaitSearchValue(page,'QA 📦');
 assert.equal(query(page).get('q'),'QA 📦');
 assert.equal(query(page).get('main'),'electronics');
 await snap('trimmed-emoji-query');
 await box.fill('');await Promise.all([awaitSearchResponse(page,null),box.press('Enter')]);await awaitSearchValue(page,'');await shown(product(page));
 assert.equal(query(page).has('q'),false);
 assert.deepEqual(reads().map(r=>r.query.q??null),['QA',null,'QA 📦',null]);
 assert(reads().every(r=>r.query.main==='electronics'));
});
qa('clear-and-sort-discard-outdated-in-flight-results',980,async({page,options,reads,snap})=>{
 await page.goto(origin+'/explore');await shown(product(page));
 const box=searchBox(page),clear=btn(page,'清除搜尋'),sort=sortBox(page);
 const old=hold(options,q=>q.get('q')==='QA過時'&&!q.has('sort'));
 try {
   await box.fill('QA過時');await box.press('Enter');
   await old.began.promise;await shown(busy(page));
   await sort.selectOption('price-desc');
   await shown(btn(page,'QA 新排序結果'));
   assert.equal(query(page).get('q'),'QA過時');
   assert.equal(query(page).get('sort'),'price-desc');
 } finally {old.release.resolve();}
 await old.finished.promise;await flush(page);
 await shown(btn(page,'QA 新排序結果'));
 assert.equal(await btn(page,'QA 已過時結果').count(),0);
 const late=hold(options,q=>q.get('q')==='QA待清除');
 try {
   await box.fill('QA待清除');await box.press('Enter');
   await late.began.promise;await shown(busy(page));
   await clear.click();await awaitSearchValue(page,'');await shown(product(page));
   assert.equal(await box.inputValue(),'');
   assert.equal(query(page).has('q'),false);
   assert.equal(query(page).get('sort'),'price-desc');
 } finally {late.release.resolve();}
 await late.finished.promise;await flush(page);
 await shown(product(page));assert.equal(await btn(page,'QA 不該回來商品').count(),0);
 assert.deepEqual(reads().map(r=>[r.query.q??null,r.query.sort??null]),[[null,null],['QA過時',null],['QA過時','price-desc'],['QA待清除','price-desc'],[null,'price-desc']]);
 await snap('clear-keeps-only-current-result');
});
qa('grid-list-rapid-toggles-while-reading-do-not-refetch',980,async({page,options,reads,snap,record})=>{
 await page.goto(origin+'/explore');await shown(product(page));
 const box=searchBox(page),grid=btn(page,'格狀顯示'),list=btn(page,'列表顯示');
 const loading=hold(options,q=>q.get('q')==='QA版面');
 try{
   await box.fill('QA版面');await box.press('Enter');
   await loading.began.promise;await shown(busy(page));
   await list.evaluate(el=>{el.click();el.click();});
   await shown(list.and(page.locator('[aria-pressed=true]')));
   assert.equal(query(page).get('display'),'list');
   await grid.evaluate(el=>{el.click();el.click();});
   await shown(grid.and(page.locator('[aria-pressed=true]')));
   assert.equal(query(page).has('display'),false);
   assert.equal(query(page).get('q'),'QA版面');
   assert.equal(reads().length,2);
 }finally{loading.release.resolve();}
 await loading.finished.promise;await shown(product(page));
 assert.equal(await listing(page).evaluate(el=>el.classList.contains('as-list')),false);
 await snap('grid-after-pending-read');
 await list.click();await page.waitForURL(url=>url.searchParams.get('display')==='list');
 const state=()=>page.evaluate(()=>({url:location.search, list:document.querySelector('[data-testid="discovery-products"]')?.classList.contains('as-list'), pressed:document.querySelector('[aria-label="列表顯示"]')?.getAttribute('aria-pressed')}));
 record.atURL=await state();
 // URL routing can update before React commits the selected button and grid class.
 await shown(list.and(page.locator('[aria-pressed=true]')));
 await shown(listing(page).and(page.locator('.as-list')));
 record.afterRender=await state();
 await snap('list-rendered-after-url');
 await page.goBack();await shown(grid.and(page.locator('[aria-pressed=true]')));
 await shown(listing(page).and(page.locator(':not(.as-list)')));
 assert.equal(query(page).get('q'),'QA版面');
 assert.equal(reads().length,2);
});
