import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4279);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-cp-evidence');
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
    const options={failSearch:false,delayFirst:false,searchDelay:null};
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
        if (options.failSearch) {entry.status=503;return route.fulfill({status:503,json:{errorCode:'DISCOVERY_UNAVAILABLE'}});}
        entry.status=200;return route.fulfill({status:200,json:discovery(u.searchParams)});
      }
      if(path==='/api/discovery/cp'){
        entry.status=200;
        const fixture=discovery(u.searchParams);
        const pending=u.searchParams.get('q')==='QA 待核對';
        const empty=pending||u.searchParams.get('q')==='QA 無原價';
        const retail={price:3000,priceType:'MANUFACTURER_MSRP',sourceUrl:'https://example.invalid/qa-msrp',sourceTitle:'合成原價來源',sourceProductTitle:'合成同型號規格',sourcePeriod:'2026-10',checkedAt:date};
        const assessments=[{key:'source:qa-unpriced',title:'合成無原價商品',score:null,reasons:[],evaluatedAt:date}];
        const facets=categories.map(c=>({...c,count:empty?0:1,children:c.children.map(k=>({...k,count:empty?0:1}))}));
        return route.fulfill({json:{...fixture,categories:facets,items:empty?[]:[{...item,retail}],total:empty?0:1,counts:{source:empty?0:1,listing:0,external:0},cpStatus:{evaluated:empty?1:2,scored:empty?0:1,pending:pending?1:0,providerConfigured:!empty,threshold:75,assessments}}});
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

const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const exact=(p,text)=>p.getByText(text,{exact:true});
const cpPath='/explore?feed=cp';
qa('cp-shows-original-price-source-and-check-date',390,async({page,snap,record})=>{
 await page.goto(origin+cpPath);
 await shown(exact(page,'看懂價格，再決定'));
 await shown(exact(page,'以下商品已有可核對的比較資料。'));
 const trigger=btn(page,'約參考原價 4 折');
 await trigger.click();
 const d=page.getByRole('dialog',{name:'參考原價與來源',exact:true});
 await shown(d);
 for(const t of ['商品售價 NT$ 1,200','參考原價 NT$ 3,000','原廠建議售價','參考型號／規格：合成同型號規格','合成原價來源'])await shown(exact(d,t));
 await shown(d.getByText(/原價資料期：2026-10.*查核：/));
 await shown(d.getByText(/不代表目前最低新品價，也不保證品況、庫存或成交/));
 const source=d.getByRole('link',{name:'原廠建議售價依據',exact:true});
 assert.equal(await source.getAttribute('href'),'https://example.invalid/qa-msrp');
 assert.equal(await source.getAttribute('rel'),'noopener noreferrer');
 await snap('reference');await btn(d,'關閉原價參考').click();await absent(d);
 assert(await trigger.evaluate(el=>el===document.activeElement));
 assert.equal(record.requests.filter(r=>r.path==='/api/discovery/cp').length,1);
});
qa('missing-price-evidence-is-not-a-recommendation',390,async({page,snap,record})=>{
 await page.goto(origin+cpPath+'&q='+encodeURIComponent('QA 無原價'));
 const panel=page.locator('.discovery-cp-panel');
 await shown(exact(panel,'目前資料不足以提供可靠比較，可調整分類或稍後再來。'));
 await shown(exact(panel,'比較資料暫時無法更新，既有有效依據仍可查看。'));
 const summary=panel.locator('summary');await shown(exact(summary,'查看核對紀錄'));
 assert.equal(await exact(panel,'尚無可核對原價').isVisible(),false);
 await summary.click();
 await shown(exact(panel,'合成無原價商品'));await shown(exact(panel,'尚無可核對原價'));
 assert.equal(await page.locator('[data-product-key]').count(),0);
 assert.equal(await btn(panel,'核對這批商品的比較依據').count(),0);
 await snap('insufficient');
 assert.equal(record.requests.filter(r=>r.path==='/api/discovery/cp').at(-1).query.q,'QA 無原價');
});
qa('cp-facet-preview-is-a-one-item-read-before-applying',980,async({page,snap,record})=>{
 await page.goto(origin+'/explore');await shown(product(page));
 await btn(page,'篩選商品').click();
 const d=page.getByRole('dialog',{name:'篩選商品',exact:true});
 const feed=d.getByRole('combobox',{name:'瀏覽內容',exact:true});
 await feed.selectOption('cp');
 await shown(btn(d,'套用條件（1 件）'));
 const category=d.getByRole('combobox',{name:'主分類',exact:true});
 assert.equal((await category.locator('option[value=electronics]').textContent()).trim(),'3C數位（1）');
 await category.selectOption('electronics');
 const sub=d.getByRole('combobox',{name:'子分類',exact:true});
 assert.equal((await sub.locator('option[value=monitors]').textContent()).trim(),'電腦螢幕（1）');
 await sub.selectOption('monitors');await shown(btn(d,'套用條件（1 件）'));
 assert.deepEqual(record.requests.filter(r=>r.path==='/api/discovery/cp').map(r=>r.query),[{sort:'cp',limit:'1'}]);
 assert.equal(new URL(page.url()).search,'');
 await snap('facets');
 await btn(d,'關閉').click();await absent(d);await shown(product(page));
 assert.equal(new URL(page.url()).search,'');
});
