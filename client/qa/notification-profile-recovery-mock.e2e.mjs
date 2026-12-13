import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4431);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'notification-profile-recovery');
const ts = '2026-12-12T00:00:00.000Z';
const path='/settings/notifications';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/notifications/preferences';
const profile={...user,profileVersion:0,isPremium:false,nicknames:'',isAvatarVisible:false,isPhoneVisible:false,isRealNameVisible:false,isAddressVisible:false,isEmailVisible:false,isBirthdayVisible:false,marketingEmailsEnabled:false};
const activeProfile={...profile,marketingEmailsEnabled:true};
const seedPath='/__qa-profile-receipt';
const id='ab100000-0000-4000-8000-000000000071';
const operationPath='/api/users/me/profile-operations/'+id;
const updates={marketingEmailsEnabled:false};
const requestHash=createHash('sha256').update(JSON.stringify({expectedVersion:0,updates})).digest('hex');
const conflict={profile:{...activeProfile,profileVersion:1},receipt:{clientActionId:id,requestHash,state:'CONFLICT',appliedVersion:null,createdAt:ts}};
const prefs={chat:true,meetup:false,sourceReply:true,preview:false,version:0};
const good={account:[{status:200,body:prefs}]};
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
    const pending=[...responses.account],reads=[...(responses.operations||[])];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (path===seedPath && responses.operations) return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><body><script type="module">
        import {pendingRequestKey,privatePendingStore} from '/src/lib/webPendingStore.ts';
        import {profileJournal} from '/src/lib/profileWeb.ts';
        import {API_URL} from '/src/config.ts';
        const key=await pendingRequestKey(API_URL,71,'profile');
        await privatePendingStore.save(key,await profileJournal(${JSON.stringify(updates)},0,${JSON.stringify(id)}));
        document.body.textContent='QA synthetic profile journal ready';
        </script></body>`});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && !u.search) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected notification read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        if(responses.waitProfile)await responses.waitProfile;
        entry.status=200;return route.fulfill({json:responses.profile||profile});
      }
      if (!u.search && path===operationPath && headerFixture(headers)) {
        const reply=reads.shift();
        if(!reply) {record.unexpected.push('unexpected profile receipt read');return route.abort();}
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.body || {}});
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


const plain=(page,text)=>page.getByText(text,{exact:true});
const checkbox=(p,name)=>p.getByRole('checkbox',{name,exact:true});
const marketing=p=>checkbox(p,'接收行銷與更新資訊');
const current=(p,accept)=>plain(p,'後台確認的偏好： '+(accept?'接收':'不接收'));
const pendingText='有一筆帳號設定操作待確認。變更暫停，避免覆蓋原操作；重新開啟只會查核，不會自動重送。';
const unknown='原儲存結果尚未確認；重開只查核，不會自動重送。';
const notice='資料已被其他操作更新；本次未套用。畫面顯示後台目前偏好，請核對後再操作。';
const receipt=p=>button(p,'查核原儲存結果');
async function openPending(page){
 await page.goto(origin+seedPath);await shown(plain(page,'QA synthetic profile journal ready'));
 await page.goto(origin+path);await shown(plain(page,pendingText));await shown(plain(page,unknown));
}
let releaseProfile;
const hold=new Promise(resolve=>{releaseProfile=resolve;});
qa('marketing-waits-for-profile-before-displaying-a-confirmed-value',390,{
 ...good,profile:activeProfile,waitProfile:hold,
},async({page,snap})=>{
 try{
   await page.goto(origin+path);
   const loading=page.getByRole('status').filter({hasText:'正在讀取已保存的通知偏好…'});
   await shown(loading);
   assert.equal(await marketing(page).count(),0);
   assert.equal(await current(page,false).count(),0);
   assert.equal(await current(page,true).count(),0);
   const chat=checkbox(page,'新的商品聊天訊息');await shown(chat);assert.equal(await chat.isChecked(),true);
   await loading.scrollIntoViewIfNeeded();await snap('marketing-loading-not-off');
 }finally{releaseProfile();}
 await shown(current(page,true));
 assert.equal(await marketing(page).isChecked(),true);
 assert.equal(await marketing(page).isEnabled(),true);
 assert.equal(await current(page,false).count(),0);
 await current(page,true).scrollIntoViewIfNeeded();await snap('confirmed-marketing-on');
});
qa('receipt-conflict-displays-current-marketing-preference-without-resubmitting',980,{
 ...good,profile:activeProfile,operations:[{status:503},{status:200,body:conflict}],
},async({page,snap})=>{
 await openPending(page);
 await shown(current(page,true));
 assert.equal(await marketing(page).isDisabled(),true);
 await shown(receipt(page));
 const settings=page.getByRole('link',{name:'查看完整帳號設定',exact:true});
 await shown(settings);assert.equal(await settings.getAttribute('href'),'/settings');
 await receipt(page).click();await shown(plain(page,notice));
 await shown(marketing(page).and(page.locator(':enabled')));
 assert.equal(await marketing(page).isChecked(),true);
 assert.equal(await plain(page,pendingText).count(),0);
 await plain(page,notice).scrollIntoViewIfNeeded();await snap('conflict-shows-server-value');
});
qa('keep-original-operation-and-reload-only-reads-existing-receipt',390,{
 account:[...good.account,...good.account],profile:activeProfile,operations:[{status:503},{status:503}],
},async({page,snap,record})=>{
 await openPending(page);
 await shown(button(page,'重試同一儲存操作'));
 await button(page,'安全取消原操作').click();
 const warning=plain(page,'尚未套用的原操作將永久停止；已保存的資料不會撤回。是否繼續？');
 await shown(warning);await shown(button(page,'確認停止原操作'));
 assert.equal(await marketing(page).isDisabled(),true);
 await warning.scrollIntoViewIfNeeded();await snap('stop-explains-existing-preference');
 const previous=record.requests.length;
 await button(page,'保留原操作').click();
 assert.equal(await warning.count(),0);
 assert.equal(await button(page,'確認停止原操作').count(),0);
 assert.equal(record.requests.length,previous);
 await shown(plain(page,pendingText));
 await page.reload();await shown(plain(page,pendingText));await shown(plain(page,unknown));
 assert.equal(await marketing(page).isDisabled(),true);
 assert.equal(await marketing(page).isChecked(),true);
 assert.equal(await warning.count(),0);
 assert.equal(record.requests.filter(r=>r.path===operationPath).length,2);
 await receipt(page).scrollIntoViewIfNeeded();await snap('reopened-without-resend');
});
