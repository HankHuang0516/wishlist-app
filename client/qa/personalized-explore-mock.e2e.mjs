import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4294);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/personalized-explore');
const date = '2026-12-12T00:00:00.000Z';
const title = 'QA 假資料螢幕';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const key = 'source:' + id;
const user={id:71,phoneNumber:'account:71',name:'合成贈物訪客'};
const fixtureAuth='qa-local-fixture-only';
const routePath='/explore?feed=for-you&sort=recommended';
const budgetId='4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmDelay=Number(process.env.QA_WARMUP_DELAY_MS || 0);
assert(Number.isInteger(warmDelay) && warmDelay>=0 && warmDelay<=60000);
const warmupTimeout=90000;
const svg = (fill) => '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="' + fill + '"/><path fill="none" stroke="#fff" stroke-width="10" d="M120 75h240v150H120zM240 225v35m-50 0h100"/></svg>';
const fixturePhoto = i => ({id: 'qa-image-' + i, url: origin+'/__qa-photo-'+i+'.svg', thumbnailUrl: origin+'/__qa-photo-'+i+'.svg'});
const item = {kind:'source',id,key,title,description:'QA 公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[fixturePhoto(1),fixturePhoto(2)],thumbnailUrl:fixturePhoto(1).thumbnailUrl,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,date,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const matched={...item,title:'合成符合願望螢幕',match:{wishItemId:51,reasons:['NAME'],score:0.8}};
const matchedBudget={...item,id:budgetId,key:'source:'+budgetId,title:'合成符合預算螢幕',match:{wishItemId:52,reasons:['NAME','BUDGET'],score:0.9}};
const gift={...item,title:'QA 假資料免費贈物',price:0,priceText:'免費贈送',mainId:'gifts',subId:'home'};
const categories = [{id:'gifts',label:'贈物專區',en:'Giveaways',icon:'gift',count:1,children:[{id:'home',label:'家具家居',en:'Home',count:1,thumbnailUrl:null}]},{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null},{id:'phones',label:'手機',en:'Phones',count:0,thumbnailUrl:null}]},{id:'books',label:'書籍',en:'Books',icon:'book',count:0,children:[{id:'comics',label:'漫畫',en:'Comics',count:0,thumbnailUrl:null}]}];
function discovery(search) {
  const q = search.get('q') || '';
  const empty = q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200 || +(search.get('min') || '0') > 1200;
  return {items:empty?[]:[search.get('main')==='gifts'?gift:item],categories,nextCursor:null,snapshot:'qa-static',total:empty?0:1,counts:{listing:0,source:empty?0:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!(search.get('min')||search.get('max'))};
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
async function setupCase(name,width,isWarmup=false,scenario={}) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{origin,fixtureAuth,user});
    const options={failSearch:false,delayFirst:false,searchDelay:null,rateOnce:false};
    let delayed=false;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      if (req.method()!=='GET'||req.headers().cookie||(req.headers().authorization&&req.headers().authorization!=='Bearer '+fixtureAuth)) {record.unexpected.push(req.method()+' '+path);return route.abort('blockedbyclient');}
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
      if (path==='/api/discovery/for-you' && req.headers().authorization==='Bearer '+fixtureAuth) {
        entry.status=200;
        if (scenario.gate)await scenario.gate;
        const items=scenario.empty?[]:[matched,matchedBudget];
        try{await route.fulfill({json:{...discovery(u.searchParams),items,total:items.length,counts:{listing:0,source:items.length,external:0}}});}
        finally{scenario.finished?.();}
        return;
      }
      if(!u.search&&req.headers().authorization==='Bearer '+fixtureAuth){
        const body={'/api/users/me':user,'/api/chat/unread':{unreadCount:0},'/api/product-wishes':{lists:[],saved:[]}}[path];
        if(body){entry.status=200;return route.fulfill({json:body});}
      }
      if (path==='/api/discovery/cp') {
        entry.status=200;
        return route.fulfill({json:{...discovery(u.searchParams),items:[],counts:{listing:0,source:0,external:0},total:0,
          cpStatus:{evaluated:0,scored:0,pending:1,providerConfigured:true,assessments:[]}}});
      }
      if (path==='/api/discovery') {
        if (options.rateOnce) {options.rateOnce=false;entry.status=429;
          return route.fulfill({status:429,headers:{'Retry-After':'3'},json:{errorCode:'DISCOVERY_READ_RATE_LIMIT'}});
        }
        if (options.delayFirst && !options.searchDelay) await new Promise(resolve=>{options.searchDelay=resolve;});
        if (options.failSearch) {entry.status=503;return route.fulfill({status:503,json:{errorCode:'DISCOVERY_UNAVAILABLE'}});}
        entry.status=200;return route.fulfill({status:200,json:discovery(u.searchParams)});
      }
      if (path==='/api/product-interest') {entry.status=200;return route.fulfill({status:200,json:{capturedAt:date,windowDays:7,items:u.searchParams.get('keys')?.split(',').filter(k=>[key,matchedBudget.key].includes(k)).map(productKey=>({productKey,canLike:true,likedCount:3,inquiringCount:1,inquiryKind:'PROXY',own:null})) || []}});}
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
      await page.goto(origin+routePath,{timeout:warmupTimeout});
      await page.getByRole('button',{name:matched.title,exact:true}).waitFor({state:'visible'});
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
function qa(name,width,run,scenario={}) {
  test(name,{timeout:90000},async()=>{
    const {page,context,reads,snap,record,options}=await setupCase(name,width,false,scenario);
    try {
      await run({page,reads,snap,record});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      // An explicitly mocked HTTP failure is an expected browser resource message, not an app exception.
      assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(r=>r.status===503&&text.includes('503')&&new URL(url).origin===origin&&new URL(url).pathname===r.path)),[]);
      record.result='PASS';
    } catch (e) {record.result='FAIL';record.error=e.message;await snap('failure').catch(()=>{});throw e;}
    finally {evidence.push(record);await context.close();}
  });
}
const product = page => page.getByRole('button',{name:matched.title,exact:true});
const shown = locator => locator.waitFor({state:'visible'});
const absent = locator => locator.waitFor({state:'hidden'});
const query = page => new URL(page.url()).searchParams;
const bodyFits = page => page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

const exact=(p,text)=>p.getByText(text,{exact:true});
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const chooser=p=>p.getByRole('dialog',{name:'選擇商品分類',exact:true});
const search=p=>p.getByRole('textbox',{name:'搜尋分類',exact:true});
const h=(p,n)=>p.getByRole('heading',{name:n,exact:true});
const feeds=p=>p.getByRole('navigation',{name:'探索動態',exact:true});
const card=(p,k)=>p.getByTestId('discovery-products').locator('[data-product-key="'+k+'"]');
qa('signed-personalized-feed-displays-distinct-match-reasons',390,async({page,snap,record})=>{
 await page.goto(origin+routePath);
 await shown(h(page,'為你挑選'));
 const first=card(page,matched.key), second=card(page,matchedBudget.key);
 await shown(exact(first,'符合你的願望'));
 assert.equal(await exact(first,'符合你的願望與預算').count(),0);
 await shown(exact(second,'符合你的願望與預算'));
 assert.equal(await btn(feeds(page),'你會想要').getAttribute('aria-current'),'page');
 assert.equal(await page.getByRole('combobox',{name:'排序',exact:true}).inputValue(),'recommended');
 const only=record.requests.filter(r=>r.path==='/api/discovery/for-you');
 assert.equal(only.length,1);assert.equal(only[0].credentialed,true);
 assert.equal(record.requests.filter(r=>r.path==='/api/discovery').length,0);
 await snap('matched-reasons');
});
qa('empty-personalized-feed-can-browse-a-category',390,async({page,snap,record})=>{
 await page.goto(origin+routePath);
 await shown(h(page,'還沒遇到符合願望的商品'));
 await shown(exact(page,'先選上方感興趣的分類逛逛；加入商品與預算後，個人推薦會依真實願望更新。'));
 const edit=page.getByRole('link',{name:'編輯我的願望',exact:true});
 await shown(edit);assert.equal(await edit.getAttribute('href'),'/wishes');
 await snap('confirmed-empty');
 await btn(page,'所有分類').click();const d=chooser(page);await shown(d);
 await search(d).fill('電腦螢幕');await d.getByRole('button',{name:/3C數位 › 電腦螢幕/}).click();
 await page.waitForURL(url=>url.searchParams.get('main')==='electronics'&&url.searchParams.get('sub')==='monitors');
 await shown(btn(page,title));
 assert.equal(await btn(feeds(page),'最新上架').getAttribute('aria-current'),'page');
 assert.equal(await page.getByRole('combobox',{name:'排序',exact:true}).inputValue(),'newest');
 assert.deepEqual(record.requests.filter(r=>['/api/discovery','/api/discovery/for-you'].includes(r.path)).map(r=>r.path),['/api/discovery/for-you','/api/discovery']);
 await snap('category-switch');
},{empty:true});

let release,settle;
const gate=new Promise(resolve=>{release=resolve;});
const finished=new Promise(resolve=>{settle=resolve;});
qa('late-personalized-answer-does-not-replace-latest',980,async({page,snap,record})=>{
 await page.goto(origin+'/explore');await shown(btn(page,title));
 try{
   await btn(feeds(page),'你會想要').click();
   await shown(h(page,'為你挑選'));
   assert.equal(await btn(page,title).count(),0);
   await page.waitForFunction(()=>!!document.querySelector('.discovery-grid[aria-busy=true]'));
   assert.equal(record.requests.filter(r=>r.path==='/api/discovery/for-you').length,1);
   await btn(feeds(page),'最新上架').click();
   await shown(btn(page,title));
 }finally{release();}
 await finished;
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await shown(btn(page,title));
 assert.equal(await btn(page,matched.title).count(),0);
 assert.equal(await btn(feeds(page),'最新上架').getAttribute('aria-current'),'page');
 await snap('latest-kept');
},{gate,finished:settle});
