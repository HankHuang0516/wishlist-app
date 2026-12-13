import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4415);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-private-review');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const mediaId='22222222-2222-4222-8222-222222222222';
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const photoPath='/api/listing-media/'+mediaId+'/thumbnail';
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
      if (!u.search && path===photoPath && headerFixture(headers)) {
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
const ai={title:'合成 AI 建議名稱',description:'合成外觀描述。',brand:null,category:'home',condition:'USED',
  estimatedPriceLowTwd:100,estimatedPriceHighTwd:600,priceBasis:'僅按合成外觀估算',
  evidence:['合成照片可見底座','合成照片可見燈罩'],uncertainties:['未確認能否點亮'],confidence:0.8,source:'MINIMAX_CODE_VISION'};
const privateDraft=(overrides={},draft=null)=>{
 const form={title:'QA 私人檯燈',description:'QA 已核對外觀。',brand:'QA 合成品牌',category:'home',condition:'USED',price:'420',...overrides};
 return {account:[{status:200,body:{items:[{id:mediaId,sellerDraftVersion:2,aiDraftStatus:draft?'COMPLETED':'SKIPPED',aiDraft:draft,
   sellerDraft:{clientListingId:'33333333-3333-4333-8333-333333333333',form,touched:Object.fromEntries(Object.keys(form).map(k=>[k,true]))}}],nextCursor:null}}],available:true};
};
const review=p=>p.getByRole('checkbox',{name:'我已逐欄確認第 1 件商品的照片、內容及售價',exact:true});
const batch=p=>button(p,'刊登已逐件確認的商品（0）');
const value=(p,n)=>p.getByLabel(n,{exact:true}).inputValue();
async function rejectReview(page,field,error){
 await review(page).click();
 const alert=page.getByRole('alert').filter({hasText:error});
 await shown(alert);
 assert.equal(await field.getAttribute('aria-invalid'),'true');
 assert.equal(await field.getAttribute('aria-describedby'),await alert.getAttribute('id'));
 assert.equal(await field.evaluate(el=>el===document.activeElement),true);
 assert.equal(await review(page).isChecked(),false);
 assert.equal(await batch(page).isDisabled(),true);
}
qa('silent-read-keeps-private-price-apart-from-ai',390,privateDraft({},ai),async({page,snap,record})=>{
 await page.goto(origin+path);
 const card=page.getByRole('article').filter({hasText:'QA 私人檯燈'});
 await shown(heading(card,'QA 私人檯燈'));
 await shown(text(card,'第 1 件 · 私人草稿'));
 await shown(text(card,'AI 已提供建議，請核對商品實況'));
 await shown(text(card,'AI 可能辨識錯誤；下方售價由賣家決定。'));
 assert.match(await card.innerText(),/AI 參考價格：NT\$100–600/);
 assert.equal(await value(card,'商品名稱'),'QA 私人檯燈');
 assert.equal(await value(card,'品牌（選填）'),'QA 合成品牌');
 assert.equal(await card.getByRole('combobox',{name:/^分類/}).inputValue(),'home');
 assert.equal(await card.getByRole('combobox',{name:/^新舊狀態/}).inputValue(),'USED');
 assert.equal(await value(card,'賣家售價（TWD）'),'420');
 assert.equal(await card.getByRole('textbox',{name:/^商品說明/}).inputValue(),'QA 已核對外觀。');
 const picture=card.getByRole('img',{name:'僅本人可見的商品照片',exact:true});
 await shown(picture);
 await picture.evaluate(async el=>{await el.decode();if(el.naturalWidth!==1)throw Error('invalid synthetic image dimensions');});
 assert.equal(record.requests.filter(r=>r.path===photoPath).length,1);
 const details=text(card,'查看 AI 辨識依據與不確定之處');
 const notes=text(card,'待確認：未確認能否點亮');
 assert.equal(await notes.isVisible(),false);
 await details.click();
 await shown(text(card,'合成照片可見底座'));await shown(notes);await snap('private-ai-evidence');
 await details.click();assert.equal(await notes.isVisible(),false);
});
qa('missing-title-focuses-field-without-review-or-submit',390,privateDraft({title:''}),async({page,snap})=>{
 await page.goto(origin+path);
 await shown(heading(page,'等待辨識或手動填寫'));
 await shown(text(page,'私人草稿已儲存'));
 const title=page.getByLabel('商品名稱',{exact:true});
 assert.equal(await title.inputValue(),'');
 await rejectReview(page,title,'請填寫 100 字內的商品名稱。');
 await snap('title-needed');
});
qa('shared-delivery-and-display-choices-do-not-publish',980,privateDraft(),async({page,snap,record})=>{
 await page.goto(origin+path);
 const shared=page.getByRole('region',{name:'共同刊登設定',exact:true});
 await shown(heading(shared,'共同刊登設定'));
 await shown(text(shared,'同一批商品使用以下地點、交付方式與失效日期。可先編輯私人草稿；公開前請逐件核對。修改共同設定後須重新確認各件商品。'));
 const meetup=shared.getByRole('checkbox',{name:'面交',exact:true}),shipping=shared.getByRole('checkbox',{name:'寄送',exact:true}),negotiable=shared.getByRole('checkbox',{name:'可議價',exact:true});
 const consent=shared.getByRole('checkbox',{name:/在地圖顯示商品的大約位置/});
 assert.deepEqual(await Promise.all([meetup,shipping,negotiable,consent].map(x=>x.isChecked())),[true,false,false,false]);
 await shown(text(shared,'不勾選也能刊登。隨時可以在「我的商品」停止顯示；不是你的即時定位。'));
 await shipping.check();await meetup.uncheck();await negotiable.check();
 assert.deepEqual(await Promise.all([meetup,shipping,negotiable,consent].map(x=>x.isChecked())),[false,true,true,false]);
 await snap('preview-only-shared-settings');
 await rejectReview(page,shared.getByRole('combobox',{name:'縣市',exact:true}),'請完成台灣縣市、行政區與有效位置');
 await snap('location-required');
 assert.deepEqual(record.requests.filter(r=>r.method!=='GET'),[]);
});
