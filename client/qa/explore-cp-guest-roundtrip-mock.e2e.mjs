import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4555);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-cp-guest-roundtrip');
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
    const context=await browser.newContext({viewport:{width,height:500},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg';
      await page.evaluate(async()=>{
        for(const a of document.querySelectorAll('a[href^="mailto:" i]')){
          a.textContent='Email redacted';for(const attr of ['href','title','aria-label'])a.removeAttribute(attr);
        }
        for(const field of document.querySelectorAll('input[type=email],#profile-email')){
          field.value='';field.removeAttribute('placeholder');
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.evaluate(()=>document.body.innerText.includes('@')||
        [...document.querySelectorAll('input,textarea')].some(n=>n.getClientRects().length&&((n.value||'')+(n.placeholder||'')).includes('@'))||
        Boolean(document.querySelector('a[href^="mailto:" i]'))),false,'no email in screenshot DOM');
      await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      if(window===window.top){Object.defineProperty(navigator,'serviceWorker',{value:undefined});localStorage.setItem('user-locale','zh-TW');}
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
        if(options.cpWait)await options.cpWait;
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
      record.result=record.historyObservation?'OBSERVATION':'PASS';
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
const cpPanel=p=>p.locator('.discovery-cp-panel');
const login=p=>cpPanel(p).getByRole('link',{name:'登入以核對比較依據',exact:true});
const cpReads=r=>r.requests.filter(x=>x.path==='/api/discovery/cp');
const feedSite=cpPath+'&q='+encodeURIComponent('QA 待核對');
async function hit(entry){
 await shown(entry);
 return entry.evaluate(el=>{
   const from=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   return {from,to:scrollY,x,y,hit:el.contains(document.elementFromPoint(x,y))};
 });
}
qa('guest-pending-evidence-login-scroll-hold-and-return',390,async({page,snap,record})=>{
 await page.goto(origin+feedSite);
 const a=login(page);
 await shown(a);assert.equal(await a.getAttribute('href'),'/login');
 assert.equal(await cpPanel(page).getByRole('button',{name:'核對這批商品的比較依據'}).count(),0);
 await page.evaluate(()=>window.scrollTo(0,0));
 const h=await hit(a);assert(h.hit&&h.to>h.from);
 await snap('only-a-sign-in-link');
 await page.mouse.move(h.x,h.y);await page.mouse.down();
 try{
   await new Promise(r=>setTimeout(r,550));
   assert(new URL(page.url()).pathname==='/explore');
 }finally{await page.mouse.up();}
 await page.waitForURL(origin+'/login');
 await shown(page.getByRole('heading',{name:'歡迎回來',exact:true}));
 await page.goBack();await page.waitForURL(origin+feedSite);
 await shown(a);
 await a.click();await page.waitForURL(origin+'/login');
 await page.goBack();await page.waitForURL(origin+feedSite);
 await shown(a);
 assert(cpReads(record).every(r=>r.query.q==='QA 待核對'));
});

qa('wait-for-cp-results-before-showing-the-guest-check-link',980,async({page,snap,record,options})=>{
 let release;options.cpWait=new Promise(r=>{release=r;});
 try{
   await page.goto(origin+feedSite);
   await shown(page.locator('.discovery-grid[aria-busy=true]'));
   assert.equal(await login(page).count(),0);
   await page.keyboard.press('Tab');
   assert.equal(await login(page).count(),0);
 }finally{release();}
 await shown(login(page));
 assert.equal(await login(page).getAttribute('href'),'/login');
 const sort=page.getByRole('combobox',{name:'排序',exact:true});
 assert.equal(await sort.inputValue(),'cp');
 assert.equal((await sort.locator('option[value=cp]').textContent()).trim(),'比較結果優先');
 const retailOptions=[
   ['retail-ratio-asc','原價折數低至高'],['retail-ratio-desc','原價折數高至低'],['retail-savings-desc','比原價省最多'],
 ];
 for(const [value,label] of retailOptions)assert.equal((await sort.locator('option[value="'+value+'"]').textContent()).trim(),label);
 await btn(page,'篩選商品').click();
 const filter=page.getByRole('dialog',{name:'篩選商品',exact:true});
 await shown(filter);
 const filterSort=filter.getByRole('combobox',{name:'排序',exact:true});
 for(const [value,label] of retailOptions)assert.equal((await filterSort.locator('option[value="'+value+'"]').textContent()).trim(),label);
 await btn(filter,'關閉').click();await absent(filter);
 await snap('comparison-sort-default-after-read');
 assert.equal(cpReads(record).length,1);
});

const feedNav=p=>p.getByRole('navigation',{name:'探索動態'}).getByRole('button',{name:'高CP激推',exact:true});
const startFeed=origin+'/explore?q='+encodeURIComponent('QA 待核對');
qa('short-feed-scroll-hold-release-and-one-back',390,async({page,snap,record,reads})=>{
 await page.goto(startFeed);await shown(product(page));
 const ctrl=feedNav(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const where=await hit(ctrl);assert(where.hit&&where.to<where.from);
 await page.mouse.move(where.x,where.y);await page.mouse.down();
 try{
   await new Promise(r=>setTimeout(r,550));
   assert.equal(page.url(),startFeed);
 }finally{await page.mouse.up();}
 await shown(login(page));
 assert.equal(query(page).get('q'),'QA 待核對');
 assert.equal(cpReads(record).length,1);
 await snap('short-screen-high-value-feed');
 await page.goBack();await page.waitForURL(startFeed);
 await shown(product(page));
 await ctrl.click();await shown(login(page));
 await page.goBack();await page.waitForURL(startFeed);await shown(product(page));
 assert.equal(reads().at(-1).query.q,'QA 待核對');
});
qa('rapid-cp-feed-history-observation',390,async({page,snap,record})=>{
 await page.goto(startFeed);await shown(product(page));
 const ctrl=feedNav(page);
 await ctrl.dblclick();await shown(login(page));
 await page.goBack();
 const firstBackStillCp=query(page).get('feed')==='cp';
 record.historyObservation={firstBackStillCp};
 if(firstBackStillCp){
   await shown(login(page));
   await snap('first-back-still-on-comparison');
   await page.goBack();
 }
 await page.waitForURL(startFeed);await shown(product(page));
});
