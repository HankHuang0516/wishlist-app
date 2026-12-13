import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4523);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'owned-listing-receipt-comparison');
const ts = '2026-12-12T00:00:00.000Z';
const path='/my-listings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listings/mine';
const id='10000000-0000-4000-8000-000000000001';
const row={id,ownerUserId:71,owner:{id:71},version:1,title:'合成桌燈',description:'合成商品說明',status:'ACTIVE',condition:'USED',category:null,createdAt:ts,publishedAt:ts,expiresAt:'2099-01-01T00:00:00.000Z',currency:'TWD',price:'1250',media:[],location:null};
const paged={status:200,body:{items:[row],nextCursor:id}};
const good={account:[paged]};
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg';
      await page.evaluate(async()=>{
        for(const a of document.querySelectorAll('a[href^="mailto:" i]')){
          a.textContent='Email redacted';for(const attr of ['href','title','aria-label'])a.removeAttribute(attr);
        }
        for(const field of document.querySelectorAll('input[type=email],#profile-email')){
          field.value='';field.removeAttribute('placeholder');
        }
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
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account],ops=[...(responses.ops??[])];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if(path==='/__qa-listing-local')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local listing fixture</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && (u.search==='?limit=50'||u.search==='?limit=50&cursor='+id)) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && [receiptPath,detailPath].includes(path) && headerFixture(headers)) {
        const item=ops.shift();
        if(!item||item.path!==path){record.unexpected.push('unexpected operation read '+path);return route.abort();}
        entry.status=item.status;return route.fulfill({status:item.status,json:item.body??{error:'合成讀取失敗'}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (path==='/api/product-interest' && u.searchParams.size===1 && u.searchParams.get('keys')==='listing:'+row.id) {
        entry.status=200;return route.fulfill({json:{items:[]}});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的商品'));await shown(page.getByText('NT$ 1,250',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(r=>[receiptPath,detailPath].includes(r.path)).map(r=>[r.path,r.status]),responses.ops.map(r=>[r.path,r.status]));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const action='44444444-4444-4444-8444-444444444444';
const receiptPath='/api/listings/management-operations/'+action;
const detailPath='/api/listings/'+id;
const body={kind:'EDIT',listingId:id,expectedVersion:1,changes:{title:'合成原操作新名稱',description:'合成原操作說明',price:850}};
const current={...row,title:'合成後台較新名稱',description:'合成後台最新說明',price:'975',version:4};
const currentRead={path:detailPath,status:200,body:current};
const ctx=(...ops)=>({...good,ops});
const receipt=state=>({path:receiptPath,status:200,body:{receipt:{
 clientActionId:action,listingId:id,kind:body.kind,expectedVersion:1,requestHash:null,state,
 reason:state==='CONFLICT'?'LISTING_CONFLICT':null,appliedVersion:state==='APPLIED'?2:null,createdAt:ts
}}});
const box=page=>page.getByRole('region',{name:'原商品操作與最新資料比較',exact:true});
const plain=(area,t)=>area.getByText(t,{exact:true});
const headingText='後台最新商品資料（只讀）';
const fresh=page=>heading(box(page),headingText).locator('..');
const saved=page=>heading(box(page),'您的原操作內容（已保存）').locator('..');
const applied='原商品操作已確認完成；不會再次套用。';
const unavailable='原操作回執已確認，但目前商品資料仍無法安全核對；紀錄已保留，請只查詢最新狀態。';

async function journal(page,seed=false){
 return page.evaluate(async ({seed,api,body,item,action})=>{
  const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const {managementJournal}=await import('/src/lib/listingManagementWeb.ts');
  const key=await pendingRequestKey(api,71,'listing-management');
  if(seed)await privatePendingStore.save(key,await managementJournal(body,item,action));
  return privatePendingStore.get(key);
 },{seed,api:origin+'/api',body,item:{...row,price:Number(row.price)},action});
}
async function open(page,record){
 await page.goto(origin+'/__qa-listing-local');
 const raw=await journal(page,true);
 for(const reply of record._ops??[])reply.body.receipt.requestHash=JSON.parse(raw).requestHash;
 await page.goto(origin+path);
 await shown(box(page));
 return raw;
}
async function screenshotAt(point,snap,tag){
 await point.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await snap(tag);
}
async function verifyCurrent(page){
 await shown(plain(fresh(page),'商品名稱：'+current.title));
 await shown(plain(fresh(page),'商品說明：'+current.description));
 await shown(plain(fresh(page),'售價（NT$）：975'));
 await shown(plain(saved(page),'商品名稱：'+body.changes.title));
 await shown(plain(saved(page),'商品說明：'+body.changes.description));
 await shown(plain(saved(page),'售價（NT$）：850'));
}
const newContext=ops=>ctx(...ops);

{
 const first=receipt('APPLIED'), second=receipt('APPLIED');
 const ops=[first,{path:detailPath,status:503},second,currentRead];
 qa('confirmed-operation-remains-distinct-from-temporary-current-read-failure',390,newContext(ops),async({page,snap,record})=>{
  const raw=await open(page,{_ops:[first,second]});
  await shown(plain(page,applied));
  const issue=plain(page,unavailable);
  await shown(issue);
  await shown(plain(fresh(page),'尚未核對；不會用目前卡片推定原操作成功。'));
  assert.equal(await journal(page),raw);
  await screenshotAt(issue,snap,'receipt-confirmed-current-not-confirmed');
  await button(box(page),'只查核原操作回執與最新商品').click();
  await verifyCurrent(page);
  await issue.waitFor({state:'hidden'});
  await shown(plain(fresh(page),'版本：4 · 原操作完成後又有更新'));
  assert.equal(await journal(page),raw);
  await screenshotAt(fresh(page),snap,'later-web-version');
 });
}

{
 const first=receipt('CONFLICT');
 qa('conflict-compares-original-and-backend-without-starting-another-edit',980,newContext([first,currentRead]),async({page,snap})=>{
  const raw=await open(page,{_ops:[first]});
  const notice=plain(page,'原商品操作未套用；請比較最新資料與您的修改。');
  await shown(notice);await verifyCurrent(page);
  await shown(box(page).getByText(/原版本 1 · 未套用，資料有衝突或不符合規則/));
  await shown(button(box(page),'保留我的修改，以最新版本重新編輯'));
  assert.equal(await journal(page),raw);
  await screenshotAt(heading(box(page),headingText),snap,'read-only-version-comparison');
 });
}

{
 const first=receipt('ABANDONED');
 qa('cancelled-receipt-clears-only-existing-local-marker-when-acknowledged',980,newContext([first,currentRead]),async({page,snap})=>{
  const raw=await open(page,{_ops:[first]});
  const note=plain(page,'原商品操作已取消；此識別碼不會再套用。');
  await shown(note);await verifyCurrent(page);
  assert.equal(await journal(page),raw);
  assert.equal(await button(box(page),'明確重試同一原操作').count(),0);
  await screenshotAt(heading(box(page),headingText),snap,'cancelled-identifier');
  await button(box(page),'已讀結果，清理本機紀錄').click();
  await box(page).waitFor({state:'hidden'});
  await shown(plain(page,'已讀原操作結果並清理此份本機紀錄；沒有重送。'));
  assert.equal(await journal(page),null);
  await shown(heading(page,current.title));
 });
}
