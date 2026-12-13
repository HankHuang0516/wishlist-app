import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4293);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-filter-combinations');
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
function discovery(search) {
  const kind=search.get('source');
  const hasItem=(kind===null||kind==='source')&&(!search.has('condition')||search.get('condition')==='USED')&&(!search.has('county')||search.get('county')==='臺北市');
  return {items:hasItem?[item]:[],categories,nextCursor:null,snapshot:'qa-static',total:hasItem?1:0,
    counts:{listing:0,source:hasItem?1:0,external:0},counties:['臺北市','新北市'],complete:true,generatedAt:date,unknownPriceExcluded:false};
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
const f=p=>p.getByRole('dialog',{name:'篩選商品',exact:true});
const combo=(p,label)=>p.getByRole('combobox',{name:label,exact:true});
const entry=origin+'/explore?'+new URLSearchParams({q:'QA 假資料'});
const apply=p=>btn(p,'套用條件');
const heading=(p,title)=>p.getByRole('heading',{name:title,exact:true});
const ready=(page,fn)=>page.waitForResponse(r=>{const url=new URL(r.url());return url.origin===origin&&url.pathname==='/api/discovery'&&r.status()===200&&fn(url.searchParams);});
qa('source-condition-area-apply-only-after-confirming',390,async({page,reads,snap})=>{
 await page.goto(entry);await shown(product(page));
 await btn(page,'篩選商品').click();const d=f(page);await shown(d);
 const source=combo(d,'商品來源');
 assert.equal(await source.locator('option:checked').textContent(),'全部來源');
 await source.selectOption({label:'公開來源參考'});
 await combo(d,'商品狀況').selectOption('USED');
 await combo(d,'地區').selectOption({label:'臺北市'});
 await combo(d,'主分類').selectOption('electronics');
 await combo(d,'子分類').selectOption('monitors');
 assert.equal(reads().length,1);assert.equal(query(page).get('source'),null);
 await snap('draft-with-combined-filters');
 const applied=ready(page,p=>p.get('sub')==='monitors');
 await apply(d).click();await applied;await absent(d);await shown(product(page));
 assert.deepEqual(reads().at(-1).query,{q:'QA 假資料',main:'electronics',sub:'monitors',source:'source',condition:'USED',county:'臺北市'});
 const card=page.getByTestId('discovery-products');
 await shown(exact(card,'公開來源'));await shown(exact(card,'二手 · 臺北市'));
 await shown(btn(card,'查看商品：'+title));await shown(exact(card,'2 張'));
 await snap('filtered-source');
});
qa('discard-draft-then-clear-empty-filter-result-with-search-retained',980,async({page,reads,snap})=>{
 await page.goto(entry);await shown(product(page));
 const opener=btn(page,'篩選商品');await opener.click();const d=f(page);
 await combo(d,'商品來源').selectOption({label:'授權外部商品'});
 await combo(d,'地區').selectOption({label:'新北市'});
 await d.press('Escape');await absent(d);
 assert.equal(reads().length,1);assert.equal(query(page).get('source'),null);assert(await opener.evaluate(e=>e===document.activeElement));
 await opener.click();await shown(d);assert.equal(await combo(d,'商品來源').inputValue(),'all');
 await combo(d,'商品來源').selectOption({label:'授權外部商品'});
 const noResults=ready(page,p=>p.get('source')==='external');
 await apply(d).click();await noResults;await absent(d);
 await shown(exact(page,'目前沒有符合全部條件的商品，可調整預算或分類。'));
 assert.equal(await product(page).count(),0);await snap('confirmed-empty');
 const cleared=ready(page,p=>p.get('q')==='QA 假資料'&&!p.has('source'));
 await btn(page,'清除篩選').click();await cleared;await shown(product(page));
 assert.equal(query(page).get('q'),'QA 假資料');assert.equal(query(page).get('source'),null);
 assert.equal(reads().length,3);await snap('search-retained');
});
qa('visitor-personal-feed-never-requests-private-recommendations',390,async({page,reads,record,snap})=>{
 await page.goto(entry);await shown(product(page));
 const tabs=page.getByRole('navigation',{name:'探索動態',exact:true});await shown(tabs);
 const pick=btn(tabs,'你會想要');await pick.click();
 await shown(heading(page,'為你挑選'));
 await shown(exact(page,'登入後，依你的願望名稱與購買上限推薦商品。'));
 assert.equal(await pick.getAttribute('aria-current'),'page');
 assert.equal(await combo(page,'排序').locator('option:checked').textContent(),'願望相關優先');
 const login=page.getByRole('link',{name:'登入 Wishlist',exact:true});await shown(login);
 assert.equal(await login.getAttribute('href'),'/login');
 assert.equal(record.requests.filter(x=>x.path==='/api/discovery/for-you').length,0);
 await snap('sign-in-notice');
 const returned=ready(page,p=>p.get('q')==='QA 假資料');
 const newest=btn(tabs,'最新上架');await newest.click();await returned;await shown(product(page));
 assert.equal(await newest.getAttribute('aria-current'),'page');
 assert.equal(reads().length,2);assert.equal(reads().at(-1).query.q,'QA 假資料');
});
