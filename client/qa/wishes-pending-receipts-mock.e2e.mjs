import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4505);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishes-pending-receipts');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishes';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/native-wishes/lists', detailPath=accountPath+'/1';
const createId='11111111-1111-4111-8111-111111111111';
const photoId='22222222-2222-4222-8222-222222222222';
const mediaId='33333333-3333-4333-8333-333333333333';
const createPath='/api/native-wishes/receipts/'+createId;
const photoPath='/api/listing-media/by-upload-id/'+photoId;
const removalPath='/api/native-wishes/photo-removals/'+photoId;
const operationReads=new Set([accountPath,detailPath,createPath,photoPath,removalPath]);
const createMarker={kind:'LIST',listId:null,body:JSON.stringify({clientRequestId:createId,title:'已送出的合成清單',description:null,isPublic:false})};
const photoMarker={version:1,clientUploadId:photoId,digest:'a'.repeat(64)};
const removalMarker={version:1,mediaId,photoBody:JSON.stringify(photoMarker)};
const list={id:1,title:'相機願望',description:'合成清單說明',isPublic:false,maxItems:100,_count:{items:2}};
const list2={...list,id:2,title:'書本願望',isPublic:true,_count:{items:0}};
const w1={id:4,wishlistId:1,name:'合成鏡頭',notes:'合成詳細說明',link:null,imageUrl:null,aiStatus:'COMPLETED',price:'59',currency:'TWD',aiLink:null,maxPrice:100,priceCurrency:'TWD',isHidden:false,isPurchased:false};
const w2={...w1,id:5,name:'合成書籤',notes:null,aiStatus:'SKIPPED',price:null,maxPrice:null,isHidden:true,isPurchased:true};
const listReply={status:200,body:{items:[list,list2],nextCursor:null},path:accountPath};
const detail={status:200,body:{list,items:[w1,w2],nextCursor:null},path:detailPath};
const empty={status:200,body:{items:[],nextCursor:null},path:accountPath};
const good={account:[listReply]};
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
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/__qa_wish_seed') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local synthetic fixture</title>'});
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (operationReads.has(path) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search || reply.path!==path) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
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
const statuses=r=>r.requests.filter(x=>operationReads.has(x.path)).map(x=>x.status);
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的願望'));await shown(page.getByText('相機願望',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(record.requests.filter(r=>operationReads.has(r.path)).map(r=>[r.path,r.status]),responses.account.map(r=>[r.path,r.status]));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}




const plain=(p,t)=>p.getByText(t,{exact:true});
const missing=path=>({status:404,path});
const createButton='建立願望清單';
async function seed(page,entries) {
  await page.goto(origin+'/__qa_wish_seed');
  await page.evaluate(async ({entries,api})=>{
    const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
    for(const [feature,data] of entries) {
      const key=await pendingRequestKey(api,71,feature);
      const raw=JSON.stringify(data);
      await privatePendingStore.save(key,raw);
      if(await privatePendingStore.get(key)!==raw)throw Error('synthetic marker did not persist');
    }
  },{entries,api:origin+'/api'});
  await page.goto(origin+path);
  await shown(heading(page,'我的願望'));
}
const retained='有原建立待確認，新建立暫停；重新開啟只查核，不會自動送出。';
qa('missing-original-create-keeps-journal-and-disallows-another-create',390,{account:[missing(createPath),listReply,missing(createPath)]},async({page,snap})=>{
  await seed(page,[['wish-create',createMarker]]);
  await shown(plain(page,retained));
  await shown(plain(page,'尚未查到原建立回執；不代表未成立，只有明確重試才會送出原內容。'));
  const read=button(page,'只查核原建立回執');
  await shown(button(page,'明確重試相同建立'));
  assert.equal(await button(page,createButton).isDisabled(),true);
  await read.click();
  await shown(plain(page,'原建立仍待確認，識別碼與內容已保留；不會自行重建或丟棄。'));
  await shown(plain(page,retained));
  assert.equal(await button(page,createButton).isDisabled(),true);
  await read.scrollIntoViewIfNeeded();await snap('original-create-remains-pending');
});
qa('deleted-create-receipt-is-not-replaced',980,{account:[{status:200,path:createPath,body:{clientRequestId:createId,kind:'LIST',resourceId:9,deleted:true,resource:null}},listReply,listReply]},async({page,snap})=>{
  await seed(page,[['wish-create',createMarker]]);
  await shown(plain(page,'原建立資料已刪除，不會重新建立替代品。'));
  await shown(button(page,'查看「相機願望」'));
  assert.equal(await button(page,createButton).isEnabled(),true);
  assert.equal(await plain(page,retained).count(),0);
  assert.equal(await button(page,'只查核原建立回執').count(),0);
  assert.equal(await plain(page,'已送出的合成清單').count(),0);
  await snap('deleted-receipt-without-replacement');
});
qa('missing-photo-removal-preserves-original-and-blocks-new-create',390,{account:[missing(removalPath),missing(photoPath),listReply,missing(removalPath)]},async({page,snap})=>{
  await seed(page,[['wish-photo',photoMarker],['wish-photo-remove',removalMarker]]);
  await shown(plain(page,'原照片移除仍待確認；查不到照片不等於已移除，只查核原回執。'));
  await shown(plain(page,'原照片移除待確認；新上傳與新建立暫停，重新開啟只查核，不會自動重送。'));
  const read=button(page,'只查核原照片移除回執');
  await shown(button(page,'明確重試原照片移除'));
  assert.equal(await button(page,createButton).isDisabled(),true);
  await read.click();
  await shown(plain(page,'原照片移除仍待確認；識別碼與內容已保留，不會自動重送或丟棄。'));
  assert.equal(await button(page,createButton).isDisabled(),true);
  assert.equal(await plain(page,'後台已確認照片移除與實體檔案清理。').count(),0);
  await read.scrollIntoViewIfNeeded();await snap('photo-removal-is-still-unknown');
});
