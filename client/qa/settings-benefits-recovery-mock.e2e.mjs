import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4295);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-benefits-recovery');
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
async function setupCase(name,width,signedIn=true,responses={}) {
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
    const pending=Object.fromEntries(Object.entries(responses).map(([k,v])=>[k,[...v]]));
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
        const queue=pending[path];
        if(queue){
          const reply=queue.shift();
          if(!reply) {record.unexpected.push('unexpected benefits read '+path);return route.abort();}
          entry.status=reply.status;return route.fulfill({status:reply.status,json:reply.body||{}});
        }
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
 assert.deepEqual(names,signedIn?Object.keys(reads).sort():[]);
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
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,signedIn,responses);
    try {
      await run({page,snap,record});
      for(const [path,list] of Object.entries(responses))assert.deepEqual(record.requests.filter(r=>r.path===path).map(r=>r.status),list.map(r=>r.status));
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
const billing='/api/payment/benefits', marketing='/api/marketing/availability';
const b=(premium=false,used=1)=>({status:200,body:{...reads[billing],inquiry:{...reads[billing].inquiry,premium,freeUsedThisWeek:used,freeRemaining:3-used}}});
const m=(remaining)=>({status:200,body:{...reads[marketing],permanentCreditsRemaining:remaining}});
const service=origin+path+'?section=services';
const region=p=>p.getByRole('region',{name:'贊助與升級',exact:true});
const failure='權益讀取失敗；不會以舊資料或零次代替。';
const verify='重新核對權益';
const unknown='會員與代問額度尚未確認';
const unknownCredits='永久加值剩餘：暫時無法核對';
qa('benefits-explain-support-subscription-and-non-expiring-topup',390,{},async({page,snap})=>{
 await page.goto(service);
 const d=region(page);await shown(plain(d,'永久加值剩餘：8 次'));
 for(const title of ['贊助 Wishlist · NT$90','尊榮版訂閱 · NT$90／月','行銷小助手加值 · US$1／10 次'])await shown(heading(d,title));
 for(const text of [
 '只有 NT$90 一檔，單次支持服務營運；不包含尊榮或行銷額度。',
 '尊榮版代問權益、每月 100 次行銷額度。按月自動續訂，可隨時於原付款平台取消。',
 '免費代問每週一台灣時間 00:00 重新提供 3 次，不累積。',
 '額度不限期，非訂閱。',
 ])await shown(plain(d,text));
 for(const [label,url] of [
 ['Apple 訂閱管理說明','https://support.apple.com/zh-tw/118428'],
 ['Google Play 訂閱管理說明','https://support.google.com/googleplay/answer/7018481?hl=zh-Hant'],
 ]) {
   const a=link(d,label);await shown(a);assert.equal(await a.getAttribute('href'),url);
   assert.equal(await a.getAttribute('rel'),'noopener noreferrer');
 }
 assert.deepEqual(await d.getByRole('button').allTextContents(),[verify]);
 await snap('benefit-explanations');
});
qa('invalid-marketing-read-does-not-claim-premium-until-recheck',980,{
 [billing]:[b(true),b(true)],[marketing]:[m(-1),m(8)],
},async({page,snap})=>{
 await page.goto(service);const d=region(page);
 await shown(plain(d,failure));await shown(plain(d,unknown));await shown(plain(d,unknownCredits));
 assert.equal(await plain(d,'尊榮代問權益已啟用').count(),0);
 await snap('unconfirmed');
 await button(d,verify).click();
 await shown(plain(d,'尊榮代問權益已啟用'));await shown(plain(d,'永久加值剩餘：8 次'));
 assert.equal(await plain(d,failure).count(),0);
 await snap('premium-confirmed');
});
qa('read-failure-clears-old-counts-but-explicit-zero-remains-valid',980,{
 [billing]:[b(),{status:503},b(false,3)],[marketing]:[m(8),m(0),m(0)],
},async({page,snap})=>{
 await page.goto(service);const d=region(page);
 await shown(plain(d,'永久加值剩餘：8 次'));await shown(plain(d,'本週免費代問剩 2／3 次'));
 await button(d,verify).click();await shown(plain(d,failure));
 await shown(plain(d,unknownCredits));
 for(const label of ['永久加值剩餘：8 次','永久加值剩餘：0 次','本週免費代問剩 2／3 次','本週免費代問剩 0／3 次']) assert.equal(await plain(d,label).count(),0);
 await snap('no-stale-or-zero');
 await button(d,verify).click();await shown(plain(d,'永久加值剩餘：0 次'));await shown(plain(d,'本週免費代問剩 0／3 次'));
 assert.equal(await plain(d,unknown).count(),0);assert.equal(await plain(d,failure).count(),0);
 await snap('confirmed-zero');
});
