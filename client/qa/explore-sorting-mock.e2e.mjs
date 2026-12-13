import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4291);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-sorting');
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
const retail=(price)=>({price,priceType:'RETAIL_REGULAR',sourceUrl:'https://example.invalid/qa-retail',sourceTitle:'QA 合成原價來源',checkedAt:date});
const first={...item,price:1200,priceText:'1200',retail:retail(3000)};
const second={...item,id:'4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',key:'source:4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 title:'QA 假資料鍵盤',price:900,priceText:'900',retail:retail(1200)};
const unknown={...item,id:'4ccccccc-cccc-4ccc-8ccc-cccccccccccc',key:'source:4ccccccc-cccc-4ccc-8ccc-cccccccccccc',
 title:'QA 尚無標價商品',price:null,priceText:null,priceUnitVerified:false};
const allKeys=new Set([first.key,second.key,unknown.key]);
const ordered={
 newest:[second,first,unknown],
 'price-asc':[second,first,unknown],
 'price-desc':[first,second,unknown],
 'retail-ratio-asc':[first,second,unknown],
 'retail-ratio-desc':[second,first,unknown],
 'retail-savings-desc':[first,second,unknown],
};
function discovery(search) {
  const items=ordered[search.get('sort')||'newest'];
  if(!items)throw Error('Unsupported test sort');
  const facets=categories.map(c=>c.id==='electronics'?{...c,count:items.length,children:c.children.map(s=>s.id==='monitors'?{...s,count:items.length}:s)}:c);
  return {items,categories:facets,nextCursor:null,snapshot:'qa-static',total:items.length,counts:{listing:0,source:items.length,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:false};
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
const sort=p=>p.getByRole('combobox',{name:'排序',exact:true});
const cards=p=>p.getByTestId('discovery-products');
const titles=p=>cards(p).locator('.discovery-product-title');
const expectedOrder=items=>items.map(i=>i.title);
const direct=origin+'/explore?'+new URLSearchParams({main:'electronics',q:'QA 假資料'});
async function changeSort(page,value){
 const response=page.waitForResponse(r=>{
  const url=new URL(r.url());
  return url.origin===origin&&url.pathname==='/api/discovery'&&r.status()===200&&
    (url.searchParams.get('sort')||'newest')===value;
 });
 await sort(page).selectOption(value);await response;
 await shown(titles(page).first());
 assert.deepEqual(await titles(page).allTextContents(),expectedOrder(ordered[value]));
 assert.equal(query(page).get('sort')||'newest',value);
}
qa('asking-price-sort-retains-search-and-category',390,async({page,reads,snap})=>{
 await page.goto(direct);await shown(product(page));
 assert.equal(await sort(page).inputValue(),'newest');
 assert.equal(await sort(page).locator('option:checked').textContent(),'最新優先');
 await changeSort(page,'price-desc');
 assert.equal(await sort(page).locator('option:checked').textContent(),'價格高至低');
 await shown(exact(cards(page).locator('[data-product-key="'+unknown.key+'"]'),'價格待詢問'));
 await snap('price-high-to-low');
 await changeSort(page,'price-asc');
 assert.equal(await sort(page).locator('option:checked').textContent(),'價格低至高');
 await changeSort(page,'newest');
 assert.deepEqual(reads().map(r=>r.query.sort||'newest'),['newest','price-desc','price-asc','newest']);
 for(const r of reads()){assert.equal(r.query.main,'electronics');assert.equal(r.query.q,'QA 假資料');}
});
qa('reference-price-sorts-and-opens-ordinary-retail-evidence',980,async({page,reads,snap})=>{
 await page.goto(direct);await shown(product(page));
 const ratios='已查到參考原價的商品依折數排在前面，沒有參考原價的商品排在最後。';
 const savings='已查到參考原價的商品依省下金額排在前面，沒有參考原價的商品排在最後。';
 await changeSort(page,'retail-ratio-asc');
 assert.equal(await sort(page).locator('option:checked').textContent(),'原價折數低至高');
 await shown(exact(page,ratios));await snap('reference-ratio');
 await changeSort(page,'retail-ratio-desc');
 assert.equal(await sort(page).locator('option:checked').textContent(),'原價折數高至低');
 await shown(exact(page,ratios));
 await changeSort(page,'retail-savings-desc');
 assert.equal(await sort(page).locator('option:checked').textContent(),'比原價省最多');
 await shown(exact(page,savings));await absent(exact(page,ratios));
 const firstCard=cards(page).locator('[data-product-key="'+first.key+'"]');
 await firstCard.locator('.discovery-retail-trigger').click();
 const d=page.getByRole('dialog',{name:'參考原價與來源',exact:true});
 await shown(exact(d,'新品一般售價'));
 const source=d.getByRole('link',{name:'新品一般售價依據',exact:true});
 await shown(source);assert.equal(await source.getAttribute('href'),first.retail.sourceUrl);
 assert.equal(await source.getAttribute('rel'),'noopener noreferrer');
 await snap('ordinary-retail-evidence');
 assert.deepEqual(reads().map(r=>r.query.sort||'newest'),['newest','retail-ratio-asc','retail-ratio-desc','retail-savings-desc']);
});
qa('list-grid-changes-presentation-without-rereading-sorted-products',390,async({page,reads,snap})=>{
 await page.goto(direct+'&sort=price-desc');await shown(product(page));
 const list=btn(page,'列表顯示'),grid=btn(page,'格狀顯示');
 assert.equal(await grid.getAttribute('aria-pressed'),'true');
 await list.click();await page.waitForURL(url=>url.searchParams.get('display')==='list');
 await shown(list.and(page.locator('[aria-pressed=true]')));
 assert.equal(await list.getAttribute('aria-pressed'),'true');
 assert.equal(await cards(page).evaluate(el=>el.classList.contains('as-list')),true);
 assert.deepEqual(await titles(page).allTextContents(),expectedOrder(ordered['price-desc']));
 await snap('list');
 await grid.click();await page.waitForURL(url=>!url.searchParams.has('display'));
 await shown(grid.and(page.locator('[aria-pressed=true]')));
 assert.equal(await grid.getAttribute('aria-pressed'),'true');
 assert.equal(await cards(page).evaluate(el=>el.classList.contains('as-list')),false);
 assert.deepEqual(await titles(page).allTextContents(),expectedOrder(ordered['price-desc']));
 assert.equal(await sort(page).inputValue(),'price-desc');
 assert.equal(reads().length,1);assert.equal(reads()[0].query.display,undefined);
});
