import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4562);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-product-press-navigation');
const ts = '2026-12-12T00:00:00Z';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const externalId = '4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sourcePath = '/products/source/' + id;
const externalPath = '/products/external/' + externalId;
const photo = n => ({id:'qa-photo-'+n,url:origin+'/__qa-product-'+n+'.svg',thumbnailUrl:origin+'/__qa-product-'+n+'.svg'});
const fixture = (kind, productId) => ({
  kind,id:productId,key:kind+':'+productId,title:kind==='source'?'合成來源檯燈':'合成外部玩具',
  description:'本機測試資料，不是真實商品',mainId:'home',subId:'unclassified',
  price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,
  photos:kind==='source'?[photo(1),photo(2)]:[],thumbnailUrl:kind==='source'?photo(1).url:null,
  county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,
  date:ts,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null,
});
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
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
async function setupCase(name,width,responses=[200],locale="zh-TW") {
    const context=await browser.newContext({viewport:{width,height:420},locale});
    const page=await context.newPage();
    const record={name,width,locale,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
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
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      if(window===window.top){
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale',locale);
      }
    },locale);
    let attempts=0;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (/^\/__qa-product-[12]\.svg$/.test(path)) {
        const fill=path.endsWith('1.svg')?'#317993':'#B6682D';
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="'+fill+'"/></svg>'});
      }
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (!u.search && (path==='/api/discovery'+sourcePath || path==='/api/discovery'+externalPath)) {
        const reply=responses[attempts++];
        const status=typeof reply==='number'?reply:reply?.status;
        if (status===undefined) {record.unexpected.push('extra product read '+path);return route.abort();}
        entry.status=status;
        const item=path.endsWith(id)?fixture('source',id):fixture('external',externalId);
        const json=status===200?{items:[item],categories:[],counties:['臺北市'],total:1,nextCursor:null,complete:true,generatedAt:ts,counts:{listing:0,source:item.kind==='source'?1:0,external:item.kind==='external'?1:0}}
          :{errorCode:status===404?'DISCOVERY_PRODUCT_UNAVAILABLE':'DISCOVERY_UNAVAILABLE'};
        if(reply?.hold) await reply.hold;
        return route.fulfill({status,json:reply?.json??json});
      }
      if (path==='/api/discovery' && ['unavailable-explore-then-back','ready-explore-then-back'].includes(name)) {
        entry.status=200;return route.fulfill({json:{items:[],categories:[],counties:[],total:0,
          nextCursor:null,complete:true,generatedAt:ts,counts:{listing:0,source:0,external:0}}});
      }
      if (path==='/api/product-interest' && /^((source|external):)[a-f0-9-]+$/.test(u.searchParams.get('keys')||'')) {
        entry.status=200;return route.fulfill({json:{capturedAt:ts,windowDays:7,items:[]}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.filter(x=>x.path.startsWith('/api/discovery/products/')).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    ([404,429,503].includes(x.status))&&url===origin+x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,[200,200]);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    for (const path of [sourcePath,externalPath]) {
      await page.goto(origin+path,{timeout:90000});
      await shown(heading(page,'商品詳情'));
    }
    clean(record);assert.deepEqual(statuses(record),[200,200]);record.result='PASS';
  } finally {await context.close();}
}
function qa(name,width,responses,run,locale,{allowSkippedLast=false}={}) {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,locale);
    try {
      await run({page,snap,record});
      const actual=statuses(record), expected=responses.map(r=>typeof r==='number'?r:r.status);
      // On an immediate Back the next screen can be interrupted before it mounts.
      if(allowSkippedLast&&actual.length===expected.length-1) expected.pop();
      assert.deepEqual(actual,expected);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const unavailable='商品已停止公開或連結無效';
const temporary='暫時無法載入商品';
const retry='重新載入商品';
const loading='正在載入商品…';
const readCount=r=>statuses(r).length;
const exploreCount=r=>r.requests.filter(r=>r.path==='/api/discovery').length;
function gate(status){
 let release;
 const hold=new Promise(resolve=>{release=resolve;});
 return {reply:{status,hold},release};
}
async function reach(locator){
 await shown(locator);
 const pos=await locator.evaluate(el=>{
   const before=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const rect=el.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
   return {before,after:scrollY,x,y,hit:el.contains(document.elementFromPoint(x,y))};
 });
 assert(pos.hit,'the pointer hits the target control');
 return pos;
}
async function pressThenRelease(page,loc,whileHeld){
 const pt=await reach(loc);
 await page.mouse.move(pt.x,pt.y);await page.mouse.down();
 try{await new Promise(resolve=>setTimeout(resolve,550));await whileHeld();}
 finally{await page.mouse.up();}
 return pt;
}
for(const [name,width,path,first,initial,title] of [
 ['withdrawn-reload-on-release',390,sourcePath,404,unavailable,'合成來源檯燈'],
 ['temporary-reload-on-release',980,externalPath,503,temporary,'合成外部玩具'],
]){
 const pending=gate(first);
 qa(name,width,[first,pending.reply,200],async({page,snap,record})=>{
   const url=origin+path;
   try {
     await page.goto(url);await shown(heading(page,initial));
     const control=button(page,retry);
     const pt=await pressThenRelease(page,control,async()=>{
       assert.equal(readCount(record),1);assert.equal(page.url(),url);
       await shown(heading(page,initial));
     });
     await shown(page.getByText(loading,{exact:true}));
     assert.equal(await control.count(),0);
     if(first===503){
       if(readCount(record)===1) await page.waitForRequest(origin+'/api/discovery'+path);
       await page.mouse.click(pt.x,pt.y);
       assert.equal(readCount(record),2,'clicking the former retry position while loading does not queue another read');
       await shown(page.getByText(loading,{exact:true}));
     }
     await snap('only-loading-after-release');
     pending.release();await shown(heading(page,initial));
     assert.equal(readCount(record),2);
     await control.click();await shown(heading(page,title));
     assert.equal(page.url(),url);
     assert.equal(readCount(record),3);
   }finally{pending.release();}
 });
}
for(const [name,width,first,initial,label] of [
 ['unavailable-explore-then-back',390,404,unavailable,'到探索看看其他商品'],
 ['ready-explore-then-back',980,200,'合成來源檯燈','到探索看更多商品'],
]){
 qa(name,width,[first,first,first],async({page,snap,record})=>{
   const start=origin+sourcePath+'?qa=press';
   const link=page.getByRole('link',{name:label,exact:true});
   await page.goto(start);await shown(heading(page,initial));
   await page.evaluate(atBottom=>window.scrollTo(0,atBottom?document.documentElement.scrollHeight:0),first===404);
   const pos=await reach(link);
   assert(pos.after!==pos.before,'the expected link requires scrolling into view');
   record.scrolledControl=pos;
   await snap('explore-control-reachable-after-scroll');
   await pressThenRelease(page,link,async()=>{
     assert.equal(page.url(),start);assert.equal(exploreCount(record),0);
   });
   await page.waitForURL(origin+'/explore');
   await shown(heading(page,'換個條件，再找找'));
   await page.goBack();await page.waitForURL(start);await shown(heading(page,initial));
   assert.equal(readCount(record),2);
   await reach(link);await link.click();
   await page.waitForURL(origin+'/explore');
   await page.goBack();await page.waitForURL(start);await shown(heading(page,initial));
   assert([2,3].includes(readCount(record)));
   record.immediateBack={originalUrl:page.url(),reads:readCount(record)};
 },'zh-TW',{allowSkippedLast:true});
}
qa('public-source-and-invalid-product-display-in-english',390,[200],async({page,snap,record})=>{
 await page.goto(origin+sourcePath);
 await shown(heading(page,'Item details'));await shown(heading(page,'合成來源檯燈'));
 const linked=page.getByRole('article').getByRole('link',{name:'See more items in Explore',exact:true});
 assert.equal(await linked.getAttribute('href'),'/explore');
 await page.goto(origin+'/products/unrecognized/'+id);
 await shown(heading(page,'This item is no longer public, or the link is invalid'));
 await shown(page.getByText('A public-source item may have been sold, withdrawn or changed.',{exact:true}));
 assert.equal(await heading(page,'Item details').count(),0);
 assert.equal(await button(page,'Reload item').count(),0);
 assert.equal(readCount(record),1);
 await snap('english-invalid-no-request');
},'en-US');
