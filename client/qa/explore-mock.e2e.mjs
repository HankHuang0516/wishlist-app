import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4178);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'qa-evidence');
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
  const empty = q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200;
  return {items:empty?[]:[item],categories,nextCursor:null,snapshot:'qa-static',total:empty?0:1,counts:{listing:0,source:empty?0:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!search.get('max')};
}
before(async () => {
  await mkdir(output, {recursive:true});
  // Development render only: no env values or hooks from a user's shell are propagated.
  const env = {PATH:process.env.PATH, HOME:process.env.HOME, VITE_API_URL:origin};
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'], {env, stdio:['ignore','pipe','pipe']});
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
    const snap=async tag=>{ const file=name+'-'+tag+'.png'; await page.screenshot({path:join(output,file),animations:'disabled'});record.screens.push(file); };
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
  test(name,{timeout:45000},async()=>{
    const {page,context,reads,snap,record,options}=await setupCase(name,width);
    try {
      await scenario({page,options,reads,snap,record});
      assert.deepEqual(record.unexpected,[]);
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

qa('explore-search-clear',390,async ({page,reads,snap})=>{
  await page.goto(origin+'/explore');
  await shown(product(page));
  await snap('populated');
  const search=page.getByRole('textbox',{name:'搜尋商品或品牌'});
  await search.fill(' QA 無結果 ');
  await search.press('Enter');
  await shown(page.getByRole('heading',{name:'換個條件，再找找'}));
  await absent(product(page));
  assert.equal(query(page).get('q'),'QA 無結果');
  assert.equal(reads().at(-1).query.q,'QA 無結果');
  assert(await bodyFits(page));
  await snap('empty');
  await page.getByRole('button',{name:'清除搜尋'}).click();
  await shown(product(page));
  assert.equal(await search.inputValue(),'');
  assert.equal(query(page).has('q'),false);
  assert.equal(reads().at(-1).query.q,undefined);
  await snap('restored');
});
const exerciseFilterDrawer = async ({page,reads,snap,record})=>{
  await page.goto(origin+'/explore?sort=price-asc');
  await shown(product(page));
  await page.getByRole('button',{name:'篩選商品'}).click();
  const dialog=page.getByRole('dialog',{name:'篩選商品'});
  await shown(dialog);
  await dialog.getByRole('combobox',{name:'主分類'}).selectOption('electronics');
  await dialog.getByRole('combobox',{name:'子分類'}).selectOption('monitors');
  await dialog.getByRole('combobox',{name:'商品狀況'}).selectOption('USED');
  await dialog.getByRole('combobox',{name:'商品來源'}).selectOption('source');
  await dialog.getByRole('combobox',{name:'地區'}).selectOption('臺北市');
  await dialog.getByRole('spinbutton',{name:'最高價格'}).fill('1500');
  assert.equal(reads().length,1,'draft must not issue a product read');
  await snap('draft');
  await dialog.getByRole('button',{name:'套用條件'}).click();
  await absent(dialog);
  await shown(page.getByRole('button',{name:'清除篩選'}));
  await shown(product(page));
  for (const [k,v] of Object.entries({main:'electronics',sub:'monitors',source:'source',condition:'USED',county:'臺北市',max:'1500',sort:'price-asc'})) {
    assert.equal(query(page).get(k),v); assert.equal(reads().at(-1).query[k],v);
  }
  const dimensions = await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,
    outside:[...document.querySelectorAll('main *')].flatMap(el=>{
      const rect=el.getBoundingClientRect();
      return rect.width>0&&rect.right>innerWidth&&!el.closest('[class*="sr-only"]')?[{element:el.tagName,className:el.getAttribute('class'),right:Math.round(rect.right)}]:[];
    }).slice(0,12)}));
  record.appliedLayout=dimensions;
  await snap('applied');
  await page.getByRole('button',{name:'清除篩選'}).click();
  await absent(page.getByRole('button',{name:'清除篩選'}));
  await shown(product(page));
  assert.equal(new URL(page.url()).search,'');
  await snap('cleared');
  assert(dimensions.document<=dimensions.viewport,'horizontal overflow after filters apply: '+JSON.stringify(dimensions));
};
qa('explore-filter-drawer-390',390,exerciseFilterDrawer);
qa('explore-filter-drawer-320',320,exerciseFilterDrawer);
qa('explore-detail-photo-return',390,async ({page,reads,snap})=>{
  await page.goto(origin+'/explore?sort=price-asc');
  const button=page.getByRole('button',{name:'查看商品：'+title});
  await shown(button);
  const prior=reads().length;
  await button.click();
  const dialog=page.getByRole('dialog',{name:'商品詳情'});
  await shown(dialog);
  assert.equal(query(page).get('open'),key);
  assert.equal(query(page).get('sort'),'price-asc');
  await shown(dialog.getByText('1 / 2',{exact:true}));
  assert(await dialog.getByRole('button',{name:'上一張照片'}).isDisabled());
  await dialog.getByRole('button',{name:'下一張照片'}).click();
  await shown(dialog.getByText('2 / 2',{exact:true}));
  assert(await dialog.getByRole('button',{name:'下一張照片'}).isDisabled());
  const image=dialog.getByRole('img',{name:title});
  assert.match(await image.getAttribute('src'),/__qa-photo-2\.svg$/);
  await image.evaluate(el=>el.decode());
  await snap('image-two');
  await dialog.getByRole('button',{name:'上一張照片'}).click();
  await shown(dialog.getByText('1 / 2',{exact:true}));
  await dialog.getByRole('button',{name:'關閉',exact:true}).click();
  await absent(dialog);await shown(button);
  assert.equal(query(page).has('open'),false);
  assert.equal(query(page).get('sort'),'price-asc');
  assert.equal(reads().length,prior,'local photo paging and details must not refetch the list');
  await snap('returned');
});
qa('explore-loading-error-recovery',390,async ({page,options,reads,snap})=>{
  options.delayFirst=true;options.failSearch=true;
  await page.goto(origin+'/explore?q=QA');
  await shown(page.getByText('正在尋找好物…',{exact:true}));
  await absent(product(page));
  await snap('loading');
  assert(options.searchDelay);
  options.searchDelay();
  await shown(page.getByRole('alert').getByText(/暫時無法讀取商品/));
  await absent(product(page));
  assert.equal(await page.getByRole('textbox',{name:'搜尋商品或品牌'}).inputValue(),'QA');
  assert.equal(reads().at(-1).status,503);
  await snap('failed-read');
  options.failSearch=false;
  await page.getByRole('button',{name:'重新讀取'}).click();
  await shown(product(page));
  await absent(page.getByText(/暫時無法讀取商品/));
  assert.equal(query(page).get('q'),'QA');
  assert.equal(reads().at(-1).query.q,'QA');
  assert.equal(reads().at(-1).status,200);
  await snap('recovered');
});
qa('explore-guest-recommendations-login-back',390,async ({page,reads,snap})=>{
  await page.goto(origin+'/explore?q=QA');
  await shown(product(page));
  const prior = reads().length;
  await page.getByRole('button',{name:'你會想要'}).click();
  await shown(page.getByRole('heading',{name:'從你的願望開始'}));
  await absent(product(page));
  const login=page.getByRole('link',{name:'登入 Wishlist'});
  await shown(login);
  assert.equal(await login.getAttribute('href'),'/login');
  assert.equal(query(page).get('q'),'QA');
  assert.equal(reads().length,prior);
  await snap('guest-gate');
  await login.click();
  await page.waitForURL(origin+'/login');
  await shown(page.locator('#identifier'));
  await snap('login');
  await page.goBack();
  await shown(page.getByRole('heading',{name:'從你的願望開始'}));
  await shown(login);
  assert.equal(query(page).get('feed'),'for-you');
  assert.equal(query(page).get('q'),'QA');
  await snap('back');
});
qa('explore-desktop-search-button',1024,async ({page,reads,snap})=>{
  await page.goto(origin+'/explore?q=QA');
  await shown(product(page));
  await page.getByRole('textbox',{name:'搜尋商品或品牌'}).fill('QA 無結果');
  await page.getByRole('button',{name:'搜尋',exact:true}).click();
  const heading=page.getByRole('heading',{name:'換個條件，再找找'});
  await shown(heading);
  await absent(product(page));
  assert.equal(reads().at(-1).query.q,'QA 無結果');
  await snap('empty');
  await page.getByRole('button',{name:'看看全部商品'}).click();
  await shown(product(page));await absent(heading);
  assert.equal(query(page).has('q'),false);
  await snap('browse-all');
});
qa('explore-text-scale-150',390,async ({page,snap,record})=>{
  await page.goto(origin+'/explore');
  await shown(product(page));
  const scale=await page.evaluate(()=>{
    const region=document.querySelector('.explore-discovery');
    const title=region.querySelector('h1');
    const search=region.querySelector('.discovery-search input');
    const font=el=>parseFloat(getComputedStyle(el).fontSize);
    const before={title:font(title),search:font(search)};
    // Simulate increased text only, without shrinking the CSS viewport via full-page zoom.
    const run=[region,...region.querySelectorAll('h1,h2,h3,p,strong,button,input,select,a,label,span')].map(el=>[el,font(el)]);
    for(const [el,px] of run) el.style.setProperty('font-size',px*1.5+'px','important');
    const after={title:font(title),search:font(search)};
    return {before,after,viewport:innerWidth,document:document.documentElement.scrollWidth};
  });
  record.textScale=scale;
  assert.deepEqual(scale.after,{title:scale.before.title*1.5,search:scale.before.search*1.5});
  await snap('scaled');
  assert(scale.document<=scale.viewport,'150% CSS text-size overflow: '+JSON.stringify(scale));
  await shown(page.getByRole('textbox',{name:'搜尋商品或品牌'}));
  const detail=page.getByRole('button',{name:'查看商品：'+title});
  await detail.click();
  const dialog=page.getByRole('dialog',{name:'商品詳情'});
  await shown(dialog);
  await dialog.getByRole('button',{name:'關閉',exact:true}).click();
  await absent(dialog);
  await shown(detail);
});

