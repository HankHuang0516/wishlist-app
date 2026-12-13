import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4459);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'offline-shell-navigation');
const path='/privacy';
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
async function setupCase(name,width,locale="zh-TW") {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({locale,name})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
        let online=name!=='offline-at-start-persists-through-in-app-back';
        Object.defineProperty(navigator,'onLine',{get:()=>online});
        window.__qaConnection=next=>{
          online=next;window.dispatchEvent(new Event(next?'online':'offline'));
        };
      }
    },{locale,name});
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'隱私權政策'));await shown(heading(page,'1. 適用範圍'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),[]);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const banner=p=>plain(p,'No Internet Connection');
const footer=(p,href)=>p.locator('footer a[href="'+href+'"]');
const absent=l=>l.waitFor({state:'hidden'});
const terms=p=>heading(p,'使用者條款 (Terms of Use)');
const policy=p=>heading(p,'隱私權政策');
const support=p=>heading(p,'Wishlist.ai 支援與聯絡');
const changelog=p=>heading(p,'更新日誌');
const connection=(p,online)=>p.evaluate(online=>window.__qaConnection(online),online);
const navs=p=>{const a=[];p.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===p.mainFrame())a.push(r.url());});return a;};
qa('offline-at-start-persists-through-in-app-back',980,async({page,snap})=>{
 const originPage=origin+'/terms?qa=original';
 await page.goto(originPage);await shown(terms(page));await shown(banner(page));
 const docs=navs(page);
 const privacy=footer(page,'/privacy');await shown(privacy);
 assert.equal((await privacy.innerText()).trim(),'隱私權政策');
 await privacy.click();await shown(policy(page));await shown(banner(page));
 await snap('initial-offline-privacy');
 await button(page,'返回').click();await shown(terms(page));
 assert.equal(page.url(),originPage);
 await shown(banner(page));assert.deepEqual(docs,[]);
 await connection(page,true);await absent(banner(page));assert.deepEqual(docs,[]);
});
qa('mobile-offline-banner-does-not-cover-main-content',390,async({page,snap,record})=>{
 await page.goto(origin+'/support');await shown(support(page));await absent(banner(page));
 const docs=navs(page);
 await connection(page,false);await shown(banner(page));await shown(support(page));
 const bottom=page.locator('nav').filter({has:page.locator('a[href="/chat"]')}).filter({visible:true});
 await shown(bottom);
 const chat=bottom.locator('a[href="/chat"]');
 const geometry=await chat.evaluate(el=>{
   const r=el.getBoundingClientRect(),x=r.left+r.width/2;
   const samples=[r.top+4,r.top+r.height/2,r.bottom-4].map(y=>{
     const elAt=document.elementFromPoint(x,y);
     return {y,hitsLink:el.contains(elAt),hitsOffline:elAt?.closest('div.fixed')?.innerText?.includes('No Internet Connection')??false};
   });
   return {top:r.top,bottom:r.bottom,samples};
 });
 record.bottomNavObservation={...geometry,result:geometry.samples.some(x=>x.hitsOffline&&!x.hitsLink)?'FINDING':'OBSERVED_CLEAR'};
 await snap('offline-mobile');
 await connection(page,true);await absent(banner(page));await shown(support(page));
 assert.equal(page.url(),origin+'/support');assert.deepEqual(docs,[]);
 await snap('online-mobile');
});
qa('offline-events-are-idempotent-and-do-not-reset-current-route',980,async({page,snap})=>{
 await page.goto(origin+'/terms?qa=retained');await shown(terms(page));
 const docs=navs(page);await absent(banner(page));
 await connection(page,false);await connection(page,false);await shown(banner(page));
 assert.equal(await banner(page).count(),1);
 const help=footer(page,'/support');
 assert.equal((await help.innerText()).trim(),'支援與聯絡');
 await help.click();await shown(support(page));await shown(banner(page));
 assert.equal(page.url(),origin+'/support');
 await connection(page,true);await connection(page,true);await absent(banner(page));
 await page.goBack();await shown(terms(page));await absent(banner(page));
 assert.equal(page.url(),origin+'/terms?qa=retained');assert.deepEqual(docs,[]);
 await snap('online-original-route');
});
