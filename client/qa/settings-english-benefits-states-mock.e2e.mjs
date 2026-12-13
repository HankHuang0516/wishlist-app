import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4486);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-english-benefits-states');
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'en-US'});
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
        localStorage.setItem('user-locale','en-US');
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
      if(path==='/api/feedback/test'&&!u.search&&headerFixture(headers)){entry.status=200;return route.fulfill({json:{canSend:false,userId:user.id}});}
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
 const names=[...new Set(record.requests.filter(r=>r.path!=='/api/feedback/test').map(r=>r.path))].sort();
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'My settings'));await shown(page.getByRole('navigation',{name:'Settings sections'}));clean(record);assertReads(record,true);record.result='PASS';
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
const billing='/api/payment/benefits', marketing='/api/marketing/availability';
const b=(premium=false,used=1)=>({status:200,body:{...reads[billing],inquiry:{...reads[billing].inquiry,premium,freeUsedThisWeek:used,freeRemaining:3-used}}});
const m=(remaining)=>({status:200,body:{...reads[marketing],permanentCreditsRemaining:remaining}});
const service=origin+path+'?section=services';
const region=p=>p.getByRole('region',{name:'Support and upgrade',exact:true});
const failure='Benefits could not be read; old values or zero are not substituted.';
const recheck='Recheck benefits';
qa('english-one-time-support-differs-from-monthly-and-top-up',390,{},async({page,snap})=>{
 await page.goto(service);
 const d=region(page);
 await shown(plain(d,'Permanent credits remaining: 8 uses'));
 await shown(heading(d,'Support Wishlist · NT$90'));
 await shown(plain(d,'One NT$90 support option. A one-time contribution with no Premium benefits or marketing credits.'));
 await shown(heading(d,'Premium subscription · NT$90/month'));
 await shown(plain(d,'Premium inquiry access and 100 marketing uses per month. Renews monthly; cancel through the original billing platform.'));
 await shown(plain(d,'3 free inquiries reset Mondays at 00:00 Taiwan time; unused uses do not carry over.'));
 await shown(heading(d,'Marketing top-up · US$1/10 uses'));
 await shown(plain(d,'Credits do not expire. Not a subscription.'));
 await shown(plain(d,'Web purchases are being prepared. Existing benefits and weekly free inquiries remain available.'));
 assert.deepEqual((await d.getByRole('button').allTextContents()).map(v=>v.trim()),[recheck]);
 await heading(d,'Marketing top-up · US$1/10 uses').scrollIntoViewIfNeeded();
 await snap('different-benefits-and-no-checkout');
});
qa('english-premium-uses-original-platform-links-without-opening-them',980,{
 [billing]:[b(true)], [marketing]:[m(12)]
},async({page,snap,record})=>{
 await page.goto(service);
 const d=region(page);
 await shown(plain(d,'Premium inquiry access is active'));
 await shown(plain(d,'Permanent credits remaining: 12 uses'));
 assert.equal(await plain(d,'2 of 3 free inquiries left this week').count(),0);
 for(const [text,href] of [['Apple subscription management','https://support.apple.com/en-us/118428'],['Google Play subscription management','https://support.google.com/googleplay/answer/7018481?hl=en']]){
  const a=link(d,text);await shown(a);
  assert.equal(await a.getAttribute('href'),href);
  assert.equal(await a.getAttribute('target'),'_blank');
  assert.equal(await a.getAttribute('rel'),'noopener noreferrer');
 }
 const advanced=page.locator('details.settings-advanced');
 assert.equal(await advanced.evaluate(el=>el.open),false);
 await shown(plain(advanced,'More features'));
 await shown(plain(advanced,'AI integration, purchases, install Web app, friends and gifts'));
 assert(!record.requests.some(r=>r.path.includes('apikey')));
 await link(d,'Apple subscription management').scrollIntoViewIfNeeded();await snap('platform-links-only');
 const notice=page.waitForResponse(r=>r.url()===origin+'/api/feedback/test'&&r.status()===200);
 await advanced.locator('summary').press('Enter');await notice;
 assert(await advanced.evaluate(el=>el.open));
 for(const [text,href] of [
  ['Original wishlists · Sharing and gifts','/dashboard'],
  ['Friends and social','/social'],
  ['My listing reports · View status','/reports']
 ]){
  const entry=link(advanced,text);await shown(entry);assert.equal(await entry.getAttribute('href'),href);
 }
 const ai=page.getByRole('region',{name:'AI integration',exact:true});
 await shown(ai);
 await shown(plain(ai,'🤖 Let AI help manage your wishlists'));
 await shown(button(ai,'Copy AI instructions'));
 assert.equal(await link(ai,'View API docs').getAttribute('href'),'/api-showcase');
 assert.equal(await ai.getByRole('textbox').count(),0);
 await ai.scrollIntoViewIfNeeded();await snap('advanced-links-no-key-read');
 assert(!record.requests.some(r=>r.path.includes('apikey')));
});
qa('english-failed-benefit-read-never-counts-as-zero',390,{
 [billing]:[{status:503},b(false,3)],[marketing]:[m(0),m(0)]
},async({page,snap})=>{
 await page.goto(service);
 const d=region(page);
 await shown(d.getByRole('alert').filter({hasText:failure}));
 await shown(plain(d,'Membership and inquiry allowance are unconfirmed'));
 await shown(plain(d,'Permanent credits remaining: Unconfirmed'));
 assert.equal(await plain(d,'0 of 3 free inquiries left this week').count(),0);
 assert.equal(await plain(d,'Permanent credits remaining: 0 uses').count(),0);
 await button(d,recheck).scrollIntoViewIfNeeded();await snap('unknown-not-zero');
 await button(d,recheck).click();
 await shown(plain(d,'0 of 3 free inquiries left this week'));
 await shown(plain(d,'Permanent credits remaining: 0 uses'));
 assert.equal(await d.getByRole('alert').count(),0);
 await snap('confirmed-zero');
});
