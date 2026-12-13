import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4528);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-report-acknowledgement-boundary');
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
    const context=await browser.newContext({viewport:{width,height:820},locale:responses.locale||'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user,locale})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale',locale);
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user,locale:responses.locale||"zh-TW"});
    const pending=[...responses.account];
    const receipts=[...(responses.receipts||[])];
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
      if ([legacyPath,operationPath].includes(path)&&!u.search&&headerFixture(headers)){
        const reply=receipts.shift();
        if(!reply||reply.path!==path){record.unexpected.push('unexpected receipt read');return route.abort();}
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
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
      assert.deepEqual(record.requests.filter(x=>[legacyPath,operationPath].includes(x.path)).map(x=>[x.path,x.status]),(responses.receipts||[]).map(x=>[x.path,x.status]));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}



const original=row(1,'OPEN','HARASSMENT','QA 合成原始檢舉說明\n第二行保留');
const legacyPath='/api/listing-reports/receipts/'+original.clientReportId;
const operationPath='/api/listing-reports/operations/'+original.clientReportId;
const r404=path=>({status:404,path});
const plain=(p,t)=>p.getByText(t,{exact:true});
async function seed(p,opts){
 await p.goto(origin+'/privacy');
 const hash=await p.evaluate(async({user,original})=>{
  const {getFullApiUrl}=await import('/src/config.ts');
  const {buildReportRequest,reportRequestHash}=await import('/src/lib/listingReports.ts');
  const {pendingRequestKey,privatePendingStore,sha256}=await import('/src/lib/webPendingStore.ts');
  const req=buildReportRequest(original.listingId,original.clientReportId,original.reason,original.details);
  const k=await pendingRequestKey(getFullApiUrl(),user.id,'listing-report');
  await privatePendingStore.save(k,JSON.stringify(req));
  return reportRequestHash(req,sha256);
 },{user,original});
 for(const r of opts.receipts)if(r.body?.operation)r.body.operation.requestHash=hash;
 await p.goto(origin+path);
}
const pending=p=>p.getByRole('region',{name:'待確認檢舉',exact:true});
const history=p=>p.getByRole('region',{name:'我的檢舉紀錄',exact:true});
const reportReply=report=>({status:200,path:legacyPath,body:{report}});
const abandoned={status:200,path:operationPath,body:{operation:{clientReportId:original.clientReportId,requestHash:'',state:'ABANDONED',createdAt:ts},report:null}};
const unconfirmed='尚未確認檢舉結果；原內容已保留。請先查回執，查不到也不代表已取消。';
const received='已確認收到檢舉；審核是否下架請查看狀態，不代表已下架。';
const cleanup='後台結果已確認，但本機待確認標記尚未清除。請查核原回執；暫不建立新檢舉。';
const latestReport={...original,version:3,status:'DISMISSED',details:'QA 合成較新審查結果'};
const check=p=>button(pending(p),'只查核原回執');
async function stored(p){
 return p.evaluate(async user=>{
  const {getFullApiUrl}=await import('/src/config.ts');
  const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  return privatePendingStore.get(await pendingRequestKey(getFullApiUrl(),user.id,'listing-report'));
 },user);
}
async function injectOneCleanupFailure(p){
 await p.evaluate(async()=>{
  const {privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const original=privatePendingStore.clear.bind(privatePendingStore);
  privatePendingStore.clear=async (...args)=>{
   privatePendingStore.clear=original;
   throw Error('QA local cleanup failed once');
  };
 });
}
qa('abandoned-original-report-does-not-become-a-case',390,{
 account:[empty],receipts:[r404(legacyPath),abandoned],
},async({page,snap})=>{
 await seed(page,{receipts:[abandoned]});
 await shown(plain(page,'未被收件的原操作已安全封存，不會稍後送出。'));
 await pending(page).waitFor({state:'hidden'});
 await shown(plain(history(page),'尚無已收件紀錄。'));
 assert.equal(await stored(page),null);
 assert.equal(await history(page).getByRole('article').count(),0);
 assert.equal(await plain(page,received).count(),0);
 await snap('abandoned-without-case');
});
qa('older-original-receipt-cannot-roll-back-a-newer-review-result',980,{
 account:[{status:200,body:{items:[latestReport],nextCursor:null}}],receipts:[r404(legacyPath),r404(operationPath),reportReply(original)],
},async({page,snap})=>{
 await seed(page,{receipts:[]});
 await shown(plain(page,unconfirmed));await shown(plain(history(page),latestReport.details));
 await check(page).click();await shown(plain(page,received));
 await pending(page).waitFor({state:'hidden'});
 const rows=history(page).getByRole('article');
 assert.equal(await rows.count(),1);
 await shown(plain(rows,latestReport.details));
 assert.equal(await plain(rows,'已收件，待審核').count(),0);
 assert.equal(await stored(page),null);
 await snap('latest-review-retained');
});
qa('confirmed-server-result-with-local-cleanup-failure-stays-pending-until-check',390,{
 account:[empty],receipts:[r404(legacyPath),r404(operationPath),reportReply(original),reportReply(original)],
},async({page,snap,record})=>{
 await seed(page,{receipts:[]});
 await shown(plain(page,unconfirmed));await shown(plain(history(page),'尚無已收件紀錄。'));
 const raw=await stored(page);assert(raw);
 await injectOneCleanupFailure(page);
 await check(page).click();
 await shown(plain(page,received));await shown(plain(page,cleanup));
 assert.equal(await stored(page),raw);
 await shown(plain(history(page),'已收件，待審核'));
 record.observations=[{name:'confirmed-report-still-has-unconfirmed-heading',observed:await heading(pending(page),'有一件尚未確認結果的檢舉').isVisible(),countedAsPass:false}];
 await snap('confirmed-cleanup-pending');
 await check(page).click();await pending(page).waitFor({state:'hidden'});
 assert.equal(await stored(page),null);
 assert.equal(await plain(page,cleanup).count(),0);
 assert.equal(await history(page).getByRole('article').count(),1);
 await snap('same-receipt-cleared');
});
