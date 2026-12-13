import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4426);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-result-cards');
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
  const source=search.get('source');
  const rows=source==='listing'?[listItem,giftItem]:source==='source'?[unknown]:[unknown,listItem,giftItem];
  return {items:rows,categories,nextCursor:null,snapshot:'qa-static',total:rows.length,
    counts:{listing:rows.filter(r=>r.kind==='listing').length,source:rows.filter(r=>r.kind==='source').length,external:0},
    counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:false};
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
const chooser=p=>p.getByRole('dialog',{name:'選擇商品分類',exact:true});
const search=p=>p.getByRole('textbox',{name:'搜尋分類',exact:true});
const card=(page,name)=>page.getByRole('article').filter({has:btn(page,name)});
const filterDialog=page=>page.getByRole('dialog',{name:'篩選商品',exact:true});
const listCount=(p,n)=>exact(p,n+' 件站內商品');
qa('mixed-cards-distinguish-free-unpriced-and-new-condition',390,async({page,reads,snap})=>{
 await page.goto(origin+'/explore');
 const main=page.getByRole('region',{name:'探索商品',exact:true});
 await shown(main.getByRole('heading',{name:'探索.',exact:true}));
 const priced=card(page,listItem.title), gift=card(page,giftItem.title), noPrice=card(page,title);
 await shown(exact(priced,'站內刊登'));
 await shown(exact(priced,'NT$ 1,234.5'));
 await shown(exact(priced,'全新 · 臺北市'));
 await shown(exact(gift,'免費贈送'));
 await shown(exact(gift,'二手 · 臺北市'));
 await shown(exact(noPrice,'公開來源'));
 await shown(exact(noPrice,'價格待詢問'));
 await shown(exact(noPrice,'狀況待確認 · 臺北市'));
 assert.equal(await exact(noPrice,'免費贈送').count(),0);
 await shown(exact(page,'2 件站內商品 · 1 筆公開來源'));
 await noPrice.scrollIntoViewIfNeeded();await snap('mixed-card-meanings');
 assert.equal(reads().length,1);
});
qa('applied-source-scope-and-cleared-scope-show-separate-counts',980,async({page,reads,snap})=>{
 await page.goto(origin+'/explore');await shown(product(page));
 await btn(page,'篩選商品').click();
 const dialog=filterDialog(page);
 const source=dialog.getByRole('combobox',{name:'商品來源',exact:true});
 await source.selectOption('listing');
 assert.equal(reads().length,1);
 await btn(dialog,'套用條件').click();
 await page.waitForURL(url=>url.searchParams.get('source')==='listing');
 await shown(listCount(page,2));await shown(btn(page,listItem.title));
 assert.equal(await product(page).count(),0);
 assert.equal(await exact(page,'1 筆公開來源').count(),0);
 await snap('listing-only');
 await btn(page,'清除篩選').click();
 await shown(product(page));
 await shown(exact(page,'2 件站內商品 · 1 筆公開來源'));
 assert.deepEqual(reads().map(r=>r.query.source||'all'),['all','listing','all']);
});
qa('guest-recommendations-stay-local-until-returning-to-public-feed',390,async({page,reads,snap,record})=>{
 await page.goto(origin+'/explore?feed=for-you');
 await shown(exact(page,'從你的願望開始'));
 await shown(exact(page,'登入後，依你的願望名稱與購買上限推薦商品。'));
 const sign=page.getByRole('link',{name:'登入 Wishlist',exact:true});
 assert.equal(await sign.getAttribute('href'),'/login');
 await btn(page,'篩選商品').click();
 const dialog=filterDialog(page);
 const feed=dialog.getByRole('combobox',{name:'瀏覽內容',exact:true}),sort=dialog.getByRole('combobox',{name:'排序',exact:true});
 assert.equal(await feed.locator('option:checked').innerText(),'為你推薦');
 assert.equal(await sort.inputValue(),'recommended');
 await sort.selectOption('price-asc');
 await btn(dialog,'關閉').click();
 assert.equal(new URL(page.url()).searchParams.get('sort'),null);
 await shown(exact(page,'從你的願望開始'));await snap('guest-no-recommendation-read');
 await btn(page,'最新上架').click();
 await shown(product(page));assert.equal(await sign.count(),0);
 assert.equal(reads().length,1);
 assert.equal(record.requests.some(r=>r.path==='/api/discovery/for-you'),false);
});
