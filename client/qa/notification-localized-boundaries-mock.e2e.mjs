import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4475);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'notification-localized-boundaries');
const ts = '2026-12-12T00:00:00.000Z';
const path='/settings/notifications';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/notifications/preferences';
const profile={...user,profileVersion:0,isPremium:false,nicknames:'',isAvatarVisible:false,isPhoneVisible:false,isRealNameVisible:false,isAddressVisible:false,isEmailVisible:false,isBirthdayVisible:false,marketingEmailsEnabled:false};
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
async function setupCase(name,width,responses=good,signedIn=true,locale='zh-TW') {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user,locale})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        window.qaPermissionRequests=0;
        if (window.Notification) Object.defineProperty(window.Notification,'requestPermission',{value:()=>{window.qaPermissionRequests++;return Promise.resolve('denied');}});
        localStorage.setItem('user-locale',locale);
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user,locale}));
      }
    },{signedIn,origin,fixtureAuth,user,locale});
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
      if ((path===accountPath && !u.search) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected notification read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:responses.marketing?{...profile,marketingEmailsEnabled:true}:profile});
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
function qa(name,width,responses,run,signedIn=true,locale='zh-TW') {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn,locale);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      assert.equal(await page.evaluate(()=>window.qaPermissionRequests),0);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}


const plain=(page,text)=>page.getByText(text,{exact:true});
const checkbox=(p,name)=>p.getByRole('checkbox',{name,exact:true});
const privacy='預設不顯示聊天內容；開啟預覽後，訊息可能出現在鎖定畫面及推播服務中。商品照片只會顯示收到照片的提示。';
const warning='Email verification and password resets you request are independent of marketing preferences. This does not subscribe you to automatic notifications for all security events.';
const browserHelp='Not available. This page does not request push permission or claim it is enabled. View chat and meetup updates in the website chat.';
const marketingHelp='Choose whether to receive news about features and events. This is off by default. Only your preference is saved; marketing email delivery is not available.';
const settingsOff='Server-confirmed preference: Do not receive';
const settingsOn='Server-confirmed preference: Receive';
const market=p=>checkbox(p,'Receive Marketing & Updates');
const marketingLabel=p=>p.getByText(/^Server-confirmed preference:/);
const appChecks=[['New product chat messages',false],['Meetup invitations and changes',true],['Seller replies to AI inquiries',false],['Allow message previews in notifications',true]];
const app={status:200,body:{chat:false,meetup:true,sourceReply:false,preview:true,version:6}};
const openPage=async p=>{await p.goto(origin+path);await shown(heading(p,'Notifications'));};
qa('english-guest-is-not-shown-saved-notification-options',390,{account:[]},async({page:p,snap,record})=>{
  await openPage(p);
  await shown(plain(p,'Sign in to read or change notification preferences.'));
  const signIn=p.getByRole('link',{name:'Sign in and return to notification settings',exact:true});
  await shown(signIn);
  assert.equal(await signIn.getAttribute('href'),'/login?next=%2Fsettings%2Fnotifications');
  assert.equal(await p.getByRole('checkbox').count(),0);
  assert.equal(await heading(p,'Giveaway notices').count(),0);
  assert.deepEqual(record.requests,[]);
  await snap('english-guest-settings-gate');
},false,'en-US');

qa('english-marketing-on-does-not-enable-delivery-or-browser-push',980,{account:[app],marketing:true},async({page:p,snap})=>{
  await openPage(p);
  await shown(heading(p,'Email Notifications'));
  await shown(plain(p,settingsOn));
  assert(await market(p).isChecked());
  assert.equal(await market(p).getAttribute('aria-describedby'),'marketing-help');
  await shown(plain(p,marketingHelp));
  await shown(heading(p,'Requested account emails'));
  await shown(plain(p,warning));
  await shown(heading(p,'Browser push notifications'));
  await shown(plain(p,browserHelp));
  const chat=p.getByRole('link',{name:'View chat and meetups',exact:true});
  assert.equal(await chat.getAttribute('href'),'/chat');
  await shown(heading(p,'Giveaway notices'));
  for(const [label,checked] of appChecks){await shown(checkbox(p,label));assert.equal(await checkbox(p,label).isChecked(),checked);}
  await shown(plain(p,'These categories control transaction push notifications in the app for this account. Device permission is also required. Marketing email is configured separately.'));
  await shown(plain(p,'Message content is hidden by default. Enabling previews can expose text on the lock screen and to the push service. Photos only show a new-photo notice.'));
  await chat.scrollIntoViewIfNeeded();await snap('email-marketing-vs-required-and-browser');
},true,'en-US');

let resolveRead;
const late=new Promise(r=>{resolveRead=r;});
qa('english-unknown-app-preferences-do-not-change-confirmed-email',390,{account:[{...app,wait:late}]},async({page:p,snap})=>{
  await openPage(p);
  try {
    await shown(plain(p,settingsOff));
    assert.equal(await market(p).isChecked(),false);
    await shown(plain(p,'Notification preferences have not been read from the server'));
    for(const [label] of appChecks)assert.equal(await checkbox(p,label).count(),0);
    await shown(heading(p,'Giveaway notices'));
    await snap('app-prefs-unknown-during-read');
  } finally {resolveRead();}
  for(const [label,checked] of appChecks){await shown(checkbox(p,label));assert.equal(await checkbox(p,label).isChecked(),checked);}
  assert.equal(await marketingLabel(p).innerText(),settingsOff);
  await heading(p,'App transaction notification preferences').scrollIntoViewIfNeeded();
  await snap('confirmed-app-prefs-keep-email-off');
},true,'en-US');
