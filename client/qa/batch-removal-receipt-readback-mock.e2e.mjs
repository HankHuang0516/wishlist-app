import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4512);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-removal-receipt-readback');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-media/unused';
const id='11111111-1111-4111-8111-111111111111';
const mediaId='22222222-2222-4222-8222-222222222222';
const receiptPath='/api/listing-media/photo-removals/'+id;
const empty={path:accountPath,status:200,body:{items:[],nextCursor:null}};
const absent={path:receiptPath,status:404};
const pendingFiles={path:receiptPath,status:200,cleanupPending:true};
const clearedFiles={...pendingFiles,cleanupPending:false};
const good={account:[empty]};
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
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account];
    let requestHash;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/qa-fixture-bootstrap.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA fixture</title>'});
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      // Keep the real form and MapLibre, but give the map an entirely local, empty style.
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (((path===accountPath && u.search==='?purpose=BATCH_ITEM') || (path===receiptPath && !u.search)) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply||reply.path!==path) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:path===receiptPath&&reply.status===200?{receipt:{clientActionId:id,requestHash,state:"REMOVED",mediaId,expectedVersion:1,createdAt:ts},media:null,cleanupPending:reply.cleanupPending}:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (!u.search && path==='/api/listing-media/ai-availability' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{available:responses.available??false}});
      }
      if (!u.search && path==='/api/ai/status' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{wishPhoto:null,listingPhoto:null,marketing:null}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record,setHash:hash=>{requestHash=hash;}};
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
    await page.goto(origin+path,{timeout:90000});await shown(page.getByText(emptyCopy,{exact:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record,setHash}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record,setHash});
      assert.deepEqual(record.requests.filter(r=>r.path===accountPath||r.path===receiptPath).map(r=>[r.path,r.status]),responses.account.map(r=>[r.path,r.status]));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const emptyCopy='還沒有私人商品照片，現在就拍第一件吧。';
const plain=(p,t)=>p.getByText(t,{exact:true});
const gallery=p=>p.getByLabel('批次選擇商品照片',{exact:true});
const panel=p=>p.getByRole('alert',{name:'私人照片移除恢復',exact:true});
async function seed(page,setHash){
 await page.goto(origin+'/qa-fixture-bootstrap.html');
 setHash(await page.evaluate(async ({id,mediaId,api})=>{
   const {photoRemovalJournal}=await import('/src/lib/privatePhotoRemovalWeb.ts');
   const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const raw=await photoRemovalJournal(mediaId,1,id);
   const key=await pendingRequestKey(api,71,'listing-photo-remove');
   await privatePendingStore.save(key,raw);
   if(await privatePendingStore.get(key)!==raw)throw Error('synthetic journal not retained');
   return JSON.parse(raw).requestHash;
 },{id,mediaId,api:origin+'/api'}));
 await page.goto(origin+path);
 await shown(heading(page,'連拍上架，逐件確認再發布'));
}
const later='私人照片與草稿已從使用清單移除；檔案清理仍待後台完成。';
const done='私人照片移除已確認，檔案清理已完成。';
qa('missing-original-removal-stays-pending-and-stop-preview-never-sends',390,{account:[empty,absent,absent]},async({page,snap,setHash})=>{
 await seed(page,setHash);
 const box=panel(page);
 await shown(plain(box,'原私人照片移除結果待確認'));
 await shown(plain(box,'重開只讀原回執，不會自動重送。已確認的移除不會撤回；檔案清理狀態與使用清單移除分開顯示。'));
 const check=button(box,'查核原照片移除');
 await shown(button(box,'重試同一照片移除'));
 assert.equal(await gallery(page).isDisabled(),true);
 await check.click();
 await shown(plain(page,'原移除結果仍待查核；不會刪除新照片、改用新識別碼或自動重送。'));
 await button(box,'安全停止原移除').click();
 const confirm=button(box,'確認安全停止移除');
 await shown(confirm);
 await shown(plain(box,'只停止尚未完成的原移除；如果已移除會回報原結果，不會復原照片。確定停止？'));
 await confirm.scrollIntoViewIfNeeded();await snap('stop-preview-not-sent');
 await button(box,'保留原移除').click();await confirm.waitFor({state:'hidden'});
 await shown(check);
 assert.equal(await gallery(page).isDisabled(),true);
});
qa('confirmed-removal-with-files-pending-does-not-claim-cleanup-finished',980,{account:[empty,pendingFiles,empty]},async({page,snap,setHash})=>{
 await seed(page,setHash);
 await shown(plain(page,later));
 await panel(page).waitFor({state:'hidden'});
 await shown(plain(page,emptyCopy));
 assert.equal(await plain(page,done).count(),0);
 assert.equal(await gallery(page).isEnabled(),true);
 await snap('removal-confirmed-file-cleanup-pending');
});
qa('confirmed-cleanup-is-distinct-and-reopen-does-not-repeat-removal',390,{account:[empty,clearedFiles,empty,empty]},async({page,snap,setHash})=>{
 await seed(page,setHash);
 await shown(plain(page,done));
 await panel(page).waitFor({state:'hidden'});
 assert.equal(await plain(page,later).count(),0);
 await snap('file-cleanup-finished');
 await page.reload();
 await shown(plain(page,emptyCopy));
 assert.equal(await panel(page).count(),0);
});
