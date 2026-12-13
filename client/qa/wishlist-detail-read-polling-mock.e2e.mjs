import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4537);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishlist-detail-read-polling');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishlists/11';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/wishlists/11';
const wish={id:4,wishlistId:11,name:'合成旅行鏡頭',price:'59',currency:'TWD',maxPrice:750.75,priceCurrency:'TWD',isPurchased:false,notes:'合成備註',link:'https://example.invalid/reference',imageUrl:null};
const list={id:11,title:'合成私用測試清單',description:'合成公開說明',user:{id:72,name:'合成許願者'},isPublic:true,items:[wish]};
const detail={status:200,body:list};
const good={account:[detail]};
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
        window.qaOnline=true;window.qaVisibility='visible';
        Object.defineProperty(navigator,'onLine',{get:()=>window.qaOnline});
        Object.defineProperty(document,'visibilityState',{get:()=>window.qaVisibility});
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
      if (path===accountPath && !headers.authorization) {
        const reply=pending.shift();
        if (!reply || u.search) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,false);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成私用測試清單'));await shown(page.getByText('喜歡這份清單？',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=false) {
  test(name,{timeout:45000},async()=>{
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







const plain=(p,t)=>p.getByText(t,{exact:true});
const denied='請登入並核對清單權限。';
const unconfirmed='尚未確認目前清單；請重試讀取。';
const empty='此願望清單目前是空的。';
const pending={status:200,body:{...list,items:[{...wish,uploadStatus:'COMPLETED',aiStatus:'PROCESSING'}]}};
const settled={status:200,body:{...list,items:[{...wish,name:'QA 新盤點結果',uploadStatus:'COMPLETED',aiStatus:'COMPLETED'}]}};
const hold=()=>{
 let release;const wait=new Promise(resolve=>{release=resolve;});
 return {wait,release};
};
const waiting=hold();
const retry=p=>button(p,'重新讀取清單');
const card=p=>button(p,'查看願望 '+wish.name);
const alert=(p,msg)=>p.getByRole('alert').filter({hasText:msg});
qa('initial-loading-and-permission-errors-never-look-empty',390,{account:[{status:401,wait:waiting.wait},{status:403},{status:200,body:{...list,items:[]}}]},async({page,snap,record})=>{
 try{
   await page.goto(origin+path);
   await shown(plain(page,'處理中...'));
   assert.equal(await plain(page,empty).count(),0);
   assert.equal(await heading(page,list.title).count(),0);
   waiting.release();
   await shown(alert(page,denied));
   assert.equal(await plain(page,empty).count(),0);
   await snap('not-confirmed-after-login-expiry');
   const forbidden=page.waitForResponse(res=>new URL(res.url()).pathname===accountPath&&res.status()===403);
   await retry(page).click();await forbidden;
   await shown(alert(page,denied));
   assert.equal(await plain(page,empty).count(),0);
   assert.equal(await heading(page,list.title).count(),0);
   await retry(page).click();
   await shown(plain(page,empty));
   assert.deepEqual(statuses(record),[401,403,200]);
   await snap('empty-only-after-valid-read');
 }finally{waiting.release();}
});
qa('pending-items-poll-only-when-visible-and-online',980,{account:[pending,settled]},async({page,snap,record})=>{
 await page.clock.install();
 await page.goto(origin+path);
 await shown(card(page));
 await page.evaluate(()=>{window.qaOnline=false;});
 await page.clock.fastForward(9000);
 assert.deepEqual(statuses(record),[200]);await shown(card(page));
 await page.evaluate(()=>{window.qaOnline=true;window.qaVisibility='hidden';});
 await page.clock.fastForward(9000);
 assert.deepEqual(statuses(record),[200]);await shown(card(page));
 await page.evaluate(()=>{window.qaVisibility='visible';});
 await page.clock.fastForward(3001);
 await shown(button(page,'查看願望 QA 新盤點結果'));
 await page.clock.fastForward(12000);
 assert.deepEqual(statuses(record),[200,200]);
 await snap('settled-stops-polling');
});
qa('automatic-read-failure-preserves-last-list-and-allows-manual-recovery',390,{account:[pending,{status:503},settled]},async({page,snap,record})=>{
 await page.clock.install();
 await page.goto(origin+path);
 await shown(card(page));
 await page.clock.fastForward(3001);
 await shown(alert(page,unconfirmed));
 await shown(card(page));
 assert.equal(await plain(page,empty).count(),0);
 await page.clock.fastForward(12000);
 assert.deepEqual(statuses(record),[200,503]);
 assert(await retry(page).isEnabled());
 await snap('last-confirmed-list-retained');
 await retry(page).click();
 await shown(button(page,'查看願望 QA 新盤點結果'));
 await alert(page,unconfirmed).waitFor({state:'hidden'});
 assert.deepEqual(statuses(record),[200,503,200]);
});
const slow=hold();
qa('late-older-poll-cannot-replace-the-current-list',980,{account:[pending,{...pending,wait:slow.wait,body:{...pending.body,items:[{...wish,name:'QA 較舊的輪詢回覆'}]}},settled]},async({page,snap,record})=>{
 try{
   await page.clock.install();
   await page.goto(origin+path);
   await shown(card(page));
   const startOld=page.waitForRequest(r=>new URL(r.url()).pathname===accountPath);
   await page.clock.fastForward(3001);await startOld;
   await page.clock.fastForward(3001);
   const newest=button(page,'查看願望 QA 新盤點結果');
   await shown(newest);
   assert.deepEqual(statuses(record),[200,200,200]);
   const old=page.waitForResponse(async r=>new URL(r.url()).pathname===accountPath&&(await r.json()).items[0].name==='QA 較舊的輪詢回覆');
   slow.release();await old;
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   await shown(newest);
   assert.equal(await button(page,'查看願望 QA 較舊的輪詢回覆').count(),0);
   await snap('newest-result-remains-after-late-poll');
 }finally{slow.release();}
});
