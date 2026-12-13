import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4297);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-install-fallback');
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
async function setupCase(name,width,signedIn=true) {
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
      if (path==='/api/feedback/test'&&!u.search&&headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{canSend:false,userId:user.id}});
      }
      if (!u.search && headerFixture(headers) && Object.hasOwn(reads,path)) {
        entry.status=200;return route.fulfill({json:reads[path]});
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
 const expected=signedIn?Object.keys(reads):[];
 if(record.name!=='warmup'&&signedIn)expected.push('/api/feedback/test');
 assert.deepEqual(names,expected.sort());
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
function qa(name,width,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,signedIn);
    try {
      await run({page,snap,record});
      assertReads(record,signedIn);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,n)=>p.getByRole('link',{name:n,exact:true});
const nav=p=>p.getByRole('navigation',{name:'設定目錄'});
const back=p=>button(p,'返回我的設定');
const start=origin+path+'?qa-return=directory';
const service=origin+path+'?section=services';
const installButton=p=>button(p,'立即安裝');
const ready=async p=>{
 await p.goto(service);await shown(heading(p,'權益與進階功能'));
 const advancedRead=p.waitForResponse(r=>r.url()===origin+'/api/feedback/test'&&r.status()===200);
 await p.locator('details.settings-advanced > summary').click();await advancedRead;
};
const desktop='請檢查網址列右側的安裝圖示，或瀏覽器選單中的安裝選項。沒有安裝選項時仍可直接使用網站。';
const installed='瀏覽器回報網頁 App 已安裝。請從裝置的 App 入口開啟。';
const simulate=(page,rejected=false)=>page.evaluate(rejected=>{
 let resolve;
 const userChoice=new Promise(r=>{resolve=r;});
 window.qaInstallPromptCalls=0;
 window.qaResolveInstall=outcome=>resolve({outcome});
 const event=new Event('beforeinstallprompt',{cancelable:true});
 Object.defineProperties(event,{
   userChoice:{value:userChoice},
   prompt:{value:async()=>{window.qaInstallPromptCalls++;if(rejected)throw new Error('QA synthetic prompt rejection');}},
 });
 window.dispatchEvent(event);
 return event.defaultPrevented;
},rejected);
const outcome=(page,result)=>page.evaluate(outcome=>window.qaResolveInstall(outcome),result);
const calls=p=>p.evaluate(()=>window.qaInstallPromptCalls);
qa('expired-install-ignores-late-acceptance-and-does-not-retry',980,async({page,snap})=>{
 await page.clock.install();
 await ready(page);await shown(plain(page,desktop));
 assert(await simulate(page));
 const install=installButton(page);await shown(install);assert(await install.isEnabled());
 await install.click();await shown(button(page,'等待安裝結果…'));
 await page.clock.fastForward(31000);
 const timeout='尚未確認安裝結果。請檢查裝置的 App 入口，或繼續使用網站；不會自動重試。';
 await shown(plain(page,timeout));await shown(heading(page,'如何安裝？'));await shown(plain(page,desktop));
 await outcome(page,'accepted');
 await page.clock.runFor(250);
 await shown(plain(page,timeout));
 assert.equal(await plain(page,installed).count(),0);
 assert.equal(await page.getByText(/瀏覽器已接受安裝/).count(),0);
 assert.equal(await install.count(),0);assert.equal(await calls(page),1);
 await snap('timeout-still-unconfirmed');
});
qa('rejected-android-prompt-leaves-usable-manual-steps',390,async({page,snap})=>{
 await page.addInitScript(()=>{
   Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/121.0.0.0 Mobile Safari/537.36'});
 });
 await ready(page);
 await shown(heading(page,'安裝網頁 App (Android)'));
 assert(await simulate(page,true));
 await installButton(page).click();
 await shown(page.getByRole('alert').filter({hasText:'無法開啟或確認安裝。請使用下方手動步驟，或繼續使用網站。'}));
 await shown(heading(page,'沒有看到安裝按鈕？'));
 for(const label of [
  '瀏覽器提供安裝選項時，可依以下步驟操作：','點選瀏覽器選單（三個點）',
  '選擇「安裝應用程式」或「加入主畫面」','點選「安裝」',
  '若瀏覽器未提供安裝選項，請換用支援的瀏覽器，或繼續使用網站。',
 ])await shown(plain(page,label));
 assert.equal(await calls(page),1);assert.equal(await installButton(page).count(),0);
 assert.equal(await plain(page,installed).count(),0);
 await snap('android-manual-fallback');
});
qa('already-standalone-never-asks-to-install-again',390,async({page,snap})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
 await ready(page);
 const status=plain(page,'目前已在獨立網頁 App 中使用。');await shown(status);
 assert.equal(await simulate(page),false);
 assert.equal(await installButton(page).count(),0);
 assert.equal(await plain(page,desktop).count(),0);
 assert.equal(await plain(page,installed).count(),0);
 assert.equal(await calls(page),0);
 await snap('already-standalone');
});
