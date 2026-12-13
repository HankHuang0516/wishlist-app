import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4416);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-review-invalidation');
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
qa('batch-counter-remains-local-and-resets-on-shared-change',390,once,async({page,snap})=>{
 await openBatch(page);
 const first=choice(page,1),second=choice(page,2);
 assert.equal(await batch(page,0).isDisabled(),true);
 await first.check();assert.equal(await first.isChecked(),true);assert.equal(await second.isChecked(),false);
 assert.equal(await batch(page,1).isEnabled(),true);
 await first.click();await first.click();
 assert.equal(await first.isChecked(),true);
 assert.equal(await second.isChecked(),false);
 assert.equal(await batch(page,1).isEnabled(),true);
 await second.check();assert.equal(await batch(page,2).isEnabled(),true);
 const switcher=shared(page).getByRole('checkbox',{name:'在地圖顯示商品的大約位置（約 2 公里範圍），到這次刊登結束為止（選填）',exact:true});
 assert.equal(await switcher.isChecked(),false);
 await switcher.check();
 assert.equal(await switcher.isChecked(),true);
 assert.deepEqual(await Promise.all([first,second].map(x=>x.isChecked())),[false,false]);
 assert.equal(await batch(page,0).isDisabled(),true);
 await first.check();await second.check();await batch(page,2).scrollIntoViewIfNeeded();await snap('two-locally-reviewed');
 await shared(page).getByRole('checkbox',{name:'寄送',exact:true}).check();
 assert.equal(await switcher.isChecked(),false);
 assert.deepEqual(await Promise.all([first,second].map(x=>x.isChecked())),[false,false]);
 assert.equal(await batch(page,0).isDisabled(),true);
 const guard=page.getByText('僅送出已逐件核對的商品；任何一件失敗或結果待確認時，後續商品會停止送出。',{exact:true});
 await shown(guard);
 await guard.scrollIntoViewIfNeeded();await snap('counter-reset');
});
qa('gift-price-lock-and-return-to-explicit-price',390,once,async({page,snap})=>{
 await openBatch(page);
 const card=page.getByRole('article').filter({hasText:'QA 批次商品 1'});
 const other=page.getByRole('article').filter({hasText:'QA 批次商品 2'});
 const condition=card.getByRole('combobox',{name:/^新舊狀態/});
 await choice(page,1).check();await choice(page,2).check();
 await condition.selectOption('GIFT');
 assert.equal(await choice(page,1).isChecked(),false);
 assert.equal(await choice(page,2).isChecked(),true);
 assert.equal(await batch(page,1).isEnabled(),true);
 const gift=card.getByRole('textbox',{name:'賣家售價',exact:true});
 assert.equal(await gift.inputValue(),'免費贈送');
 assert.equal(await gift.getAttribute('aria-readonly'),'true');
 assert.equal(await gift.evaluate(el=>el.readOnly),true);
 await shown(card.getByText('選了贈物就是免費送；要收錢請把新舊狀態改回二手或全新。',{exact:true}));
 assert.equal(await other.getByLabel('賣家售價（TWD）',{exact:true}).inputValue(),'880');
 await gift.scrollIntoViewIfNeeded();await snap('free-price-locked');
 await condition.selectOption('NEW');
 const price=card.getByRole('textbox',{name:'賣家售價（TWD）',exact:true});
 assert.equal(await price.inputValue(),'');
 assert.equal(await price.isEditable(),true);
 assert.equal(await condition.inputValue(),'NEW');
 assert.equal(await price.getAttribute('placeholder'),'請填寫或確認售價');
 await choice(page,1).click();
 const priceWarning=card.getByRole('alert').filter({hasText:'請填寫有效售價；贈送請填 0，最多兩位小數。'});
 await shown(priceWarning);
 assert.equal(await price.getAttribute('aria-describedby'),await priceWarning.getAttribute('id'));
 assert.equal(await price.evaluate(el=>el===document.activeElement),true);
 assert.equal(await choice(page,1).isChecked(),false);
 assert.equal(await choice(page,2).isChecked(),true);
 await price.scrollIntoViewIfNeeded();await snap('paid-price-must-be-reentered');
});
qa('missing-delivery-focuses-control-and-reload-clears-checks',980,twice,async({page,snap})=>{
 await openBatch(page,false);
 const first=choice(page,1);
 const meetup=shared(page).getByRole('checkbox',{name:'面交',exact:true}),shipping=shared(page).getByRole('checkbox',{name:'寄送',exact:true});
 await first.click();
 const warning=page.getByRole('alert').filter({hasText:'請選擇至少一種交付方式'});
 await shown(warning);
 assert.equal(await meetup.getAttribute('aria-describedby'),await warning.getAttribute('id'));
 assert.equal(await meetup.evaluate(el=>el===document.activeElement),true);
 assert.equal(await first.isChecked(),false);
 assert.equal(await batch(page,0).isDisabled(),true);
 await snap('delivery-required');
 await shipping.check();
 await first.check();
 assert.equal(await batch(page,1).isEnabled(),true);
 await shown(page.getByText('本機文字與共同設定已保存於此瀏覽器；私人草稿是否已送到後台，請看各件的儲存狀態。',{exact:true}));
 await page.reload();
 await shown(heading(page,'QA 批次商品 1'));
 assert.equal(await shipping.isChecked(),true);
 assert.equal(await first.isChecked(),false);
 assert.equal(await batch(page,0).isDisabled(),true);
 const manage=page.getByRole('link',{name:'前往我的商品查看與管理',exact:true});
 await shown(manage);assert.equal(await manage.getAttribute('href'),'/my-listings');
 await batch(page,0).scrollIntoViewIfNeeded();await snap('restored-without-confirmation');
});
