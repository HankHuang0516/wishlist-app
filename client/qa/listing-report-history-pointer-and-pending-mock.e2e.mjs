import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4568);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-report-history-pointer-and-pending');
const ts = '2026-12-12T00:00:00.000Z';
const path='/reports';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-reports/mine';
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const row=(n,status='OPEN',reason='FRAUD',details='合成檢舉證據 '+n)=>({id:uid(n),clientReportId:uid(100+n),listingId:uid(200+n),status,reason,details,version:1,createdAt:ts,updatedAt:ts});
const examples=[row(1),row(2,'DISMISSED','SPAM'),row(3,'REMOVED','PROHIBITED')];
const complete={status:200,body:{items:examples,nextCursor:null}};
const empty={status:200,body:{items:[],nextCursor:null}};
const first={status:200,body:{items:Array.from({length:25},(_,i)=>row(i+1)),nextCursor:uid(25)}};
const cursor='?cursor='+uid(25);
const second={status:200,body:{items:[row(26)],nextCursor:null},cursor};
const good={account:[complete]};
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
    const context=await browser.newContext({viewport:{width,height:signedIn?490:360},locale:'zh-TW'});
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
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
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
      if (path===accountPath && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search!==(reply.cursor||'')) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的商品檢舉'));await shown(page.getByText('已收件，待審核',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}



const txt=(p,value)=>p.getByText(value,{exact:true});
const main=p=>p.getByRole('main');
const dialog=p=>p.getByRole('dialog',{name:'我的商品檢舉',exact:true});
const refresh='更新紀錄', more='載入更多紀錄';
const error='無法讀取檢舉紀錄；不代表沒有紀錄，請重試。';
const none='尚無已收件紀錄。';
function gate(response){
 let release;
 const wait=new Promise(r=>{release=r;});
 return {reply:{...response,wait},release};
}
async function position(el){
 await shown(el);
 if(await el.evaluate(e=>e instanceof HTMLButtonElement))
   await el.and(el.page().locator('button:enabled')).waitFor({state:'visible'});
 const pos=await el.evaluate(e=>{
   const scrollBox=e.closest('.overflow-y-auto')||document.scrollingElement;
   const from=scrollBox.scrollTop;
   e.scrollIntoView({block:'center',behavior:'instant'});
   const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   return {x,y,from,to:scrollBox.scrollTop,hit:e.contains(document.elementFromPoint(x,y))};
 });
 assert(pos.hit,'page/dialog control is clickable after scrolling');
 return pos;
}
async function heldClick(page,el,check){
 const pos=await position(el);
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();
 try{await new Promise(r=>setTimeout(r,550));await check();}
 finally{await page.mouse.up();}
 return pos;
}
async function awaitRead(page,record,count){
 const deadline=Date.now()+9000;
 while(statuses(record).length<count&&Date.now()<deadline)
   await new Promise(r=>setTimeout(r,25));
 assert.equal(statuses(record).length,count);
}
const refreshFail=gate({status:503}), refreshEmpty=gate(empty);
qa('report-refresh-retains-history-until-confirmed-empty',390,{account:[first,refreshFail.reply,refreshEmpty.reply]},async({page,snap,record})=>{
 const d=dialog(page),control=button(d,refresh),articles=d.getByRole('article');
 try{
   await page.goto(origin+path);await shown(articles.last());assert.equal(await articles.count(),25);
   await d.locator('.overflow-y-auto').evaluate(el=>{el.scrollTop=el.scrollHeight;});
   const pos=await position(control);assert(pos.from>0&&pos.to<pos.from);
   await heldClick(page,control,async()=>assert.deepEqual(statuses(record),[200]));
   await awaitRead(page,record,2);
   assert.equal(await articles.count(),25);assert.equal(await txt(d,none).count(),0);
   refreshFail.release();await shown(txt(d.getByRole('alert'),error));
   assert.equal(await articles.count(),25);
   const pt=await position(control);
   await page.mouse.dblclick(pt.x,pt.y,{delay:70});
   await awaitRead(page,record,3);
   assert.equal(await articles.count(),25);assert.equal(await txt(d,none).count(),0);
   refreshEmpty.release();await shown(txt(d,none));
   assert.equal(await articles.count(),0);
   assert.equal(await txt(d,error).count(),0);
   await position(control);await snap('only-confirmed-empty');
 }finally{refreshFail.release();refreshEmpty.release();}
});
const pageFail=gate({status:503,cursor});
qa('report-pagination-retains-page-one-and-gates-pending-click',980,{account:[first,pageFail.reply,second]},async({page,snap,record})=>{
 const d=dialog(page), control=button(d,more),articles=d.getByRole('article');
 try{
   await page.goto(origin+path);
   await shown(articles.last());assert.equal(await articles.count(),25);
   const pos=await position(control);assert(pos.to>pos.from);
   await heldClick(page,control,async()=>{
     assert.equal(statuses(record).length,1);
     assert.equal(await articles.count(),25);
   });
   await awaitRead(page,record,2);
   await control.click();assert.equal(statuses(record).length,2);
   assert.equal(await articles.count(),25);
   pageFail.release();await shown(txt(d.getByRole('alert'),error));
   assert.equal(await articles.count(),25);
   await control.click();await shown(txt(d,row(26).details));
   assert.equal(await articles.count(),26);
   assert.equal(await articles.first().getByText(row(1).details,{exact:true}).count(),1);
   assert.equal(await control.count(),0);
   assert.deepEqual(record.requests.filter(x=>x.path===accountPath).map(x=>x.query),[{}, {cursor:uid(25)}, {cursor:uid(25)}]);
   await txt(d,row(26).details).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await snap('page-two-after-retry');
 }finally{pageFail.release();}
});
qa('guest-report-login-preserves-gate-and-destination',390,{account:[]},async({page,snap,record})=>{
 const start=origin+path+'?qa=guest-press',dest=origin+'/login?next=%2Freports';
 const login=main(page).getByRole('link',{name:'登入',exact:true});
 const title=heading(main(page),'我的商品檢舉');
 await page.goto(start);await shown(title);
 await shown(txt(main(page),'登入後查看本人紀錄與恢復待確認操作。'));
 assert.equal(await dialog(page).count(),0);
 assert.equal(await login.getAttribute('href'),'/login?next=%2Freports');
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const pos=await position(login);assert(pos.from>0&&pos.to<pos.from);
 await snap('guest-login-only');
 await heldClick(page,login,async()=>assert.equal(page.url(),start));
 await page.waitForURL(dest);
 const password=main(page).locator('input[type=password]').first();
 await shown(password);
 assert.equal(await password.inputValue(),'');
 await page.goBack();await page.waitForURL(start);await shown(title);
 await login.click();await page.waitForURL(dest);
 await page.goBack();await page.waitForURL(start);await shown(title);
 assert.equal(await dialog(page).count(),0);assert.deepEqual(record.requests,[]);
},false);
