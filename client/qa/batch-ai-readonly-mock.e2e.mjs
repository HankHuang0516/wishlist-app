import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4428);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-ai-readonly');
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const mediaId=n=>'44444444-4444-4444-8444-'+String(n).padStart(12,'0');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const photoPaths=new Set(Array.from({length:31},(_,i)=>'/api/listing-media/'+mediaId(i+1)+'/thumbnail'));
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
    const polls=[...(responses.polls || [])];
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
      if (path===accountPath && u.searchParams.get('purpose')==='BATCH_ITEM' && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search!=='?purpose=BATCH_ITEM'+(reply.cursor?'&cursor='+reply.cursor:'')) {record.unexpected.push('unexpected page cursor');return route.abort();}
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
      if (!u.search && path==='/api/listing-media/'+mediaId(1)+'/ai-draft' && headerFixture(headers)) {
        const reply=polls.shift();
        if (!reply) {record.unexpected.push('unexpected AI status poll');return route.abort();}
        entry.status=reply.status;
        if (reply.wait) await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body || {}});
      }
      if (!u.search && path==='/api/marketing/availability' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{available:false}});
      }
      if (u.search==='?sourceMediaId='+mediaId && path==='/api/marketing/jobs' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{job:null}});
      }
      if (!u.search && path==='/api/ai/status' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{wishPhoto:null,listingPhoto:responses.notice??null,marketing:null}});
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
const draft=n=>({id:mediaId(n),sellerDraftVersion:1,aiDraftStatus:'SKIPPED',aiDraft:null,sellerDraft:{
 clientListingId:'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),
 form:{title:'QA 已有私人草稿 '+n,description:'合成草稿，不刊登。',brand:'',category:'home',condition:'USED',price:'420'},touched:{}}});
const reply=(items,nextCursor=null,cursor=null)=>({status:200,cursor,body:{items,nextCursor}});
const title=n=>'QA 已有私人草稿 '+n;
const privateRegion=p=>p.getByRole('region',{name:'私人商品草稿',exact:true});
const cards=p=>privateRegion(p).getByRole('article');
const aiPoll=r=>r.requests.filter(x=>x.path.endsWith('/ai-draft'));
const failed=(n,attempts)=>({...draft(n),aiDraftStatus:'FAILED',aiDraftAttempts:attempts});
const label=(p,t)=>p.getByLabel(t,{exact:true});
const namedCard=(p,n)=>cards(p).filter({has:heading(p,title(n))});
qa('unavailable-ai-leaves-private-manual-fields-and-photo-entries',390,{
 account:[reply([draft(1)])],available:false,
},async({page,snap,record})=>{
 await page.goto(origin+path);
 const card=cards(page).first();
 await shown(heading(card,title(1)));
 await shown(page.getByRole('status').filter({hasText:'此帳號的 AI 辨識尚未開放。照片仍可私密上傳、手動填寫並刊登；不會進入 AI 隊列。'}));
 await shown(text(card,'可手動填寫私人草稿'));
 await shown(text(card,'第 1 件 · 私人草稿'));
 assert.equal(await button(card,'AI 辨識').count(),0);
 assert.equal(await button(card,'重新辨識').count(),0);
 for (const [field,val] of [['商品名稱',title(1)],['品牌（選填）',''],['分類','home'],['新舊狀態','USED']]) {
   const entry=['分類','新舊狀態'].includes(field) ?
     card.locator('label').filter({hasText:new RegExp('^'+field)}).locator('select') : label(card,field);
   await shown(entry);
   assert.equal(await entry.inputValue(),val);
   assert.equal(await entry.isEditable(),true);
   assert.equal(await entry.evaluate(e=>e.labels[0].firstChild.textContent.trim()),field);
 }
 assert.equal(await camera(page).isEnabled(),true);
 assert.equal(await gallery(page).isEnabled(),true);
 assert.equal(await camera(page).getAttribute('capture'),'environment');
 assert.equal(await gallery(page).getAttribute('multiple'),'');
 const manual=page.getByRole('link',{name:'手動填寫／儲存商品草稿',exact:true});
 await shown(manual);assert.equal(await manual.getAttribute('href'),'/sell/manual');
 await snap('manual-when-ai-unavailable');
 assert.deepEqual(aiPoll(record),[]);
});
qa('failed-ai-retry-button-disappears-only-at-the-attempt-limit',980,{
 account:[reply([failed(1,2),failed(2,3),draft(3)])],available:true,
},async({page,snap,record})=>{
 await page.goto(origin+path);
 const [retry,limit,unused]=[1,2,3].map(n=>namedCard(page,n));
 await shown(text(retry,'AI 沒有完成，可以重新辨識或自己填寫'));
 const retryButton=button(retry,'重新辨識');
 await shown(retryButton);await retryButton.focus();
 assert.equal(await retryButton.evaluate(e=>document.activeElement===e),true);
 assert.equal(await retryButton.isEnabled(),true);
 await shown(text(limit,'AI 辨識 3 次都沒有成功，請自己填寫商品資料'));
 assert.equal(await button(limit,'重新辨識').count(),0);
 assert.equal(await label(limit,'商品名稱').isEditable(),true);
 assert.equal(await label(limit,'商品名稱').inputValue(),title(2));
 await shown(text(unused,'可請 AI 辨識'));
 await shown(button(unused,'AI 辨識'));
 assert.equal(await button(unused,'AI 辨識').isEnabled(),true);
 await snap('retry-available-second-attempt');
 await snapAfterScroll(limit,'limit-keeps-manual-entry',snap);
 assert.deepEqual(aiPoll(record),[]);
});
async function snapAfterScroll(locator,tag,snap){
 await locator.scrollIntoViewIfNeeded();await snap(tag);
}
let release;
const hold=new Promise(resolve=>{release=resolve;});
qa('queued-photo-read-recovers-from-503-without-starting-another-job',390,{
 account:[reply([{...draft(1),aiDraftStatus:'PENDING'}])],available:true,
 notice:{state:'PAUSED',since:null,until:null,cause:'RATE_LIMIT'},
 polls:[
   {status:503,wait:hold},
   {status:200,body:{mediaId:mediaId(1),status:'PENDING',draft:null,queue:{state:'WAITING',ahead:2,etaSeconds:90,since:null}}},
   {status:200,body:{mediaId:mediaId(1),status:'FAILED',draft:null,retryLimitReached:true}},
 ],
},async({page,snap,record})=>{
 const card=cards(page).first();
 try{
   await page.goto(origin+path);
   await shown(text(card,'AI 排隊中'));
   await shown(page.getByRole('alert').filter({hasText:'AI 辨識滿載（AI 服務忙線），恢復時間還不確定。照片可以先拍先存，恢復後會自動接著辨識，不會多算辨識次數。'}));
   assert.equal(await button(card,'重新辨識').count(),0);
   if(!aiPoll(record).length) await page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/ai-draft'));
 }finally{release();}
 const queued=text(card,'AI 排隊中，前面還有 2 張照片，預計約 2 分鐘完成');
 await shown(queued);
 assert.equal(await button(card,'AI 辨識').count(),0);
 assert.equal(await label(card,'商品名稱').inputValue(),title(1));
 await snapAfterScroll(queued,'queue-count-and-estimate',snap);
 const manual=text(card,'AI 辨識 3 次都沒有成功，請自己填寫商品資料');
 await shown(manual);
 assert.equal(await button(card,'重新辨識').count(),0);
 assert.equal(await label(card,'商品名稱').inputValue(),title(1));
 assert.equal(await label(card,'商品名稱').isEditable(),true);
 await snapAfterScroll(manual,'read-result-keeps-draft',snap);
 assert.deepEqual(aiPoll(record).map(r=>[r.method,r.status]),[['GET',503],['GET',200],['GET',200]]);
});
