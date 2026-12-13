import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4566);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'purchase-history-pointer-and-pending');
const ts = '2026-12-12T00:00:00.000Z';
const path='/purchase-history';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:'synthetic@example.invalid',
isAvatarVisible:false,isRealNameVisible:false,isBirthdayVisible:false,isAddressVisible:false,isPhoneVisible:false,isEmailVisible:false,marketingEmailsEnabled:false};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/users/me/transaction-history', claimPath='/api/users/me/purchases';
const tx={id:11,type:'PREMIUM',amount:12.5,currency:'USD',status:'REFUNDED',createdAt:ts};
const claim={id:21,updatedAt:ts,unavailable:false,name:'合成送禮認領',price:null,currency:null,link:null,imageUrl:null,wishlist:{title:'合成願望清單',user:{id:72,name:'合成願望擁有者',nicknames:null,avatarUrl:null}}};
const hidden={id:22,updatedAt:ts,unavailable:true};
const good={account:[{status:200,body:[tx]}],claims:[{status:200,body:[claim,hidden]}]};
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
    const context=await browser.newContext({viewport:{width,height:420},locale:'en-US'});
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
    const pending={account:[...responses.account],claims:[...responses.claims]};
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if(path==='/uploads/private-claim-should-not-load.svg'){record.unexpected.push('Unexpected private image read');return route.abort();}
      if(path==='/uploads/dispatch18-claim.svg') return route.fulfill({
        contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#96a9b5"/></svg>'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (!u.search && (path===accountPath||path===claimPath) && headerFixture(headers)) {
        const reply=pending[path===accountPath?'account':'claims'].shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:profile});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      const settingsReads = {
        '/api/feedback/test':{userId:71,canSend:false},
        '/api/users/me/ai-usage':{used:0,limit:10,isUnlimited:false},
        '/api/marketing/availability':{freeMonthlyLimit:3,freeUsedThisMonth:0,permanentCreditsRemaining:0,paidPurchasesAvailable:false},
        '/api/payment/benefits':{inquiry:{premium:false,freeWeeklyLimit:3,freeUsedThisWeek:0,freeRemaining:3,resetsAt:'2030-01-01T00:00:00.000Z',timeZone:'Asia/Taipei'},availability:{apple:false,google:false,web:false}},
      };
      if (!u.search && headerFixture(headers) && Object.hasOwn(settingsReads,path)) {
        entry.status=200;return route.fulfill({json:settingsReads[path]});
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
    (x.status===401||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'交易與送禮紀錄'));await shown(page.getByText('USD 12.5',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(x=>x.path===claimPath).map(x=>x.status),responses.claims.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const panel=(p,n)=>p.getByRole('region',{name:n,exact:true});
const txt=(p,n)=>p.getByText(n,{exact:true});
const main=p=>p.getByRole('main');
const link=(p,n)=>main(p).getByRole('link',{name:n,exact:true});
const title='交易與送禮紀錄';
const pendingText='正在讀取紀錄…';
const fail='無法讀取紀錄；不代表沒有紀錄。';
const historyIndex=p=>p.evaluate(()=>history.state.idx);
const accounts=p=>panel(p,'帳號交易紀錄');
const claims=p=>panel(p,'送禮認領紀錄');
const claimReads=r=>r.requests.filter(v=>v.path===claimPath).length;
const reply=(status,body,wait)=>({status,body,wait});
function gate(){
 let release;
 const wait=new Promise(r=>{release=r;});
 return {release,wait};
}
async function reach(el){
 await shown(el);
 const pos=await el.evaluate(e=>{
   const from=scrollY;
   e.scrollIntoView({block:'center',behavior:'instant'});
   const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   return {x,y,from,to:scrollY,hit:e.contains(document.elementFromPoint(x,y))};
 });
 assert(pos.hit,'the control is the pointer hit target');
 return pos;
}
async function heldClick(page,el,check){
 const pos=await reach(el);
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();
 try{await new Promise(r=>setTimeout(r,550));await check();}
 finally{await page.mouse.up();}
 return pos;
}
const g=gate();
qa('claims-retry-after-scrolling-and-no-duplicate-while-pending',390,{
 account:[reply(200,[tx])],claims:[reply(503,{}),reply(503,{},g.wait),reply(200,[claim])],
},async({page,snap,record})=>{
 const target=origin+path;
 try{
   await page.goto(target);
   const c=claims(page),a=accounts(page),retry=button(c,'重試讀取送禮認領');
   await shown(txt(c.getByRole('alert'),fail));await shown(txt(a,'USD 12.5').filter({visible:true}));
   await page.evaluate(()=>window.scrollTo(0,0));
   const p=await reach(retry);assert(p.to>p.from);
   const point=await heldClick(page,retry,async()=>{
     assert.equal(claimReads(record),1);assert.equal(page.url(),target);
   });
   await shown(txt(c.getByRole('status'),pendingText));
   if(claimReads(record)===1)await page.waitForRequest(origin+claimPath);
   assert.equal(await retry.count(),0);
   // The old button position no longer invokes a read while the current request is pending.
   await page.mouse.click(point.x,point.y);
   assert.equal(claimReads(record),2);
   await shown(txt(c.getByRole('status'),pendingText));
   await shown(txt(a,'USD 12.5').filter({visible:true}));
   await snap('claim-retry-pending');
   g.release();
   await shown(txt(c.getByRole('alert'),fail));await retry.click();
   await shown(heading(c,claim.name));await shown(txt(a,'USD 12.5').filter({visible:true}));
   assert.equal(statuses(record).length,1);
 }finally{g.release();}
});
const wait=gate();
qa('settings-history-switch-and-back-while-account-loads',980,{
 account:[reply(200,[{...tx,amount:99}],wait.wait),reply(200,[tx])],
 claims:[reply(200,[]),reply(200,[claim])],
},async({page,snap,record})=>{
 const services=origin+'/settings?section=services&qa=press';
 try{
   await page.goto(services);await shown(heading(page,'權益與進階功能'));
   const entry=link(page,'查看贊助與購買紀錄');
   const open=async()=>{
     const details=main(page).locator('details.settings-advanced');
     if(!(await details.evaluate(e=>e.open)))await details.locator('summary').click();
     await shown(entry);
   };
   await open();assert.equal(await entry.getAttribute('href'),path);
   await heldClick(page,entry,async()=>{
     assert.equal(page.url(),services);assert.equal(statuses(record).length,0);
   });
   await page.waitForURL(origin+path);await shown(heading(page,title));
   await shown(txt(accounts(page).getByRole('status'),pendingText));
   if(statuses(record).length===0)await page.waitForRequest(origin+accountPath);
   await shown(txt(claims(page),'目前沒有送禮認領'));
   const back=button(main(page),'返回設定');
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   const pos=await reach(back);assert(pos.from>0&&pos.to<pos.from);
   await snap('back-control-during-held-read');
   const index=await historyIndex(page);
   await heldClick(page,back,async()=>{
     assert.equal(page.url(),origin+path);assert.equal(await historyIndex(page),index);
     await shown(txt(accounts(page).getByRole('status'),pendingText));
   });
   await page.waitForURL(services);await shown(heading(page,'權益與進階功能'));
   wait.release();
   await open();await entry.click();await page.waitForURL(origin+path);
   await shown(txt(accounts(page),'USD 12.5').filter({visible:true}));
   await shown(heading(claims(page),claim.name));
   assert.equal(await txt(main(page),'USD 99').count(),0);
   await shown(back);await back.click();await page.waitForURL(services);
   await shown(heading(page,'權益與進階功能'));
   assert.equal(await historyIndex(page),index-1);
 }finally{wait.release();}
});
qa('guest-history-login-on-release-keeps-return-destination',390,{account:[],claims:[]},async({page,snap,record})=>{
 const start=origin+path+'?qa=guest',login=origin+'/login?next=%2Fpurchase-history';
 await page.goto(start);await shown(heading(page,title));
 const entry=link(page,'登入後查看紀錄');
 assert.equal(await accounts(page).count(),0);assert.equal(await claims(page).count(),0);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const pos=await reach(entry);assert(pos.from>0&&pos.to<pos.from);
 await snap('guest-scrolled-to-login');
 await heldClick(page,entry,async()=>assert.equal(page.url(),start));
 await page.waitForURL(login);
 const password=main(page).locator('input[type=password]').first();
 await shown(password);assert.equal(await password.inputValue(),'');
 assert.equal(new URL(page.url()).searchParams.get('next'),path);
 await page.goBack();await page.waitForURL(start);await shown(entry);
 await entry.click();await page.waitForURL(login);await shown(password);
 assert.equal(await password.inputValue(),'');
 assert.deepEqual(record.requests,[]);
},false);
