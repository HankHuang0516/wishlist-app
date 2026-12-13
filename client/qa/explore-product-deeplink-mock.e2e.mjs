import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4290);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-product-deeplink');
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
const listingId='5bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const listing={...item,id:listingId,kind:'listing',key:'listing:'+listingId,detailPath:'/listings/'+listingId,
 title:'QA 假資料站內商品',description:'QA 合成商品說明',condition:'NEW',dateBasis:'PUBLISHED',photos:[],thumbnailUrl:null};
const unknown={...item,price:null,priceText:null,currency:null,priceUnitVerified:false,county:null,condition:'UNKNOWN'};
const listingPath='/api/discovery/products/listing/'+listingId;
const allKeys=new Set([key,listing.key]);
const categories = [{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null},{id:'phones',label:'手機',en:'Phones',count:0,thumbnailUrl:null}]},{id:'books',label:'書籍',en:'Books',icon:'book',count:0,children:[{id:'comics',label:'漫畫',en:'Comics',count:0,thumbnailUrl:null}]}];
function discovery(search) {
  const q = search.get('q') || '';
  const empty = q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200 || +(search.get('min') || '0') > 1200;
  return {items:empty?[]:[unknown],categories,nextCursor:null,snapshot:'qa-static',total:empty?0:1,counts:{listing:0,source:empty?0:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!(search.get('min')||search.get('max'))};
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
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
    });
    const options={failSearch:false,delayFirst:false,searchDelay:null,detailStatuses:[]};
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
      if (path===listingPath&&!u.search) {
        const status=options.detailStatuses.shift();
        if(!status) {record.unexpected.push('unexpected standalone product read');return route.abort();}
        entry.status=status;
        return route.fulfill({status,json:status===200?{...discovery(new URLSearchParams()),items:[listing],counts:{listing:1,source:0,external:0}}:{errorCode:'DISCOVERY_UNAVAILABLE'}});
      }
      if (path==='/api/product-interest') {entry.status=200;return route.fulfill({status:200,json:{capturedAt:date,windowDays:7,items:u.searchParams.get('keys')?.split(',').filter(k=>allKeys.has(k)).map(productKey=>({productKey,canLike:true,likedCount:3,inquiringCount:1,inquiryKind:'PROXY',own:null})) || []}});}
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
      assert.deepEqual(options.detailStatuses,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      // An explicitly mocked HTTP failure is an expected browser resource message, not an app exception.
      assert.deepEqual(record.consoleErrors.filter(({text,url})=>!(text.includes('503')&&url===origin+listingPath&&record.requests.some(r=>r.status===503&&r.path===listingPath))),[]);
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
const chooser=p=>p.getByRole('dialog',{name:'選擇商品分類',exact:true});
const search=p=>p.getByRole('textbox',{name:'搜尋分類',exact:true});
const modal=p=>p.getByRole('dialog',{name:'商品詳情',exact:true});
const heading=(p,t)=>p.getByRole('heading',{name:t,exact:true});
const addr=(k)=>origin+'/explore?'+new URLSearchParams({q:'QA 假資料',main:'electronics',open:k});
const failure='網址裡的商品沒有讀到，可能已下架或暫時無法讀取。';
const alert=p=>p.getByRole('alert').filter({hasText:failure});
const detailReads=r=>r.requests.filter(x=>x.path.startsWith('/api/discovery/products/'));
const assertRetained=(page,reads)=>{
 assert.equal(query(page).get('open'),null);
 assert.equal(query(page).get('q'),'QA 假資料');
 assert.equal(query(page).get('main'),'electronics');
 assert.equal(reads().length,1);
};
qa('deep-link-opens-already-loaded-source-without-standalone-read',390,async({page,reads,record,snap})=>{
 await page.goto(addr(key));const d=modal(page);
 await shown(heading(d,title));
 assert.deepEqual(detailReads(record),[]);
 await shown(exact(d,'外部來源商品'));
 await shown(exact(d,'商品價格'));
 await shown(exact(d,'價格待詢問'));
 await shown(exact(d,'價格、現貨與交易條件請以原賣家確認為準。'));
 await shown(heading(d,'狀況與地點'));await shown(exact(d,'狀況待確認 · 地區待確認'));
 await shown(heading(d,'商品說明'));await shown(exact(d,item.description));
 const photos=d.getByRole('region',{name:'商品照片',exact:true});await shown(photos);
 const second=btn(photos,'第 2 張照片');await second.click();
 assert.equal(await second.getAttribute('aria-pressed'),'true');
 await shown(exact(photos,'2 / 2'));
 const image=photos.getByRole('img',{name:title,exact:true});
 assert.equal(await image.getAttribute('src'),fixturePhoto(2).url);
 await shown(exact(d,'代問不會下訂或付款。'));
 const inquiry=d.getByRole('link',{name:'請 Wishlist AI 代問',exact:true});
 await shown(inquiry);assert.equal(await inquiry.getAttribute('href'),'/chat?source='+id);
 await snap('current-feed-source');
 await btn(d,'關閉').click();await absent(d);assertRetained(page,reads);
});
qa('standalone-item-retry-keeps-filter-and-opens-correct-listing',980,async({page,options,reads,record,snap})=>{
 options.detailStatuses.push(503,200);
 await page.goto(addr(listing.key));
 await shown(alert(page));assert.equal(await modal(page).count(),0);await shown(product(page));
 assert.equal(query(page).get('open'),listing.key);await snap('unavailable');
 await btn(alert(page),'重試').click();
 const d=modal(page);await shown(heading(d,listing.title));
 await absent(alert(page));
 await shown(exact(d,'站內刊登'));await shown(exact(d,'全新 · 臺北市'));
 await shown(exact(d,'站內刊登；交易條件請與賣家確認。'));
 const contact=d.getByRole('link',{name:'查看刊登與聯絡賣家',exact:true});
 await shown(contact);assert.equal(await contact.getAttribute('href'),listing.detailPath);
 assert.deepEqual(detailReads(record).map(r=>[r.path,r.status]),[[listingPath,503],[listingPath,200]]);
 await snap('recovered-listing');
 await btn(d,'關閉').click();await absent(d);assertRetained(page,reads);
});
qa('closing-unavailable-deep-link-keeps-original-search-without-retry',390,async({page,options,reads,record,snap})=>{
 options.detailStatuses.push(503);
 await page.goto(addr(listing.key));const notice=alert(page);
 await shown(notice);await shown(product(page));
 await btn(notice,'關閉').click();await absent(notice);await shown(product(page));
 assert.equal(await modal(page).count(),0);assertRetained(page,reads);
 assert.deepEqual(detailReads(record).map(r=>r.status),[503]);
 await snap('search-retained');
});
