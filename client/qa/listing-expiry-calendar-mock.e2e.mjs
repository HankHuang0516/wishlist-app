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
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-expiry-calendar');
const ts = '2026-12-12T00:00:00.000Z';
const path='/my-listings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listings/mine';
const id='10000000-0000-4000-8000-000000000001';
const row={id,ownerUserId:71,owner:{id:71},version:1,title:'合成桌燈',description:'合成商品說明',status:'ACTIVE',condition:'USED',category:null,createdAt:ts,publishedAt:ts,expiresAt:'2099-01-01T00:00:00.000Z',currency:'TWD',price:'1250',media:[],location:null};
const sold={...row,id:id.slice(0,-1)+'2',title:'合成收納箱',status:'SOLD'};
const paged={status:200,body:{items:[row],nextCursor:id}};
const done={status:200,body:{items:[sold],nextCursor:null}};
const empty={status:200,body:{items:[],nextCursor:null}};
const good={account:[paged]};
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
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && (u.search==='?limit=50'||u.search==='?limit=50&cursor='+id)) && headerFixture(headers)) {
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
      if (path==='/api/product-interest' && u.searchParams.size===1 && [row,sold].some(item=>u.searchParams.get('keys')==='listing:'+item.id)) {
        entry.status=200;return route.fulfill({json:{items:[]}});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的商品'));await shown(page.getByText('NT$ 1,250',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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

const plain=(page,text)=>page.getByText(text,{exact:true});
const label='新的失效日期（台灣時間）';
const min='2099-01-02';
const dateInput=p=>p.getByLabel(label,{exact:true});
const trigger=p=>button(p,'開啟「'+label+'」日曆');
const chosen=(d,iso)=>button(d,'選擇 '+iso);
async function openDraft(page) {
  await page.goto(origin+path);
  const item=page.getByRole('article',{name:row.title});
  await shown(heading(page,row.title));
  await item.locator('summary[aria-label="更多操作"]').click();
  await button(item,'延長期限').click();
  await item.locator('summary[aria-label="更多操作"]').click();
  await shown(dateInput(page));
  assert.equal(await dateInput(page).getAttribute('min'),min);
  assert.equal(await dateInput(page).inputValue(),min);
}
async function openCalendar(page) {
  await trigger(page).click();
  const dialog=page.getByRole('dialog',{name:/2099 年 \d+ 月/});
  await shown(dialog);
  return dialog;
}
qa('expiry-calendar-minimum-and-month-navigation',390,good,async({page,snap})=>{
  await openDraft(page);
  const dialog=await openCalendar(page);
  await shown(heading(dialog,'2099 年 1 月'));
  await shown(plain(dialog,'台灣日期 · 選擇後才會套用 · 最早 '+min));
  for (const weekday of ['日','一','二','三','四','五','六']) await shown(plain(dialog,weekday));
  assert.equal(await button(dialog,'上一個月').isDisabled(),true);
  assert.equal(await chosen(dialog,'2099-01-01').isDisabled(),true);
  assert.equal(await chosen(dialog,min).getAttribute('aria-pressed'),'true');
  await snap('january-minimum');
  await button(dialog,'下一個月').click();
  await shown(heading(dialog,'2099 年 2 月'));
  assert.equal(await dateInput(page).inputValue(),min);
  await button(dialog,'上一個月').click();
  await shown(heading(dialog,'2099 年 1 月'));
  await button(dialog,'關閉日曆').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await trigger(page).evaluate(e=>e===document.activeElement),true);
});
qa('expiry-calendar-keyboard-and-local-preview',390,good,async({page,snap})=>{
  await openDraft(page);
  const dialog=await openCalendar(page);
  await page.waitForFunction(iso=>document.activeElement?.dataset.calendarDate===iso,min);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await chosen(dialog,min).evaluate(e=>e===document.activeElement),true);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.activeElement?.dataset.calendarDate==='2099-01-03');
  assert.equal(await dateInput(page).inputValue(),min);
  await page.keyboard.press('Enter');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await dateInput(page).inputValue(),'2099-01-03');
  await button(page,'確認延長').click(); // Opens a preview only; never confirm the mutation.
  const preview=page.getByRole('dialog',{name:'確認延長'});
  await shown(plain(preview,'確認延長至 2099-01-03？'));
  await shown(button(preview,'確認這次延長'));
  await snap('preview-not-submitted');
  await button(preview,'取消延長').click();
  await preview.waitFor({state:'hidden'});
  assert.equal(await dateInput(page).inputValue(),'2099-01-03');
  await button(page,'取消延長').click();
  await dateInput(page).waitFor({state:'hidden'});
});
qa('expiry-calendar-clear-and-escape-without-submission',390,good,async({page,snap})=>{
  await openDraft(page);
  const dialog=await openCalendar(page);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await trigger(page).evaluate(e=>e===document.activeElement),true);
  assert.equal(await dateInput(page).inputValue(),min);
  await openCalendar(page);
  await button(dialog,'清除日期').click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await dateInput(page).inputValue(),'');
  await button(page,'確認延長').click();
  await shown(plain(page,'請選擇 '+min+' 或之後的有效日期。'));
  assert.equal(await page.getByRole('dialog').count(),0);
  await snap('required-date');
});
