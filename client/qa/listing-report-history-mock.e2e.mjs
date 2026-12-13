import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4203);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-report-history');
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



const plain=(page,text)=>page.getByText(text,{exact:true});
const more='載入更多紀錄', refresh='更新紀錄';
qa('reports-only-read-private-history',390,good,async({page,snap})=>{
 await page.goto(origin+path);
 await shown(page.getByRole('dialog',{name:'我的商品檢舉'})); await shown(heading(page,'我的商品檢舉'));
 await shown(button(page,'關閉')); await shown(heading(page,'我的檢舉紀錄'));
 await shown(plain(page,'只有本人及平台審核人員可見。送出不會立即下架；請勿填入密碼、證件或完整住址。'));
 const entries=page.getByRole('article');
 await shown(entries.first()); assert.equal(await entries.count(),3);
 for(const [i,status,reason] of [[0,'已收件，待審核','疑似詐騙／內容不符'],[1,'審核已結束，未下架','垃圾或重複刊登'],[2,'審核已結束，商品已下架','禁售商品']]){
   const a=entries.nth(i);await shown(plain(a,status));await shown(plain(a,reason));await shown(plain(a,examples[i].details));
   await shown(plain(a,'商品：'+examples[i].listingId));
   await shown(plain(a,'更新：'+new Date(ts).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+'（台灣時間）'));
 }
 assert.equal(await button(page,'送出檢舉').count(),0);
 await snap('history');
});
let unlock;
const held=new Promise(r=>{unlock=r;});
qa('reports-loading-error-and-empty',390,{account:[{status:503,wait:held},empty]},async({page,snap})=>{
 try{
   await page.goto(origin+path);
   await shown(plain(page,'正在讀取紀錄…'));
   assert.equal(await plain(page,'尚無已收件紀錄。').count(),0);
 } finally {unlock();}
 await shown(plain(page,'無法讀取檢舉紀錄；不代表沒有紀錄，請重試。'));
 assert.equal(await plain(page,'尚無已收件紀錄。').count(),0);
 await snap('error'); await button(page,refresh).click();
 await shown(plain(page,'尚無已收件紀錄。'));
 assert.equal(await plain(page,'無法讀取檢舉紀錄；不代表沒有紀錄，請重試。').count(),0);
 await snap('empty');
});
qa('reports-pagination-retains-older-items',390,{account:[first,{status:503,cursor},second]},async({page,snap,record})=>{
 await page.goto(origin+path); await shown(plain(page,row(1).details));
 await button(page,more).click();
 await shown(plain(page,'無法讀取檢舉紀錄；不代表沒有紀錄，請重試。'));
 await shown(plain(page,row(1).details));assert.equal(await page.getByRole('article').count(),25);
 await button(page,more).click(); await shown(plain(page,row(26).details)); await shown(plain(page,row(1).details));
 assert.equal(await page.getByRole('article').count(),26);
 assert.equal(await button(page,more).count(),0);
 assert.deepEqual(record.requests.filter(r=>r.path===accountPath).map(x=>x.query),[{}, {cursor:uid(25)}, {cursor:uid(25)}]);
 await snap('second-page');
});
