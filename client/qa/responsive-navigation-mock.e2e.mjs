import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4219);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'responsive-navigation');
const path='/settings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:'settings@example.invalid',
isAvatarVisible:false,isRealNameVisible:false,isBirthdayVisible:false,isAddressVisible:false,isPhoneVisible:false,isEmailVisible:false,marketingEmailsEnabled:false};
const reads={
 '/api/users/me':profile,
 '/api/users/me/ai-usage':{used:2,limit:10,isUnlimited:false},
 '/api/chat/unread':{unreadCount:0},
 '/api/marketing/availability':{freeMonthlyLimit:3,freeUsedThisMonth:1,permanentCreditsRemaining:8,paidPurchasesAvailable:false},
 '/api/payment/benefits':{inquiry:{premium:false,freeWeeklyLimit:3,freeUsedThisWeek:1,freeRemaining:2,resetsAt:'2030-01-01T00:00:00.000Z',timeZone:'Asia/Taipei'},accountToken:'00000000-0000-4000-8000-000000000071',obfuscatedAccountId:'0'.repeat(64),environment:'Sandbox',availability:{apple:false,google:false,web:false}},
};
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
async function setupCase(name,width,locale="zh-TW",unread=[0]) {
    const signedIn=true, queue=[...unread];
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
        localStorage.setItem('user-locale',locale);
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user,locale});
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
      if (!u.search && headerFixture(headers) && Object.hasOwn(reads,path)) {
        entry.status=200;
        const value=path==='/api/chat/unread'?{unreadCount:queue.length>1?queue.shift():queue[0]}:reads[path];
        if(path==='/api/chat/unread')entry.count=value.unreadCount;
        return route.fulfill({json:value});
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
function assertReads(record,signedIn) {
 const names=[...new Set(record.requests.map(r=>r.path))].sort();
 assert(names.includes('/api/chat/unread'));
 assert(names.every(n=>Object.hasOwn(reads,n)));
}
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的設定'));await shown(page.getByRole('navigation',{name:'設定目錄'}));clean(record);assertReads(record,true);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale,unread) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale,unread);
    try {
      await run({page,snap,record});
      assertReads(record,true);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const nav=(p,n='主要功能')=>p.getByRole('navigation',{name:n,exact:true});
const compact=['願望','探索','聊天','我的'];
const desktop=['首頁','我的願望與照片辨識','探索商品地圖','聊天與面交','朋友','設定'];
const hrefs=['/','/wishes','/explore','/chat','/social','/settings'];
const anchor=(p,name)=>p.getByRole('link',{name,exact:true});
async function expected(p,names,targets,label) {
  const n=nav(p,label);
  await shown(n);
  assert.equal(await n.count(),1);
  assert.equal(await n.getByRole('link').count(),names.length);
  for(const [i,name] of names.entries()){
    const a=anchor(n,name);await shown(a);assert.equal(await a.getAttribute('href'),targets[i]);
  }
  return n;
}
qa('desktop-navigation-keyboard-entry-and-back',980,async({page,snap})=>{
  await page.goto(origin+'/terms');
  const n=await expected(page,desktop,hrefs);
  assert.equal(await n.locator('[aria-current=page]').count(),0);
  const friends=anchor(n,'朋友'),settings=anchor(n,'設定');
  await friends.focus();await page.keyboard.press('Tab');
  assert(await settings.evaluate(el=>document.activeElement===el));
  await page.keyboard.press('Enter');
  await page.waitForURL(origin+'/settings');
  await shown(heading(page,'我的設定'));
  assert.equal(await settings.getAttribute('aria-current'),'page');
  assert.equal(await n.locator('[aria-current=page]').count(),1);
  await snap('desktop-active');
  await page.goBack();
  await page.waitForURL(origin+'/terms');
  await shown(n);
  assert.equal(await n.locator('[aria-current=page]').count(),0);
});
qa('mobile-and-desktop-shell-switch-at-640',390,async({page,snap})=>{
  await page.goto(origin+'/terms');
  const small=await expected(page,compact,['/wishes','/explore','/chat','/settings']);
  const my=anchor(small,'我的');
  await my.click();await page.waitForURL(origin+'/settings');
  await shown(heading(page,'我的設定'));
  assert.equal(await my.getAttribute('aria-current'),'page');
  await snap('bottom-active');
  await page.setViewportSize({width:639,height:820});
  await expected(page,compact,['/wishes','/explore','/chat','/settings']);
  await page.setViewportSize({width:640,height:820});
  const wide=await expected(page,desktop,hrefs);
  assert.equal(await anchor(wide,'設定').getAttribute('aria-current'),'page');
  await snap('breakpoint-desktop');
  await page.goBack();await page.waitForURL(origin+'/terms');
  await page.setViewportSize({width:390,height:820});
  await shown(nav(page));
  assert.equal(await nav(page).locator('[aria-current=page]').count(),0);
});
qa('english-unread-badge-shows-exact-count-accessibly',390,async({page,snap,record})=>{
  await page.goto(origin+'/terms');
  const n=nav(page,'Main navigation');await shown(n);
  const badge=n.locator('[aria-label="Unread messages 105"]');
  await shown(badge);assert.equal(await badge.textContent(),'99+');
  const chat=n.locator('a[href="/chat"]');assert.equal(await chat.count(),1);
  assert((await chat.innerText()).includes('Chat'));
  await snap('english-capped-unread');
  await page.evaluate(()=>window.dispatchEvent(new Event('wishlist:chat-read')));
  await badge.waitFor({state:'hidden'});
  assert.equal(await chat.innerText(),'Chat');
  assert.deepEqual(record.requests.filter(x=>x.path==='/api/chat/unread').map(x=>x.count),[105,0]);
},'en-US',[105,0]);
