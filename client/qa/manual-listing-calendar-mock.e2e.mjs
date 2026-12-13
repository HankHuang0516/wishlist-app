import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4201);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'manual-listing-calendar');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell/manual';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-media/unused';
const empty={status:200,body:{items:[],nextCursor:null}};
const good={account:[empty]};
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
async function setupCase(name,width,responses=good,signedIn=true) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      // Keep the real form and MapLibre, but give the map an entirely local, empty style.
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && u.search==='?purpose=MANUAL_PHOTO') && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const headerFixture=headers=>headers.authorization==='Bearer '+fixtureAuth;
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.filter(x=>x.path===accountPath).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'先存草稿，準備好再刊登'));await button(page,'下一步：交易與地點').click();await shown(dateField(page));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const label='失效日期（選填，台灣時間）';
const dateField=p=>p.getByLabel(label,{exact:true});
const opener=p=>button(p,'開啟「'+label+'」日曆');
const calendar=p=>p.getByRole('dialog',{name:/2028 年 \d+ 月/});
const day=(d,iso)=>button(d,'選擇 '+iso);
const focused=l=>l.evaluate(el=>document.activeElement===el);
const draft=async p=>{
  await p.clock.setFixedTime(new Date('2028-02-28T16:05:00Z'));
  await p.goto(origin+path);
  await shown(heading(p,'先存草稿，準備好再刊登'));
  await button(p,'下一步：交易與地點').click();
  await shown(dateField(p));
};
const open=async p=>{await opener(p).click();const d=calendar(p);await shown(d);return d;};
qa('taiwan-day-and-leap-month-boundary',390,good,async({page,snap})=>{
 await draft(page);
 assert.equal(await dateField(page).inputValue(),'');
 const d=await open(page);
 await shown(heading(d,'2028 年 2 月'));
 const leap=day(d,'2028-02-29');
 await page.waitForFunction(()=>document.activeElement?.dataset.calendarDate==='2028-02-29');
 assert.equal(await leap.getAttribute('aria-pressed'),'false');
 assert.equal(await d.locator('[data-calendar-date]').count(),29);
 await snap('taiwan-leap-day');
 await page.keyboard.press('ArrowRight');
 await page.waitForFunction(()=>document.activeElement?.dataset.calendarDate==='2028-03-01');
 await shown(heading(d,'2028 年 3 月'));
 assert.equal(await dateField(page).inputValue(),'');
 await page.keyboard.press('Enter');await d.waitFor({state:'hidden'});
 assert.equal(await dateField(page).inputValue(),'2028-03-01');
 assert(await focused(opener(page)));
 await open(page);assert.equal(await day(d,'2028-03-01').getAttribute('aria-pressed'),'true');
});
qa('tab-loop-and-backdrop-preserve-unsubmitted-date',980,good,async({page,snap,record})=>{
 await draft(page);
 const d=await open(page);
 const prev=button(d,'上一個月'),close=button(d,'關閉日曆');
 await prev.focus();await page.keyboard.press('Shift+Tab');assert(await focused(close));
 await page.keyboard.press('Tab');assert(await focused(prev));
 await snap('tab-loop');
 await page.mouse.click(6,410);
 await d.waitFor({state:'hidden'});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 record.backdropFocus=await opener(page).evaluate(el=>({returnedToOpener:document.activeElement===el,
   activeTag:document.activeElement?.tagName??null,
   activeLabel:document.activeElement?.getAttribute('aria-label')??null}));
 // Focus after pointer dismissal is recorded independently and is not a PASS matrix criterion.
 await snap('after-backdrop-focus-observation');
 assert.equal(await dateField(page).inputValue(),'');
 assert.equal(await opener(page).getAttribute('aria-expanded'),'false');
});
qa('typed-date-stays-through-month-browse-and-can-clear',390,good,async({page,snap})=>{
 await draft(page);
 const input=dateField(page);
 await input.fill('2028-02-20');assert.equal(await input.inputValue(),'2028-02-20');
 const d=await open(page);
 await shown(heading(d,'2028 年 2 月'));
 assert.equal(await day(d,'2028-02-20').getAttribute('aria-pressed'),'true');
 await button(d,'上一個月').click();await shown(heading(d,'2028 年 1 月'));
 assert.equal(await input.inputValue(),'2028-02-20');
 await button(d,'下一個月').click();await shown(heading(d,'2028 年 2 月'));
 await snap('typed-date-selected');
 await button(d,'清除日期').click();await d.waitFor({state:'hidden'});
 assert.equal(await input.inputValue(),'');assert(await focused(opener(page)));
 await open(page);assert.equal(await day(d,'2028-02-29').getAttribute('aria-pressed'),'false');
 await button(d,'關閉日曆').click();await d.waitFor({state:'hidden'});
});
