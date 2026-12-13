import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4553);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-directory-roundtrip');
const path='/settings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:null,realName:'合成姓名',birthday:'1999-08-14',address:'合成寄送地址',
isAvatarVisible:false,isRealNameVisible:false,isBirthdayVisible:false,isAddressVisible:true,isPhoneVisible:false,isEmailVisible:false,marketingEmailsEnabled:false};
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
    const context=await browser.newContext({viewport:{width,height:540},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.evaluate(async()=>{
      for(const node of document.querySelectorAll('a[href^="mailto:" i]')) {
        node.textContent='Email redacted';for(const attr of ['href','title','aria-label'])node.removeAttribute(attr);
      }
      for(const node of document.querySelectorAll('input[type=email],#profile-email')) {node.value='';node.removeAttribute('placeholder');}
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
      if (headerFixture(headers)) {
        const extra = {
          '/api/feedback/test':{userId:71,canSend:false},
          '/api/notifications/preferences':{chat:true,meetup:false,sourceReply:true,preview:false,version:0},
          '/api/notifications/gift-watch?v=2':{types:[],email:false,emailAvailable:false,pushDevices:0,updatedAt:null,autoAsk:false},
          '/api/users/me/transaction-history':[],
          '/api/users/me/purchases':[],
        };
        const k=path+u.search;
        if(Object.hasOwn(extra,k)){
          entry.status=200;return route.fulfill({json:extra[k]});
        }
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
 const extras={
  'settings-notifications-link-preserves-directory-history':['/api/notifications/preferences','/api/notifications/gift-watch'],
  'settings-services-history-link-returns-to-services-query':['/api/feedback/test','/api/users/me/transaction-history','/api/users/me/purchases'],
 };
 expected.push(...(extras[record.name]||[]));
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
async function scrollAndHit(entry){
 await shown(entry);
 const pos=await entry.evaluate(el=>{
   const from=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
   return {from,to:scrollY,hit:hit!==null&&el.contains(hit)};
 });
 assert(pos.hit);
 return pos;
}
qa('settings-profile-and-security-respect-directory-query-on-back',390,async({page,snap,record})=>{
 await page.goto(start);await shown(heading(page,'我的設定'));
 record.returned=[];
 for(const [label,target] of [['個人資料','/settings?section=profile'],['帳號安全','/settings?section=security']]){
   const entry=link(nav(page),label);
   assert.equal(await entry.getAttribute('href'),target);
   await scrollAndHit(entry);
   await entry.click();await page.waitForURL(origin+target);
   await shown(heading(page,label));
   assert.equal(await nav(page).isVisible(),false);
   await page.goBack();await page.waitForURL(start);
   await shown(heading(page,'我的設定'));await shown(nav(page));
   record.returned.push({label,url:page.url()});
 }
 await snap('directory-restored');
});
qa('settings-notifications-link-preserves-directory-history',390,async({page,snap,record})=>{
 await page.goto(start);await shown(heading(page,'我的設定'));
 await page.evaluate(()=>window.scrollTo(0,0));
 const entry=nav(page).locator('a[href="/settings/notifications"]');
 const pos=await scrollAndHit(entry);assert(pos.to>pos.from);
 await snap('notifications-shortcut');
 await entry.click();await page.waitForURL(origin+'/settings/notifications');
 await shown(heading(page,'通知設定'));
 const chat=page.getByRole('checkbox',{name:'新的商品聊天訊息',exact:true});
 await shown(chat);assert.equal(await chat.isChecked(),true);
 await shown(heading(page,'贈物通知'));
 await page.goBack();await page.waitForURL(start);await shown(nav(page));
 assert.deepEqual(record.requests.filter(r=>r.path==='/api/notifications/gift-watch').map(r=>r.query),[{v:'2'}]);
});
qa('settings-services-history-link-returns-to-services-query',980,async({page,snap,record})=>{
 const services=origin+path+'?section=services&qa-return=history';
 await page.goto(services);await shown(heading(page,'權益與進階功能'));
 const details=page.locator('details.settings-advanced'), summary=details.locator('summary');
 await scrollAndHit(summary);
 await summary.click();
 await page.waitForFunction(()=>document.querySelector('details.settings-advanced')?.open===true);
 await page.evaluate(()=>window.scrollTo(0,0));
 const entry=link(details,'查看贊助與購買紀錄');
 const pos=await scrollAndHit(entry);assert(pos.to>pos.from);
 assert.equal(await entry.getAttribute('href'),'/purchase-history');
 await entry.click();await page.waitForURL(origin+'/purchase-history');
 await shown(heading(page,'交易與送禮紀錄'));
 await shown(plain(page,'沒有帳號交易紀錄'));await shown(plain(page,'目前沒有送禮認領'));
 await snap('verified-empty-transaction-and-claims');
 await backFromHistory(page).click();await page.waitForURL(services);
 await shown(heading(page,'權益與進階功能'));
 assert.equal(record.requests.filter(r=>r.path==='/api/users/me/transaction-history').length,1);
});
const backFromHistory=page=>button(page,'返回設定');
