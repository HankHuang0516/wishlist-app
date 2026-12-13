import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4202);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'notifications-settings');
const ts = '2026-12-12T00:00:00.000Z';
const path='/settings/notifications';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/notifications/preferences';
const profile={...user,profileVersion:0,isPremium:false,nicknames:'',isAvatarVisible:false,isPhoneVisible:false,isRealNameVisible:false,isAddressVisible:false,isEmailVisible:false,isBirthdayVisible:false,marketingEmailsEnabled:false};
const prefs={chat:true,meetup:false,sourceReply:true,preview:false,version:0};
const good={account:[{status:200,body:prefs}]};
const seedPath='/__qa-notification-receipt';
const action='00000000-0000-4000-8000-000000000098';
const operationPath='/api/notifications/preference-operations/'+action;
const changed={chat:true,meetup:true,sourceReply:true,preview:false};
const payload={expectedVersion:prefs.version,preferences:changed};
const requestHash=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
const raw=JSON.stringify({version:1,clientActionId:action,...payload,requestHash});
const confirmed={receipt:{clientActionId:action,requestHash,state:'APPLIED',appliedVersion:1,createdAt:ts},
    current:{...changed,version:1}};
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
    const pending=[...responses.account],operations=[...(responses.operations||[])];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (path===seedPath && responses.operations) return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><title>QA seed</title><script type="module">
        import {pendingRequestKey,privatePendingStore} from '/src/lib/webPendingStore.ts';
        import {getFullApiUrl} from '/src/config.ts';
        const key=await pendingRequestKey(getFullApiUrl(),71,'notification-preferences');
        await privatePendingStore.save(key,${JSON.stringify(raw)});
        document.body.textContent='QA synthetic journal ready';
        </script><body></body>`});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path===operationPath && !u.search && headerFixture(headers)) {
        const reply=operations.shift();
        if(!reply) { record.unexpected.push('unexpected journal lookup'); return route.abort(); }
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if ((path===accountPath && !u.search) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected notification read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:profile});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (path==='/api/notifications/gift-watch' && u.search==='?v=2' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{types:[],email:false,emailAvailable:false,pushDevices:0,updatedAt:null,autoAsk:false}});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'通知設定'));await shown(page.getByText('後台確認的偏好： 不接收',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(r=>r.path===operationPath).map(r=>r.status),(responses.operations||[]).map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}


const plain=(p,t)=>p.getByText(t,{exact:true});
const checkbox=(p,name)=>p.getByRole('checkbox',{name,exact:true});
qa('stored-notification-operation-is-read-only-until-confirmed',390,{
 account:good.account,operations:[{status:503},{status:200,body:confirmed}]
},async({page,snap,record})=>{
  await page.goto(origin+seedPath);await shown(plain(page,'QA synthetic journal ready'));
  await page.goto(origin+path);
  await shown(plain(page,'有一筆原偏好操作待確認；不會自動重送。'));
  const meetup=checkbox(page,'面交預約與條件變更');
  await shown(meetup);
  assert.equal(await meetup.isDisabled(),true);
  assert.equal(await meetup.isChecked(),false);
  await plain(page,'更多復原選項').click();
  await shown(plain(page,'停止只會阻止尚未完成的原操作，不會撤回已套用的偏好。'));
  await shown(button(page,'明確重試原偏好'));
  await shown(button(page,'停止尚未完成的原操作'));
  await snap('pending-read-only');
  await button(page,'只查核原回執').click();
  await shown(plain(page,'已確認後台目前偏好。'));
  assert.equal(await meetup.isChecked(),true);
  assert.equal(await meetup.isEnabled(),true);
  assert.equal(await plain(page,'有一筆原偏好操作待確認；不會自動重送。').count(),0);
  assert.equal(record.requests.every(r=>r.method==='GET'),true);
  await snap('confirmed-after-read');
});
qa('invalid-preference-200-does-not-show-defaults',980,{
 account:[{status:200,body:{...prefs,meetup:null}},{status:200,body:prefs}]
},async({page,snap})=>{
  await page.goto(origin+path);
  await shown(plain(page,'這些分類控制同帳號在App的交易推播；裝置還需要允許通知。行銷郵件另行設定，不會混用。'));
  await shown(plain(page,'通知偏好結果尚未確認，原操作會保留；請重新讀取或查核。'));
  assert.equal(await checkbox(page,'面交預約與條件變更').count(),0);
  await snap('invalid-preferences');
  await button(page,'重新讀取通知偏好').click();
  await shown(checkbox(page,'面交預約與條件變更'));
  assert.equal(await checkbox(page,'面交預約與條件變更').isChecked(),false);
});
qa('guest-notification-link-returns-with-no-account-read',390,{account:[]},async({page,snap,record})=>{
  await page.goto(origin+path);
  await shown(heading(page,'通知設定'));
  await shown(plain(page,'登入後才能讀取或變更通知偏好。'));
  const link=page.getByRole('link',{name:'登入後返回通知設定',exact:true});
  await shown(link);
  assert.equal(await link.getAttribute('href'),'/login?next=%2Fsettings%2Fnotifications');
  assert.equal(record.requests.length,0);
  await snap('guest-notifications');
},false);
