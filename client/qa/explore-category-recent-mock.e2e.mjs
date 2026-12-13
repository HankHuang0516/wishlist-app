import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4454);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-category-recent');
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
const child=(id,label,en,count=0)=>({id,label,en,count,thumbnailUrl:null});
const category=(id,label,en,children,count=0)=>({id,label,en,icon:'tag',children,count});
const categories=[
  category('electronics','3C數位','Electronics',[child('monitors','電腦螢幕','Monitors',1),child('phones','行動電話','Phones')],1),
  category('books','書籍','Books',[child('comics','漫畫與圖像小說','Manga and graphic novels'),child('children','兒童讀物','Children’s books')]),
  category('appliances','家電','Appliances',[child('kitchen','廚房家電','Kitchen appliances'),child('cleaning','清潔家電','Cleaning appliances'),child('climate','空調家電','Climate appliances')]),
  category('home','家具居家','Home & Living',[child('furniture','家具','Furniture'),child('storage','儲物用品','Storage')]),
  category('kids','親子用品','Kids',[child('strollers','嬰童外出','Baby travel')])
];
function discovery(search) {
  const q = search.get('q') || '';
  const empty = (search.has('main') && search.get('main')!==item.mainId) || (search.has('sub') && search.get('sub')!==item.subId) || q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200 || +(search.get('min') || '0') > 1200;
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
    await context.addInitScript(({name,origin})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window!==window.top)return;
      localStorage.setItem('user-locale','zh-TW');
      const key='wishlist-category-recents:'+origin+':guest';
      if(name==='recent-categories-are-capped-deduped-and-reloaded'&&!sessionStorage.getItem('qa-recents-seeded')){
        localStorage.setItem(key,'{ invalid QA fixture');sessionStorage.setItem('qa-recents-seeded','1');
      }
      if(name==='mobile-back-and-parent-commit-work-when-recents-cannot-save'){
        const native=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          if(k===key)throw new DOMException('Local QA storage refusal','QuotaExceededError');
          return native.call(this,k,v);
        };
      }
    },{name,origin});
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
const labels=p=>p.locator('.category-results button > span');
async function onlyMatch(d,keyword,expected) {
 await search(d).fill(keyword);
 await shown(exact(d.locator('.category-results'),expected));
 assert.deepEqual(await labels(d).allTextContents(),[expected],keyword);
}
async function start(page) {
 await page.goto(origin+'/explore');await shown(product(page));
 const trigger=btn(page,'所有分類');
 await trigger.click();const dialog=chooser(page);await shown(dialog);
 return {dialog,trigger};
}
const current=(d,label)=>btn(d.locator('.category-parents'),label);
const childPanel=d=>d.locator('.category-children');
const recentPane=d=>d.locator('.category-recents');
const recentTexts=d=>recentPane(d).getByRole('button').allTextContents();
const getSelected=p=>p.locator('.category-trigger');
const fit=d=>d.evaluate(el=>Number.parseFloat(el.style.getPropertyValue('--category-space')));
const focused=el=>el.evaluate(x=>x===document.activeElement);
const keyName='wishlist-category-recents:'+origin+':guest';
async function changeCategory(page,m,s,action){
 const ready=page.waitForResponse(r=>{
  const u=new URL(r.url());
  return u.origin===origin&&u.pathname==='/api/discovery'&&u.searchParams.get('main')===m&&u.searchParams.get('sub')===s&&r.status()===200;
 });
 await action();await ready;await absent(chooser(page));
 assert.deepEqual([query(page).get('main'),query(page).get('sub')],[m,s]);
}
qa('desktop-hover-cancels-and-dialog-wraps-focus',980,async({page,reads,snap})=>{
 const {dialog:d,trigger}=await start(page);
 assert.equal(await focused(search(d)),true);
 assert.equal(await d.locator('.category-parents').getAttribute('aria-label'),'主分類');
 const first=await fit(d);assert(first>=100);
 await page.setViewportSize({width:980,height:720});
 await page.waitForFunction(previous=>Number.parseFloat(document.querySelector('.category-popover').style.getPropertyValue('--category-space'))<previous,first);
 assert(await fit(d)<first);
 await current(d,'家電').hover();
 await search(d).hover();
 await new Promise(r=>setTimeout(r,230));
 assert.equal(await current(d,'3C數位').getAttribute('aria-current'),'true');
 await current(d,'家電').hover();
 await shown(exact(childPanel(d),'廚房家電'));
 assert.equal(await current(d,'家電').getAttribute('aria-current'),'true');
 await current(d,'親子用品').hover();
 await shown(exact(childPanel(d),'嬰童外出'));
 await search(d).focus();
 await page.keyboard.press('Shift+Tab');
 assert.equal(await focused(btn(childPanel(d),'嬰童外出')),true);
 await page.keyboard.press('Tab');
 assert.equal(await focused(search(d)),true);
 await snap('hover-and-keyboard');
 await page.keyboard.press('Escape');await absent(d);
 assert.equal(await focused(trigger),true);
 assert.equal(await trigger.getAttribute('aria-expanded'),'false');
 await trigger.click();await shown(d);
 await d.locator('..').locator('.category-scrim').click({position:{x:10,y:10}});
 await absent(d);assert.equal(await focused(trigger),true);
 assert.equal(reads().length,1);
 assert.equal(query(page).get('main'),null);
});
qa('recent-categories-are-capped-deduped-and-reloaded',980,async({page,reads,snap})=>{
 const {dialog:d}=await start(page);
 assert.deepEqual(await recentTexts(d),[]);
 const sequence=[['electronics','3C數位'],['books','書籍'],['appliances','家電'],['home','家具居家'],['kids','親子用品']];
 async function commit([id,label]){
  await current(d,label).click();
  await changeCategory(page,id,null,()=>btn(childPanel(d),'全部 '+label).click());
  await getSelected(page).click();await shown(d);
 }
 for(const c of sequence)await commit(c);
 assert.deepEqual(await recentTexts(d),['親子用品','家具居家','家電','書籍']);
 await changeCategory(page,'appliances',null,()=>btn(recentPane(d),'家電').click());
 await getSelected(page).click();await shown(d);
 assert.deepEqual(await recentTexts(d),['家電','親子用品','家具居家','書籍']);
 assert.equal(reads().length,7);
 const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),keyName);
 assert.deepEqual(saved.map(x=>x.main),['appliances','kids','home','books']);
 await page.reload();await shown(btn(page,'家電'));
 await getSelected(page).click();await shown(d);
 assert.deepEqual(await recentTexts(d),['家電','親子用品','家具居家','書籍']);
 assert.equal(reads().length,8);
 await snap('recent-four');
});
qa('mobile-back-and-parent-commit-work-when-recents-cannot-save',390,async({page,reads,snap})=>{
 const {dialog:d}=await start(page);
 const books=current(d,'書籍');
 await books.click();const back=btn(childPanel(d),'返回');
 await shown(back);await back.click();await shown(books);
 assert.equal(reads().length,1);
 await books.click();await shown(back);
 await snap('mobile-parent');
 await changeCategory(page,'books',null,()=>btn(childPanel(d),'全部 書籍').click());
 assert.equal(reads().length,2);
 await getSelected(page).click();await shown(d);
 assert.deepEqual(await recentTexts(d),['書籍']);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),keyName),null);
 await page.reload();await shown(btn(page,'書籍'));
 await getSelected(page).click();await shown(d);
 assert.deepEqual(await recentTexts(d),[]);
 assert.equal(reads().length,3);
 await snap('category-kept-no-recent');
});
