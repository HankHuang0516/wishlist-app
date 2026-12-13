import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4560);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'help-press-and-release');
const path='/support';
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
async function setupCase(name,width,locale="en-US") {
    const context=await browser.newContext({viewport:{width,height:490},locale});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'Wishlist.ai support and contact'));await shown(heading(page,'Quick links'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:85000},async()=>{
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
const main=p=>p.getByRole('main');
const link=(p,t)=>p.getByRole('link',{name:t,exact:true});
const supportTitle='Wishlist.ai support and contact';
const history=(page)=>page.evaluate(()=>window.history.state.idx);
async function target(entry){
 await shown(entry);
 const pos=await entry.evaluate(el=>{
   const before=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   // Inline links can wrap; the center of their union can be outside the actual text.
   const points=[...el.getClientRects()].filter(b=>b.width>0&&b.height>0).map(b=>({x:b.x+b.width/2,y:b.y+b.height/2}));
   const point=points.find(({x,y})=>el.contains(document.elementFromPoint(x,y)));
   return {before,after:scrollY,...point,hit:Boolean(point)};
 });
 assert(pos.hit,'pressed control is the hit target');
 return pos;
}
async function hold(page,entry,check){
 const pos=await target(entry);
 const start=page.url(),index=await history(page);
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();
 try {
   await new Promise(r=>setTimeout(r,550));
   assert.equal(page.url(),start,'holding is not activation');
   assert.equal(await history(page),index);
   await check?.();
 } finally { await page.mouse.up(); }
 return pos;
}
async function roundTrip(page,entry,start,dest,expected){
 const base=await history(page);
 const pos=await hold(page,entry);
 await page.waitForURL(dest);await shown(expected);
 assert.equal(await history(page),base+1);
 await page.goBack();await page.waitForURL(start);
 await target(entry);await entry.click();
 await page.waitForURL(dest);await shown(expected);
 assert.equal(await history(page),base+1);
 await page.goBack();await page.waitForURL(start);
 return pos;
}
qa('support-links-and-contact-activate-on-release',390,async({page,snap,record})=>{
 const start=origin+'/support?qa-press=support';
 await page.goto(start);await shown(heading(main(page),supportTitle));
 const routes=[
   ['Partnership inquiries (dedicated form)','/partners/inquiry',/partnership/i],
   ['Reset password','/forgot-password',/reset.*password|forgot.*password/i],
   ['Delete account and data','/account-deletion',/Delete your Weesh/i],
   ['Privacy policy','/privacy',/^Privacy Policy$/i],
 ];
 record.pressTargets=[];
 for(const [label,path,title] of routes){
   const point=await roundTrip(page,link(main(page),label),start,origin+path,main(page).getByRole('heading',{level:1,name:title}));
   record.pressTargets.push({label,path,point});
 }
 const opener=button(main(page),'Contact support');
 const dialog=page.getByRole('dialog',{name:'Feedback',exact:true});
 const index=await history(page);
 await hold(page,opener,async()=>assert.equal(await dialog.count(),0));
 await shown(dialog);assert.equal(await dialog.count(),1);
 assert(await button(dialog,'Submit Feedback').isDisabled());
 await snap('feedback-after-release');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
 await opener.click();await shown(dialog);
 assert(await button(dialog,'Submit Feedback').isDisabled());
 assert.equal(await history(page),index);
 assert.equal(page.url(),start);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
});
qa('privacy-support-and-deletion-activate-on-release',980,async({page,snap,record})=>{
 const start=origin+'/privacy?qa-press=privacy';
 await page.goto(start);await shown(heading(main(page),'Privacy Policy'));
 const help=link(main(page),'support page');
 const deletion=link(main(page),'Request deletion of your account and related data on the web');
 record.pressTargets=[];
 for(const [entry,path,title] of [
   [help,'/support',/Wishlist.ai support and contact/],
   [deletion,'/account-deletion',/Delete your Weesh/i],
 ]){
   await target(entry);await snap(path.slice(1)+'-entry');
   record.pressTargets.push(await roundTrip(page,entry,start,origin+path,main(page).getByRole('heading',{level:1,name:title})));
 }
 await help.click();await page.waitForURL(origin+'/support');
 const policy=link(main(page),'Privacy policy');
 const back=button(main(page),'Go back');
 const open=async()=>{await policy.click();await page.waitForURL(origin+'/privacy');await shown(heading(main(page),'Privacy Policy'));};
 await open();await hold(page,back);await page.waitForURL(origin+'/support');await shown(heading(main(page),supportTitle));
 await open();await back.click();await page.waitForURL(origin+'/support');await shown(heading(main(page),supportTitle));
 assert.equal(await history(page),1);
});
qa('terms-sticky-back-from-scrolled-and-fresh-visit',980,async({page,snap,record})=>{
 const start=origin+'/support?qa-press=terms';
 const dest=origin+'/terms';
 await page.goto(start);await shown(heading(main(page),supportTitle));
 const entry=page.getByRole('contentinfo').locator('a[href="/terms"]'),back=button(main(page),'Go back');
 const open=async()=>{await entry.click();await page.waitForURL(dest);await shown(heading(main(page),'Terms of Use'));};
 await open();
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight/2));
 const sticky=await back.evaluate(el=>{
   const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   const hit=document.elementFromPoint(x,y);
   return {scrollY,x,y,pressable:el.contains(hit),hit:hit?.tagName||null,
     siteHeaderIntercepts:Boolean(hit?.closest('header'))};
 });
 assert(sticky.scrollY>0);
 record.stickyObservation=sticky;
 await snap(sticky.pressable?'sticky-back-reachable':'finding-sticky-back-after-scroll');
 // Verify the activation contract separately: don't count the scrolled hit point as PASS.
 await page.evaluate(()=>window.scrollTo(0,0));
 const point=await hold(page,back);await page.waitForURL(start);await shown(heading(main(page),supportTitle));
 // On a fresh visit, use a normal click without scrolling the page first.
 await open();await back.click();await page.waitForURL(start);await shown(heading(main(page),supportTitle));
 assert.equal(await history(page),0,'both returns go to the original entry');
 record.stickyPoint=point;
});

qa('zh-privacy-deletion-entry-opens-explanation-only',390,async({page,snap})=>{
 const start=origin+'/privacy?qa-press=zh-deletion';
 await page.goto(start);await shown(heading(main(page),'隱私權政策'));
 const entry=link(main(page),'在網頁提出刪除帳號與相關資料的要求');
 await target(entry);
 assert.equal(await entry.getAttribute('href'),'/account-deletion');
 await entry.click();await page.waitForURL(origin+'/account-deletion');
 await shown(main(page).getByRole('heading',{level:1}));
 assert.equal(await page.getByRole('dialog').count(),0);
 await snap('deletion-explanation');
 await page.goBack();await page.waitForURL(start);
 await shown(entry);
},'zh-TW');
