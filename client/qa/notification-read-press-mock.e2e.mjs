import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4679);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'notification-read-press');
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
    const context=await browser.newContext({viewport:{width,height:400},locale:'zh-TW'});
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
        entry.status=reply.status;if(reply.wait)await reply.wait;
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
function qa(name,width,responses,run,signedIn=true,{knownIssue=false}={}) {
  test(name,{timeout:45000,todo:knownIssue&&process.env.QA_REPRO_KNOWN_ISSUE!=='1'},async()=>{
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

const guest = page => page.getByRole('link',{name:'登入後返回通知設定',exact:true});
async function atTarget(locator,requireHit=true) {
  await locator.scrollIntoViewIfNeeded();
  const rect=await locator.boundingBox(); assert(rect);
  const p=locator.page(), v=p.viewportSize();
  const x=rect.x+rect.width/2, y=rect.y+rect.height/2;
  assert(x>0 && x<v.width && y>0 && y<v.height,'control reachable after scrolling');
  if(requireHit) assert(await p.evaluate(([x,y])=>!!document.elementFromPoint(x,y)?.closest('a,button'),[x,y]));
  return [x,y];
}
async function startHold(locator) {
  const [x,y]=await atTarget(locator);
  await locator.page().mouse.move(x,y);await locator.page().mouse.down();await locator.page().waitForTimeout(520);
}
const snapshotPending=p=>plain(p,pendingText);
const stop=p=>button(p,'安全取消原操作');
const keep=p=>button(p,'保留原操作');
const confirmation=p=>button(p,'確認停止原操作');
const receiptCalls=r=>r.requests.filter(x=>x.path===operationPath).length;

qa('guest-notification-login-opens-on-release-and-back-restores-notice',390,{account:[]},async({page,snap,record})=>{
  await page.goto(origin+path);await shown(guest(page));
  await startHold(guest(page));
  assert.equal(new URL(page.url()).pathname,path);
  assert.equal(record.requests.length,0);
  await page.mouse.up();
  await page.waitForURL(u=>u.pathname==='/login'&&u.searchParams.get('next')===path);
  assert.equal(await page.locator('input[type=password]').first().inputValue(),'');
  await snap('login-return-destination');
  await page.goBack();
  await shown(guest(page));assert.equal(new URL(page.url()).pathname,path);
  assert.equal(record.requests.length,0);
},false);

qa('guest-double-click-creates-one-login-history-entry',980,{account:[]},async({page,snap,record})=>{
  await page.goto(origin+path);await shown(guest(page));
  const [x,y]=await atTarget(guest(page));
  const length=await page.evaluate(()=>history.length);
  await page.mouse.dblclick(x,y);
  await page.waitForURL(u=>u.pathname==='/login'&&u.searchParams.get('next')===path);
  const afterLength=await page.evaluate(()=>history.length);
  const index=await page.evaluate(()=>history.state.idx);
  await page.goBack();
  await page.waitForFunction(i=>history.state.idx<i,index);
  const afterBack=new URL(page.url()).pathname;
  assert.equal(record.requests.length,0);
  await snap(afterBack===path?'single-navigation':'back-still-on-login');
  assert.deepEqual({addedHistoryEntries:afterLength-length,afterOneBack:afterBack},
    {addedHistoryEntries:1,afterOneBack:path});
},false,{knownIssue:true});

let releaseRead;
const waitRead=new Promise(resolve=>{releaseRead=resolve;});
qa('receipt-read-long-press-and-pending-clicks-are-single-get',390,{
 ...good,profile:activeProfile,operations:[{status:503},{status:200,body:conflict,wait:waitRead}],
},async({page,snap,record})=>{
 try {
  await openPending(page);await shown(current(page,true));
  await page.evaluate(()=>scrollTo(0,0));
  await startHold(receipt(page));
  assert.equal(receiptCalls(record),1,'pointer down must not read');
  const requested=page.waitForRequest(req=>new URL(req.url()).pathname===operationPath);
  await page.mouse.up();await requested;
  const [x,y]=await atTarget(receipt(page),false);
  assert.equal(await receipt(page).isDisabled(),true);
  await page.mouse.dblclick(x,y);
  assert.equal(receiptCalls(record),2,'pending button must not duplicate read');
  assert.equal(await marketing(page).isDisabled(),true);
  await snap('read-pending-controls');
 } finally { releaseRead(); }
 await shown(plain(page,notice));
 assert.equal(await marketing(page).isChecked(),true);
});

qa('confirmation-opens-only-on-release-and-keep-does-not-submit',390,{
 ...good,profile:activeProfile,operations:[{status:503}],
},async({page,snap,record})=>{
 await openPending(page);await shown(current(page,true));await page.evaluate(()=>scrollTo(0,0));
 await startHold(stop(page));assert.equal(await confirmation(page).count(),0);
 const reads=record.requests.length;await page.mouse.up();await shown(confirmation(page));
 assert.equal(await marketing(page).isDisabled(),true);assert.equal(record.requests.length,reads);
 await confirmation(page).scrollIntoViewIfNeeded();await snap('confirmation-open-without-write');
 await startHold(keep(page));await shown(confirmation(page));
 await page.mouse.up();assert.equal(await confirmation(page).count(),0);
 await shown(snapshotPending(page));assert.equal(record.requests.length,reads);
});

qa('double-click-review-and-keep-do-not-repeat-requests',980,{
 ...good,profile:activeProfile,operations:[{status:503}],
},async({page,snap,record})=>{
 await openPending(page);await shown(current(page,true));const reads=record.requests.length;
 let [x,y]=await atTarget(stop(page));await page.mouse.dblclick(x,y);await shown(confirmation(page));assert.equal(await confirmation(page).count(),1);
 [x,y]=await atTarget(keep(page));await page.mouse.dblclick(x,y);
 assert.equal(await confirmation(page).count(),0);
 await shown(snapshotPending(page));assert.equal(record.requests.length,reads);
 assert.equal(await marketing(page).isChecked(),true);
 await snap('kept-original-operation');
});
