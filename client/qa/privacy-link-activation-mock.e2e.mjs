import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4547);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'privacy-link-activation');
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
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'隱私權政策'));await shown(heading(page,'1. 適用範圍'));clean(record);assert.deepEqual(statuses(record),[]);record.result=record.historyObservations?'OBSERVATION':'PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),[]);
      clean(record);
      record.result=record.historyObservations?'OBSERVATION':'PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const policyLinks={
 'zh-TW':[
  ['在網頁提出刪除帳號與相關資料的要求','/account-deletion','刪除 Weesh（Wishlist.ai）帳號與相關資料'],
  ['支援頁面','/support','Wishlist.ai 支援與聯絡'],
 ],
 'en-US':[
  ['Request deletion of your account and related data on the web','/account-deletion','Delete your Weesh (Wishlist.ai) account and related data'],
  ['support page','/support','Wishlist.ai support and contact'],
 ],
};
for(const [locale,links] of Object.entries(policyLinks)){
 qa('privacy-links-scroll-and-back-'+locale,locale==='zh-TW'?390:980,async({page,snap,record})=>{
   const main=page.getByRole('main');
   const title=locale==='zh-TW'?'隱私權政策':'Privacy Policy';
   const start=origin+path+'?qa-policy='+locale;
   await page.goto(start);
   await shown(heading(main,title));
   if(locale==='zh-TW'){
     const para=main.getByRole('link',{name:'支援頁面',exact:true}).locator('..');
     assert.match(await para.innerText(),/支援頁面聯絡我們。政策更新會公布於本頁，請定期查看。$/);
   }
   record.navigation=[];
   for(const [name,target,destination] of links){
     const a=main.getByRole('link',{name,exact:true});
     assert.equal(await a.getAttribute('href'),target);
     await page.evaluate(()=>window.scrollTo(0,0));
     const initialY=await page.evaluate(()=>scrollY);
     const startIndex=await page.evaluate(()=>history.state.idx);
     await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
     assert(await page.evaluate(()=>scrollY)>initialY);
     await a.scrollIntoViewIfNeeded();
     const reachable=await a.evaluate(el=>Array.from(el.getClientRects()).some(b=>{
       const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
       return hit!==null&&el.contains(hit);
     }));
     assert(reachable,name+' has a visible hit point after scroll');
     if(target==='/support')await snap('scrolled-support-link');
     await a.click();
     await page.waitForURL(origin+target);
     const afterIndex=await page.evaluate(()=>history.state.idx);
     assert.equal(afterIndex,startIndex+1,'one history entry per activation');
     await page.goBack();
     await page.waitForURL(start);
     await shown(heading(main,title));
     // Confirm the previous destination really mounted, via forward without another click.
     await page.goForward();await page.waitForURL(origin+target);await shown(heading(main,destination));
     await page.goBack();await page.waitForURL(start);await shown(heading(main,title));
     record.navigation.push({target,startIndex,afterIndex,returnedToQuery:new URL(page.url()).search});
   }
 },locale);
}
qa('policy-direct-back-replaces-the-entry',390,async({page,snap,record})=>{
 await page.goto(origin+path+'?qa-direct=1');
 const main=page.getByRole('main');
 const back=button(main,'返回');
 await shown(back);
 const idx=await page.evaluate(()=>history.state.idx);
 const length=await page.evaluate(()=>history.length);
 await back.click();await page.waitForURL(origin+'/');
 assert.equal(await page.evaluate(()=>history.state.idx),idx);
 assert.equal(await page.evaluate(()=>history.length),length);
 record.destination='/';
});

for(const [locale,links] of Object.entries(policyLinks)){
 qa('rapid-click-history-observation-'+locale,390,async({page,snap,record})=>{
   record.historyObservations=[];
   for(const [name,target,destination] of links){
     const start=origin+path+'?qa-rapid='+locale;
     await page.goto(start);
     const main=page.getByRole('main');
     const a=main.getByRole('link',{name,exact:true});
     await a.scrollIntoViewIfNeeded();
     const from=await page.evaluate(()=>history.state.idx);
     await a.dblclick();
     await page.waitForURL(origin+target);await shown(heading(main,destination));
     const to=await page.evaluate(()=>history.state.idx);
     await page.goBack();
     const afterBack=new URL(page.url()).pathname;
     assert([path,target].includes(afterBack),'only policy or the selected destination is possible');
     record.historyObservations.push({target,entriesAdded:to-from,afterOneBack:afterBack});
     if(afterBack===target){
       await shown(heading(main,destination));
       if(target==='/account-deletion')await snap('first-back-still-on-destination');
       await page.goBack();await page.waitForURL(start);
     }else await page.waitForURL(start);
   }
 },locale);
}
