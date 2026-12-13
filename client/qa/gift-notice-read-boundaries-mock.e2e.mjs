import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4529);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'gift-notice-read-boundaries');
const path='/settings/notifications';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/notifications/preferences';
const profile={...user,profileVersion:0,isPremium:false,nicknames:'',isAvatarVisible:false,isPhoneVisible:false,isRealNameVisible:false,isAddressVisible:false,isEmailVisible:false,isBirthdayVisible:false,marketingEmailsEnabled:false};
const prefs={chat:true,meetup:false,sourceReply:true,preview:false,version:0};
const giftPath='/api/notifications/gift-watch';
const fixture=(types=[], extra={})=>({status:200,body:{types,email:false,emailAvailable:false,pushDevices:0,updatedAt:null,autoAsk:false,...extra}});
const good={account:[{status:200,body:prefs}],gifts:[fixture()]};
const responses=(...gifts)=>({...good,gifts});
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
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account],giftReads=[...responses.gifts];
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
        entry.status=200;return route.fulfill({json:profile});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (path===giftPath && u.search==='?v=2' && headerFixture(headers)) {
        const reply=giftReads.shift();
        if(!reply) { record.unexpected.push('unexpected gift settings read');return route.abort(); }
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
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
      assert.deepEqual(record.requests.filter(x=>x.path===giftPath).map(x=>x.status),responses.gifts.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}


const plain=(page,text)=>page.getByText(text,{exact:true});
const panel=p=>p.getByRole('dialog',{name:'贈物通知',exact:true});
const open=p=>button(p,'變更贈物通知 ›');
const flag=(p,name)=>p.getByRole('switch',{name,exact:true});
const email='也寄 Email', auto='新贈物自動代問';
const expired='登入已過期，請重新登入。';
const again='正在重新讀取…';
const save='儲存贈物通知';
const count=record=>record.requests.filter(r=>r.path===giftPath).length;
const twoKinds=fixture(['home','electronics','home'],{emailAvailable:true,pushDevices:0,autoAsk:true});
const oneKind=fixture(['pets'],{emailAvailable:true,pushDevices:0,autoAsk:false});
const fail=status=>({status,body:{error:'合成讀取失敗'}});
const unknown=fixture(['qa-unknown-kind']);
const snapshotAt=async(locator,snap,tag)=>{
 await locator.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await snap(tag);
};

qa('expired-gift-settings-stop-automatic-reads-without-showing-empty-preferences',390,
 responses(fail(401),fail(401)),async({page,snap,record})=>{
 await page.clock.install();await page.goto(origin+path);
 await shown(plain(page,expired));
 await page.clock.fastForward(32_000);assert.equal(count(record),1);
 await open(page).click();
 const d=panel(page);await shown(d.getByRole('alert').filter({hasText:expired}));
 assert.equal(await button(d,save).count(),0);
 assert.equal(await flag(d,auto).count(),0);
 await page.clock.fastForward(32_000);assert.equal(count(record),2);
 await snap('expired-read-terminal');
});

qa('malformed-settings-retry-with-backoff-then-normalize-saved-kinds',980,
 responses(unknown,fail(503),twoKinds,twoKinds),async({page,snap,record})=>{
 await page.clock.install();await page.goto(origin+path);
 await shown(plain(page,again));assert.equal(count(record),1);
 const second=page.waitForResponse(r=>new URL(r.url()).pathname===giftPath&&r.status()===503);
 await page.clock.runFor(2_001);await second;
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.equal(count(record),2);
 await page.clock.runFor(3_000);assert.equal(count(record),2);
 await page.clock.runFor(2_001);
 await shown(plain(page,'3C數位、家具家居'));
 assert.equal(count(record),3);
 await open(page).click();
 const d=panel(page);
 await shown(plain(d,'已關注 2 類'));
 assert.equal(await button(d,'3C數位').getAttribute('aria-pressed'),'true');
 assert.equal(await button(d,'家具家居').getAttribute('aria-pressed'),'true');
 assert.equal(await button(d,save).isDisabled(),true);
 await snapshotAt(button(d,save),snap,'deduplicated-kinds');
});

qa('closing-during-a-retry-cancels-dialog-timer-and-reloads-summary-once',390,
 responses(oneKind,fail(503),oneKind),async({page,snap,record})=>{
 await page.clock.install();await page.goto(origin+path);
 await shown(plain(page,'寵物生活'));
 await open(page).evaluate(el=>{el.click();el.click();});
 const d=panel(page);
 await shown(plain(d,again));
 assert.equal(await d.count(),1);assert.equal(count(record),2);
 await snap('retry-waiting');
 await button(d,'關閉').click();
 await d.waitFor({state:'hidden'});
 await shown(plain(page,'寵物生活'));
 await page.clock.runFor(32_000);
 assert.equal(count(record),3);
});

qa('local-double-toggles-restore-saved-state-without-a-write',980,
 responses(oneKind,oneKind),async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(plain(page,'寵物生活'));
 await open(page).click();
 const d=panel(page),pet=button(d,'寵物生活'),autoAsk=flag(d,auto);
 await shown(pet);
 assert.equal(await button(d,save).isDisabled(),true);
 await autoAsk.click();assert.equal(await autoAsk.getAttribute('aria-checked'),'true');
 await autoAsk.click();assert.equal(await autoAsk.getAttribute('aria-checked'),'false');
 assert.equal(await button(d,save).isDisabled(),true);
 await pet.click();
 assert.equal(await pet.getAttribute('aria-pressed'),'false');
 assert.equal(await autoAsk.isDisabled(),true);
 assert.equal(await button(d,'停止贈物通知').isEnabled(),true);
 await pet.click();assert.equal(await pet.getAttribute('aria-pressed'),'true');
 assert.equal(await button(d,save).isDisabled(),true);
 assert.equal(count(record),2);
 await snap('local-toggles-restored');
});
