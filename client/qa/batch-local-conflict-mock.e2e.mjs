import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4447);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-local-conflict');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const mediaId='22222222-2222-4222-8222-222222222222';
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const secondMediaId='22222222-2222-4222-8222-222222222223';
const photoPaths=new Set([mediaId,secondMediaId].map(id=>'/api/listing-media/'+id+'/thumbnail'));
const accountPath='/api/listing-media/unused';
const empty={status:200,body:{items:[],nextCursor:null}};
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',reducedMotion:'reduce'});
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
      if ((path===accountPath && u.search==='?purpose=BATCH_ITEM') && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && photoPaths.has(path) && headerFixture(headers)) {
        entry.status=200;return route.fulfill({contentType:'image/png',body:pixel});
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
      if (!u.search && path==='/api/marketing/availability' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{available:false}});
      }
      if (u.search==='?sourceMediaId='+mediaId && path==='/api/marketing/jobs' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{job:null}});
      }
      if (!u.search && path==='/api/ai/status' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{wishPhoto:null,listingPhoto:null,marketing:null}});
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
    await page.goto(origin+path,{timeout:90000});await shown(page.getByText(emptyCopy,{exact:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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

const text=(p,t)=>p.getByText(t,{exact:true});
const chooser=(p,n)=>p.getByLabel(n,{exact:true});
const camera=p=>chooser(p,'拍一件商品');
const gallery=p=>chooser(p,'批次選擇商品照片');
const emptyCopy='還沒有私人商品照片，現在就拍第一件吧。';
const makeCard=(id,n,price='420')=>({id,sellerDraftVersion:1,aiDraftStatus:'SKIPPED',aiDraft:null,
 sellerDraft:{clientListingId:'33333333-3333-4333-8333-33333333333'+n,
  form:{title:'QA 批次商品 '+n,description:'合成資料，不刊登。',brand:'',category:'home',condition:'USED',price},touched:{}}});
const row1=makeCard(mediaId,1),row2=makeCard(secondMediaId,2,'880');
const draftList=(...items)=>({status:200,body:{items:items.toReversed(),nextCursor:null}});
const once={account:[draftList(row1,row2)],available:false},twice={account:[draftList(row1,row2),draftList(row1,row2)],available:false};
const choice=(p,n)=>p.getByRole('checkbox',{name:'我已逐欄確認第 '+n+' 件商品的照片、內容及售價',exact:true});
const batch=(p,n)=>button(p,'刊登已逐件確認的商品（'+n+'）');
const shared=p=>p.getByRole('region',{name:'共同刊登設定',exact:true});
const locate=(p,n)=>p.getByRole('combobox',{name:new RegExp('^'+n)});
const local={...row1.sellerDraft,form:{...row1.sellerDraft.form,title:'QA 本機未送標題',description:'QA 本機說明第一行\n第二行不應被後台覆蓋',price:'432.50'}};
const latest={...row1,sellerDraftVersion:2,sellerDraft:{...row1.sellerDraft,form:{...row1.sellerDraft.form,title:'QA 後台新標題',description:'QA 後台現有說明',brand:'QA 後台品牌',condition:'NEW',price:'770'}}};
const draftReady='本機文字與共同設定已保存於此瀏覽器；私人草稿是否已送到後台，請看各件的儲存狀態。';
const compare=p=>p.getByRole('region',{name:/本機草稿與後台比較/});
const field=(p,n)=>n==='商品說明'?p.locator('textarea'):p.getByLabel(n,{exact:true});
async function seed(page){
 await page.goto(origin+'/qa-fixture-bootstrap.html');
 await page.evaluate(async ({origin,base,local,mediaId})=>{
   const {ListingComposerDrafts}=await import('/src/lib/listingComposerDraft.ts');
   const {privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const store=new ListingComposerDrafts(origin+'/api',71,privatePendingStore,()=>{});
   await store.loadDetails();
   await store.restore([{id:mediaId,version:1,serverDraft:base,draft:base}]);
   store.stage(mediaId,local);
   if(!await store.flush(mediaId))throw Error('local draft fixture did not persist');
 },{origin,base:row1.sellerDraft,local,mediaId});
}
const card=p=>p.getByRole('article').filter({hasText:local.form.title});
async function verifyLocal(p) {
 const a=card(p);await shown(heading(a,local.form.title));
 assert.equal(await field(a,'商品名稱').inputValue(),local.form.title);
 assert.equal(await field(a,'商品說明').inputValue(),local.form.description);
 assert.equal(await field(a,'賣家售價（TWD）').inputValue(),local.form.price);
 return a;
}
qa('changed-server-version-exposes-both-copies-and-keeps-local-input',390,{account:[draftList(latest,row2)]},async({page,snap})=>{
 await seed(page);await page.goto(origin+path);
 const a=await verifyLocal(page),d=compare(a);
 await shown(d);
 await shown(text(d,'後台版本已變更：本機基準 1，目前 2。本機修改仍在上方，請核對後選擇。'));
 for(const line of ['後台目前名稱：QA 後台新標題','後台目前說明：QA 後台現有說明','後台目前品牌：QA 後台品牌','後台目前新舊：全新','後台目前售價：770']){
  await shown(text(d,line));
 }
 await shown(button(d,'保留本機文字，採用目前版本'));
 await shown(button(d,'採用後台目前草稿'));
 await shown(button(d,'重新讀取後台草稿'));
 assert(await button(a,'儲存私人草稿').isDisabled());
 assert(await batch(page,0).isDisabled());
 await d.scrollIntoViewIfNeeded();await snap('versions-side-by-side');
});
qa('missing-photo-keeps-local-text-without-recreating-a-photo-or-listing',980,{account:[draftList(row2)]},async({page,snap,record})=>{
 await seed(page);await page.goto(origin+path);
 const a=await verifyLocal(page),d=compare(a);
 await shown(text(d,'此照片已不在可編輯的私人清單；本機文字備份仍保留供複製，請到我的商品核對。此頁不會重建照片或商品。'));
 assert.equal(await a.getByRole('img',{name:'僅本人可見的商品照片'}).count(),0);
 for(const n of ['商品名稱','商品說明','賣家售價（TWD）'])assert.equal(await field(a,n).evaluate(el=>el.readOnly),true);
 assert.equal(await button(d,'採用後台目前草稿').count(),0);
 await shown(button(d,'捨棄這份本機文字草稿'));
 assert.equal(record.requests.filter(q=>q.path.includes(mediaId)).length,0);
 await d.scrollIntoViewIfNeeded();await snap('orphan-local-copy');
});
qa('same-version-restores-unsubmitted-local-text-and-keeps-other-card-separate',980,twice,async({page,snap})=>{
 await seed(page);await page.goto(origin+path);
 const a=await verifyLocal(page);
 assert.equal(await compare(a).count(),0);
 await shown(text(page,draftReady));
 const other=page.getByRole('article').filter({hasText:'QA 批次商品 2'});
 assert.equal(await field(other,'賣家售價（TWD）').inputValue(),'880');
 assert(await batch(page,0).isDisabled());
 await page.reload();
 const restored=await verifyLocal(page);
 assert.equal(await compare(restored).count(),0);
 assert.equal(await field(other,'賣家售價（TWD）').inputValue(),'880');
 assert(await batch(page,0).isDisabled());
 await field(restored,'商品名稱').scrollIntoViewIfNeeded();
 await snap('unsubmitted-after-reload');
});
