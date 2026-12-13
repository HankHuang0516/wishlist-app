import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4470);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-expiry-review');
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
async function seedLocation(page,delivery=true){
 await page.goto(origin+'/qa-fixture-bootstrap.html');
 await page.evaluate(async ({delivery,origin})=>{
   const {ListingComposerDrafts}=await import('/src/lib/listingComposerDraft.ts');
   const {privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const store=new ListingComposerDrafts(origin+'/api',71,privatePendingStore,()=>{});
   await store.loadDetails();
   store.stageDetails({county:'臺北市',district:'大安區',latitude:'25.03',longitude:'121.53',
     meetup:delivery,shipping:false,negotiable:false,expiryDate:'',consent:false});
   if(!await store.flush())throw Error('local QA location fixture did not persist');
 },{delivery,origin});
}
async function openBatch(page,delivery=true){
 await seedLocation(page,delivery);
 await page.goto(origin+path);
 await shown(heading(page,'QA 批次商品 1'));
 await shown(heading(page,'QA 批次商品 2'));
 assert.equal(await locate(shared(page),'縣市').inputValue(),'臺北市');
 assert.equal(await locate(shared(page),'行政區').inputValue(),'大安區');
}
const expiryLabel='自訂失效日期（不填預設 30 天）';
const expiry=p=>shared(p).getByLabel(expiryLabel,{exact:true});
const mapConsent=p=>shared(p).getByRole('checkbox',{name:/^在地圖顯示商品的大約位置/});
const expiryError=p=>p.getByRole('alert').filter({hasText:'請選擇未來的失效日期'});
const readyMessage='本機文字與共同設定已保存於此瀏覽器；私人草稿是否已送到後台，請看各件的儲存狀態。';
const openWithTime=async(p,instant)=>{await p.clock.setFixedTime(new Date(instant));await openBatch(p);};
qa('past-expiry-focuses-shared-control-and-clearing-allows-local-check',390,once,async({page:p,snap})=>{
  await openWithTime(p,'2028-02-28T16:05:00Z');
  await shown(heading(shared(p),'共同刊登設定'));
  assert(await shared(p).getByRole('checkbox',{name:'面交',exact:true}).isChecked());
  assert.equal(await shared(p).getByRole('checkbox',{name:'寄送',exact:true}).isChecked(),false);
  assert.equal(await shared(p).getByRole('checkbox',{name:'可議價',exact:true}).isChecked(),false);
  const day=expiry(p);
  await day.fill('2028-02-28');
  await choice(p,1).click();
  const issue=expiryError(p);
  await shown(issue);
  assert.equal(await day.getAttribute('aria-invalid'),'true');
  assert.equal(await day.getAttribute('aria-describedby'),await issue.getAttribute('id'));
  assert(await day.evaluate(el=>el===document.activeElement));
  assert.equal(await choice(p,1).isChecked(),false);
  assert.equal(await choice(p,2).isChecked(),false);
  assert(await batch(p,0).isDisabled());
  await snap('elapsed-taiwan-date-is-highlighted');
  const open=button(shared(p),'開啟「'+expiryLabel+'」日曆');
  await open.click();
  const dialog=p.getByRole('dialog',{name:/2028 年 2 月/});
  await shown(dialog);
  await button(dialog,'清除日期').click();
  assert.equal(await day.inputValue(),'');
  assert.equal(await expiryError(p).count(),0);
  assert.equal(await day.getAttribute('aria-invalid'),null);
  await choice(p,1).check();
  assert(await batch(p,1).isEnabled());
  assert.equal(await mapConsent(p).isChecked(),false);
  await batch(p,1).scrollIntoViewIfNeeded();await snap('default-date-after-clear');
});
qa('same-date-review-changes-at-taiwan-end-of-day',980,once,async({page:p,snap})=>{
  await openWithTime(p,'2028-02-29T15:59:59.998Z');
  await expiry(p).fill('2028-02-29');
  await choice(p,1).check();
  assert(await batch(p,1).isEnabled());
  await p.clock.setFixedTime(new Date('2028-02-29T15:59:59.999Z'));
  await choice(p,1).uncheck();
  await choice(p,1).click();
  await shown(expiryError(p));
  assert.equal(await choice(p,1).isChecked(),false);
  assert.equal(await expiry(p).inputValue(),'2028-02-29');
  assert(await batch(p,0).isDisabled());
  await snap('boundary-invalidates-fresh-review');
});
qa('date-calendar-and-reload-retain-date-but-not-old-approvals',980,twice,async({page:p,snap})=>{
  await openWithTime(p,'2028-02-28T16:05:00Z');
  await mapConsent(p).check();
  await choice(p,1).check();await choice(p,2).check();
  assert(await batch(p,2).isEnabled());
  const open=button(shared(p),'開啟「'+expiryLabel+'」日曆');
  await open.click();
  const feb=p.getByRole('dialog',{name:'2028 年 2 月',exact:true});
  await button(feb,'下一個月').click();
  const march=p.getByRole('dialog',{name:'2028 年 3 月',exact:true});
  assert.equal(await expiry(p).inputValue(),'');
  await button(march,'下一個月').click();
  const april=p.getByRole('dialog',{name:'2028 年 4 月',exact:true});
  await shown(april);
  assert.equal(await expiry(p).inputValue(),'');
  assert(await batch(p,2).isEnabled());
  await button(april,'上一個月').click();
  await button(march,'選擇 2028-03-02').click();
  assert.equal(await expiry(p).inputValue(),'2028-03-02');
  for(const n of [1,2])assert.equal(await choice(p,n).isChecked(),false);
  assert.equal(await mapConsent(p).isChecked(),false);
  assert(await batch(p,0).isDisabled());
  await shown(text(p,readyMessage));
  await expiry(p).scrollIntoViewIfNeeded();await snap('selected-date-resets-approval');
  await p.reload();
  await shown(heading(p,'QA 批次商品 1'));
  assert.equal(await expiry(p).inputValue(),'2028-03-02');
  assert.equal(await mapConsent(p).isChecked(),false);
  assert.equal(await choice(p,1).isChecked(),false);
  assert.equal(await choice(p,2).isChecked(),false);
  assert(await batch(p,0).isDisabled());
  await expiry(p).scrollIntoViewIfNeeded();await snap('restored-date-without-approval');
});
