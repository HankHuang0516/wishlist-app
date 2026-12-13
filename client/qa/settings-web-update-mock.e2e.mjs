import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4298);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-web-update');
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
async function setupCase(name,width,signedIn=true,probes=[]) {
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
    const updates=[...probes];let shell=null;
    record.probes=[];record.navigations=0;
    page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())record.navigations++;});
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/web-version.json'||path==='/index.html'&&req.resourceType()==='fetch') {
        if(u.search||headers.authorization||headers.cookie){record.unexpected.push('update query or credentials');return route.abort();}
        if(path==='/web-version.json'){
          const probe=updates.shift();
          if(!probe||shell){record.unexpected.push('unexpected update metadata read');return route.abort();}
          record.probes.push({path,status:probe.status});
          if(probe.wait)await probe.wait;
          if(probe.status!==200)return route.fulfill({status:probe.status,json:{}});
          shell=probe.shell;return route.fulfill({json:{version:probe.target}});
        }
        if(shell===null){record.unexpected.push('unexpected update shell read');return route.abort();}
        record.probes.push({path,status:200});
        const body='<!doctype html><meta name="wishlist-web-version" content="'+shell+'">';
        shell=null;return route.fulfill({contentType:'text/html',body});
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
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>![...record.requests,...record.probes].some(x=>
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
function qa(name,width,probes,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,signedIn,probes);
    try {
      await run({page,snap,record});
      assertReads(record,signedIn);
      assert.deepEqual(record.probes,probes.flatMap(p=>[{path:'/web-version.json',status:p.status},...(p.status===200?[{path:'/index.html',status:200}]:[])]));
      assert.equal(record.navigations,1);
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
const version=require('../package.json').version;
const newer=version.replace(/\d+$/,x=>String(Number(x)+1));
const probe=(target=version,shell=target)=>({status:200,target,shell});
const region=p=>p.locator('details.settings-advanced').getByRole('region',{name:'網站更新',exact:true});
const pageNotice=p=>p.getByRole('region',{name:'網站更新',exact:true}).filter({has:button(p,'更新網站')});
const check=p=>button(p,'檢查網站更新');
const dialog=p=>p.getByRole('dialog',{name:'更新網站',exact:true});
const waitForReady=async p=>{
 await p.goto(service);await shown(heading(p,'權益與進階功能'));
 const advancedRead=p.waitForResponse(r=>r.url()===origin+'/api/feedback/test'&&r.status()===200);
 await p.locator('details.settings-advanced > summary').click();await advancedRead;
};
let release;
const waiting=new Promise(r=>{release=r;});
qa('manual-check-shows-checking-before-confirming-current-version',390,[{...probe(),wait:waiting}],async({page,snap})=>{
 await waitForReady(page);
 const settings=region(page);
 await shown(heading(settings,'網站更新'));
 await shown(plain(settings,'目前網站版本：v'+version));
 await check(settings).click();
 try {
   await shown(plain(settings,'正在檢查網站更新…'));
   assert(await check(settings).isDisabled());await snap('checking');
 } finally { release(); }
 await shown(plain(settings,'目前已是可用版本。'));
 assert(await check(settings).isEnabled());
 assert.equal(await pageNotice(page).count(),0);await snap('current');
});
qa('mismatched-shell-prepares-then-ready-dialog-can-be-dismissed',980,[probe(newer,version),probe(newer)],async({page,snap})=>{
 await waitForReady(page);const settings=region(page);
 await check(settings).click();
 await shown(plain(settings,'更新正在準備中，請稍後再檢查。'));
 assert.equal(await pageNotice(page).count(),0);await snap('preparing');
 await check(settings).click();
 const banner=pageNotice(page);await shown(plain(banner,'網站更新已就緒。'));
 await shown(plain(banner,'目前網站版本：v'+version+' → v'+newer));
 await button(banner,'更新網站').click();
 const d=dialog(page);await shown(d);
 await shown(plain(d,'更新會重新載入目前頁面。請先保存手上的輸入，並在原功能查核待確認操作；尚未保存的內容可能失去。'));
 await shown(button(d,'我已保存，重新載入'));
 await snap('confirm-or-continue');
 await button(d,'先繼續目前操作').click();
 await d.waitFor({state:'hidden'});assert.equal(page.url(),service);
});
qa('confirmation-rechecks-and-does-not-reload-if-metadata-is-unavailable',390,[probe(newer),{status:503}],async({page,snap})=>{
 await waitForReady(page);
 await check(region(page)).click();
 const update=button(pageNotice(page),'更新網站');
 await shown(update);await update.click();
 const d=dialog(page);await shown(d);
 await button(d,'我已保存，重新載入').click();
 await shown(plain(d,'暫時無法核對更新，請確認網路後重試。'));
 assert(await button(d,'我已保存，重新載入').isDisabled());
 assert.equal(page.url(),service);await snap('recheck-unavailable');
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
 assert.equal(await pageNotice(page).count(),0);
});
