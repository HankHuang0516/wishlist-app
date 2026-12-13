import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4417);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-draft-pages');
const ts = '2026-12-12T00:00:00.000Z';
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
const draft=n=>({id:mediaId(n),sellerDraftVersion:1,aiDraftStatus:'SKIPPED',aiDraft:null,sellerDraft:{
 clientListingId:'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),
 form:{title:'QA 已有私人草稿 '+n,description:'合成草稿，不刊登。',brand:'',category:'home',condition:'USED',price:'420'},touched:{}}});
const rows=(start,end)=>Array.from({length:end-start+1},(_,i)=>draft(start+i));
const reply=(items,nextCursor=null,cursor=null)=>({status:200,cursor,body:{items,nextCursor}});
const title=n=>'QA 已有私人草稿 '+n;
const privateRegion=p=>p.getByRole('region',{name:'私人商品草稿',exact:true});
const countArticles=p=>privateRegion(p).getByRole('article').count();
const banner=(p,n)=>p.getByRole('status').filter({hasText:'目前有 '+n+' 件私人草稿；請先確認刊登或移除部分照片，再新增商品。'});
const accountCalls=r=>r.requests.filter(x=>x.path===accountPath);
const first=reply(rows(1,30),mediaId(30));
const last=reply(rows(31,31),null,mediaId(30));
qa('eleven-open-slots-to-twelve-disables-only-capture',390,{account:[reply(rows(1,11)),reply(rows(1,12))]},async({page,snap})=>{
 await page.goto(origin+path);
 await shown(heading(page,title(11)));
 await camera(page).and(page.locator(':enabled')).waitFor({state:'visible'});
 assert.equal(await gallery(page).isEnabled(),true);
 assert.equal(await countArticles(page),11);
 assert.equal(await banner(page,11).count(),0);
 await page.reload();
 await shown(heading(page,title(12)));
 await shown(banner(page,12));
 assert.equal(await countArticles(page),12);
 assert.equal(await camera(page).isDisabled(),true);
 assert.equal(await gallery(page).isDisabled(),true);
 await shown(text(page,'拍一件'));
 await shown(text(page,'批次選照片'));
 const manual=page.getByRole('link',{name:'手動填寫／儲存商品草稿',exact:true});
 await shown(manual);assert.equal(await manual.getAttribute('href'),'/sell/manual');
 const remove=button(privateRegion(page),'刪除第 1 件私人照片');
 await shown(remove);assert.equal(await remove.isEnabled(),true);
 await shown(text(remove,'刪除'));
 await snap('twelve-capacity');
});
qa('retained-old-drafts-beyond-cap-are-recovered-across-pages',980,{account:[first,last]},async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(heading(page,title(31)));await shown(heading(page,title(1)));
 await shown(banner(page,31));
 assert.equal(await countArticles(page),31);
 assert.equal(await camera(page).isDisabled(),true);assert.equal(await gallery(page).isDisabled(),true);
 assert.deepEqual(accountCalls(record).map(x=>x.query),[{purpose:'BATCH_ITEM'},{purpose:'BATCH_ITEM',cursor:mediaId(30)}]);
 await shown(text(page,'一次上傳多張商品照，先存成私人草稿；AI 開放時會逐件產生商品資訊與參考價。請確認真實狀況及售價後才公開刊登。'));
 await snap('thirty-one-capacity');
});
let release;
const delayed=new Promise(resolve=>{release=resolve;});
qa('failed-second-page-does-not-pretend-first-page-is-complete',390,{account:[first,{status:503,cursor:mediaId(30),wait:delayed},first,last]},async({page,snap,record})=>{
 try {
  await page.goto(origin+path);
  await shown(text(page,'正在恢復私人草稿…'));
  await page.waitForFunction(()=>document.querySelector('input[aria-label="拍一件商品"]')?.disabled);
  assert.equal(await gallery(page).isDisabled(),true);
  assert.equal(await countArticles(page),0);
  assert.equal(await text(page,emptyCopy).count(),0);
  await snap('second-page-loading');
 } finally {release();}
 const unknown=page.getByRole('status').filter({hasText:/恢復仍待確認：.*不會自動重新刊登。/});
 await shown(unknown);
 assert.equal(await countArticles(page),0);
 assert.equal(await text(page,emptyCopy).count(),0);
 assert.equal(await gallery(page).isDisabled(),true);
 await snap('second-page-unconfirmed');
 await page.reload();await shown(heading(page,title(31)));await shown(heading(page,title(1)));
 assert.equal(await unknown.count(),0);
 assert.equal(await countArticles(page),31);
 assert.deepEqual(accountCalls(record).map(x=>x.status),[200,503,200,200]);
});
