import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4513);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-removal-conflict-readback');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-media/unused';
const id='11111111-1111-4111-8111-111111111111';
const mediaId='22222222-2222-4222-8222-222222222222';
const receiptPath='/api/listing-media/photo-removals/'+id;
const empty={path:accountPath,status:200,body:{items:[],nextCursor:null}};
const draft={clientListingId:'33333333-3333-4333-8333-333333333333',form:{title:'合成後台名稱',description:'合成後台說明',brand:'',category:'other',condition:'USED',price:'240'},touched:{title:true,description:true,price:true}};
const media={id:mediaId,ownerUserId:71,listingId:null,wishItemId:null,capturePurpose:'BATCH_ITEM',sellerDraft:draft,sellerDraftVersion:3};
const conflict={path:receiptPath,status:200,state:'CONFLICT',media};
const unavailable={path:receiptPath,status:200,state:'UNAVAILABLE',media:null};
const abandoned={path:receiptPath,status:200,state:'ABANDONED',media:null};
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
        return route.fulfill({status:reply.status,json:path===receiptPath&&reply.status===200?{receipt:{clientActionId:id,requestHash,state:reply.state,mediaId:reply.state==="ABANDONED"?null:mediaId,expectedVersion:reply.state==="ABANDONED"?null:1,createdAt:ts},media:reply.media,cleanupPending:false}:reply.body||{}});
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
const decision='原照片移除未套用，請核對目前狀態';
const reason='原移除未套用；照片草稿已更新、使用中或不再可用。請比較目前狀態，沒有重新移除。';
const close='已核對目前狀態，保留文字並關閉原移除';
qa('batch-removal-version-conflict-shows-current-server-draft',980,{account:[empty,conflict,conflict]},async({page,snap,setHash})=>{
 await seed(page,setHash);
 const box=panel(page);
 await shown(plain(box,decision));
 await shown(plain(page,reason));
 for(const text of ['目前草稿版本：3','目前名稱：合成後台名稱','目前說明：合成後台說明','目前售價：240','目前狀態：原移除未通過版本或用途檢查。本頁未保存文字仍保留。'])await shown(plain(box,text));
 assert.equal(await button(box,'重試同一照片移除').count(),0);
 assert.equal(await gallery(page).isDisabled(),true);
 const read=button(box,'重新查核原移除');
 await read.click();
 await shown(read.and(page.locator(':enabled')));
 await shown(plain(box,'目前草稿版本：3'));
 await shown(button(box,close));
 await box.scrollIntoViewIfNeeded();await snap('conflict-current-draft');
});
qa('unavailable-original-photo-does-not-claim-removal-and-can-close-locally',390,{account:[empty,unavailable]},async({page,snap,setHash})=>{
 await seed(page,setHash);
 const box=panel(page);
 await shown(plain(box,decision));
 await shown(plain(box,'目前草稿版本：照片已不在可讀取範圍'));
 await shown(plain(box,'目前名稱：未填寫或不再可用'));
 await shown(plain(box,'目前說明：未填寫或不再可用'));
 await shown(plain(box,'目前狀態：無法再讀取原照片。本頁未保存文字仍保留。'));
 assert.equal(await button(box,'重試同一照片移除').count(),0);
 await box.scrollIntoViewIfNeeded();await snap('unavailable-not-confirmed-removed');
 await button(box,close).click();
 await box.waitFor({state:'hidden'});
 await shown(plain(page,'已關閉原移除，保留本頁文字；沒有再次送出移除。'));
 assert.equal(await gallery(page).isEnabled(),true);
});
qa('already-stopped-removal-clears-pending-without-sending-again',390,{account:[empty,abandoned,empty]},async({page,snap,setHash})=>{
 await seed(page,setHash);
 await shown(plain(page,'原移除已安全停止；不會刪照片或撤回已完成的移除。'));
 await panel(page).waitFor({state:'hidden'});
 assert.equal(await gallery(page).isEnabled(),true);
 await snap('already-stopped');
 await page.reload();
 await shown(plain(page,emptyCopy));assert.equal(await panel(page).count(),0);
});
