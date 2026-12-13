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
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-language-local');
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
        sessionStorage.setItem('qa-document-count',String(Number(sessionStorage.getItem('qa-document-count')||0)+1));
        if(localStorage.getItem('user-locale')===null)localStorage.setItem('user-locale','zh-TW');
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
const langPath=origin+path+'?section=language';
const desc=(p,t)=>p.getByText(t,{exact:true}).filter({visible:true});
const pref=p=>p.evaluate(()=>localStorage.getItem('user-locale'));
const docCount=p=>p.evaluate(()=>Number(sessionStorage.getItem('qa-document-count')));
const waitForReload=p=>p.waitForFunction(()=>Number(sessionStorage.getItem('qa-document-count'))===2&&performance.getEntriesByType('navigation')[0]?.type==='reload');
qa('english-double-click-only-reloads-once-and-keeps-section',390,async({page,snap,record})=>{
  await page.goto(langPath);
  await shown(heading(page,'語言與顯示'));
  await shown(heading(page,'語言'));
  const next=button(page,'English');
  await shown(next);
  const box=await next.boundingBox();
  assert(box);
  await page.mouse.dblclick(box.x+box.width/2,box.y+box.height/2,{delay:40});
  await waitForReload(page);
  await shown(heading(page,'Language & display'));
  await shown(heading(page,'Language'));

  assert.equal(await pref(page),'en-US');
  assert.equal(page.url(),langPath);
  assert.equal(await docCount(page),2);
  record.languageDocumentReads=2;
  await snap('english-after-one-reload');
});
qa('switch-back-to-chinese-and-check-directory-value',980,async({page,snap})=>{
  await page.addInitScript(()=>{
    if(window===window.top && !sessionStorage.getItem('qa-initial-language-seeded')){
      localStorage.setItem('user-locale','en-US');sessionStorage.setItem('qa-initial-language-seeded','yes');
    }
  });
  await page.goto(langPath);
  await shown(heading(page,'Language & display'));
  assert.equal(await pref(page),'en-US');
  const box=await button(page,'繁體中文').boundingBox();
  assert(box);
  await page.mouse.dblclick(box.x+box.width/2,box.y+box.height/2,{delay:40});
  await shown(heading(page,'語言與顯示'));
  assert.equal(await pref(page),'zh-TW');
  await waitForReload(page);
  assert.equal(await docCount(page),2);
  await button(page,'返回我的設定').click();
  await page.waitForURL(origin+path);
  await shown(heading(page,'我的設定'));
  const row=page.getByRole('link',{name:'語言與顯示',exact:true});
  await shown(desc(row,'繁體中文'));
  await snap('traditional-chinese-directory');
});
qa('unavailable-local-storage-keeps-original-language',390,async({page,snap})=>{
  await page.goto(langPath);
  await shown(heading(page,'語言與顯示'));
  await page.clock.install();
  await page.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(this===localStorage&&k==='user-locale')throw new DOMException('Synthetic unavailable storage','QuotaExceededError');
      return set.call(this,k,v);
    };
  });
  await button(page,'English').click();
  await shown(page.getByRole('alert').filter({hasText:'語言偏好未能保存；目前語言保留，請稍後重試。'}));
  await page.clock.fastForward(650);
  assert.equal(await pref(page),'zh-TW');
  assert.equal(await docCount(page),1);
  await shown(heading(page,'語言與顯示'));
  assert.equal(await button(page,'English').isEnabled(),true);
  await snap('storage-failure-preserves-language');
});
