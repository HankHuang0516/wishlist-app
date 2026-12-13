import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4456);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'lazy-route-recovery');
const path='/privacy';
const modulePath='/src/pages/PrivacyPolicy.tsx';
const gates=new Map();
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
    await context.addInitScript(locale=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
      }
    },locale);
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if(path===modulePath){
        const reads=record.modules??=[];
        reads.push(path);
        if(name==='module-failure-is-local-and-reload-recovers'&&reads.length===1){
          record.injectedFailure={path,status:503};
          return route.fulfill({status:503,body:'Synthetic local module unavailable'});
        }
        const gate=gates.get(name);if(gate&&reads.length===1)await gate.wait;
      }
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
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!(record.injectedFailure&&text.includes('503')&&
    new URL(url).origin===origin&&new URL(url).pathname===record.injectedFailure.path)),[]);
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
const loadText='正在載入頁面…';
const footerLink=(page,href)=>page.locator('footer a[href="'+href+'"]');
const policy=page=>heading(page,'隱私權政策');
const terms=page=>heading(page,'使用者條款 (Terms of Use)');
function delay(name){
 let release;const wait=new Promise(r=>{release=r;});
 gates.set(name,{wait});
 return release;
}
const waiting='held-page-shows-loading-and-cache-without-reload';
const leaving='late-page-load-never-replaces-the-current-route';
qa(waiting,980,async({page,snap,record})=>{
 const release=delay(waiting);
 try{
  await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  await shown(plain(page.getByRole('status'),loadText));
  await shown(footerLink(page,'/terms'));
  assert.equal(await policy(page).count(),0);
  assert.equal(await page.getByRole('alert').count(),0);
  await snap('resource-wait');
 }finally{release();}
 await shown(policy(page));await shown(heading(page,'1. 適用範圍'));
 const documents=[];page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())documents.push(r.url());});
 await footerLink(page,'/terms').click();await shown(terms(page));
 await footerLink(page,'/privacy').click();await shown(policy(page));
 assert.deepEqual(record.modules,[modulePath]);
 assert.deepEqual(documents,[]);
 await snap('cached-policy');
});
qa('module-failure-is-local-and-reload-recovers',390,async({page,snap,record})=>{
 const target=origin+path+'?qa=module';
 await page.goto(target,{waitUntil:'domcontentloaded'});
 const alert=page.getByRole('alert');
 const h=heading(alert,'此頁暫時無法顯示');
 await shown(h);
 await shown(plain(alert,'頁面資源未能載入。請確認網路連線後重試。'));
 await shown(plain(alert,'若重試仍失敗，可重新整理網站取得目前版本。若先前操作結果不明，請先查核結果。'));
 await shown(button(alert,'重試載入頁面'));
 const reload=button(alert,'重新整理網站');await shown(reload);
 const home=alert.getByRole('link',{name:'返回首頁',exact:true});await shown(home);
 assert.equal(await home.getAttribute('href'),'/');
 assert.equal(await h.evaluate(el=>el===document.activeElement),true);
 await snap('recoverable-error');
 await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),reload.click()]);
 assert.equal(page.url(),target);
 await shown(policy(page));
 assert.equal(await alert.count(),0);
 assert.deepEqual(record.modules,[modulePath,modulePath]);
 await snap('after-reload');
});
qa(leaving,980,async({page,snap,record})=>{
 const release=delay(leaving);
 try{
  await page.goto(origin+path,{waitUntil:'domcontentloaded'});
  await shown(plain(page.getByRole('status'),loadText));
  const held=page.waitForResponse(r=>new URL(r.url()).pathname===modulePath);
  await footerLink(page,'/terms').click();
  await shown(terms(page));
  assert.equal(new URL(page.url()).pathname,'/terms');
  release();
  const response=await held;assert.equal(response.status(),200);await response.finished();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await shown(terms(page));assert.equal(await policy(page).count(),0);
  assert.equal(new URL(page.url()).pathname,'/terms');
  await snap('terms-after-late-privacy');
  await footerLink(page,'/privacy').click();await shown(policy(page));
  assert.deepEqual(record.modules,[modulePath]);
 }finally{release();}
});
