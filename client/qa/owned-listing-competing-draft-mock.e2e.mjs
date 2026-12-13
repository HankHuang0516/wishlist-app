import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4525);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'owned-listing-competing-draft');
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
      if (path==='/src/lib/libertyZhHantStyle.ts')return route.fulfill({contentType:'application/javascript',body:'export const libertyZhHantStyle={version:8,sources:{},layers:[]};'});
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

async function journal(page,seed=false){
 return page.evaluate(async ({seed,api,body,item,action})=>{
  const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const {managementJournal}=await import('/src/lib/listingManagementWeb.ts');
  const key=await pendingRequestKey(api,71,'listing-management');
  if(seed)await privatePendingStore.save(key,await managementJournal(body,item,action));
  return privatePendingStore.get(key);
 },{seed,api:origin+'/api',body,item:{...row,price:Number(row.price)},action});
}
async function open(page,reply){
 await page.goto(origin+'/__qa-listing-local');
 const raw=await journal(page,true);
 reply.body.receipt.requestHash=JSON.parse(raw).requestHash;
 await draft(page,'合成另一份本機草稿');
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

const conflictText='本機草稿與原操作不同；請比較後選擇，兩份紀錄目前都保留。';
const replayNote='已保留您的修改；尚未送出。請逐欄比較後明確儲存，會使用最新版本與新操作識別碼。';
const compare=page=>page.getByRole('region',{name:'原操作修改與另一份本機草稿比較',exact:true});
const replace=page=>button(compare(page),'保留原操作修改，取代這份本機草稿');

function draft(page,title=null){
 return page.evaluate(async ({title,api,id,current})=>{
  const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const {serializeListingEditDraft,listingFields}=await import('/src/lib/listingEditDraft.ts');
  const key=await pendingRequestKey(api,71,'listing-edit.'+id);
  const before=await privatePendingStore.get(key);
  if(title===null)return before;
  const base=listingFields(current);
  const after=serializeListingEditDraft(id,current.version,base,{title,description:'合成本機草稿說明',price:'999'});
  await privatePendingStore.replaceDraft(key,before,after);
  return after;
 },{title,api:origin+'/api',id,current});
}
async function preview(page){
 await verifyCurrent(page);
 await button(box(page),'保留我的修改，以最新版本重新編輯').click();
 await shown(compare(page));await shown(plain(page,conflictText));
 await shown(heading(compare(page),'另一份已保存的本機草稿'));
 await shown(plain(compare(page),'取代只會保存上方的原操作修改為本機草稿，不會更新後台商品。草稿再次變動時會停止，需重新比較。'));
}
function testConflict(name,width,run){
 const response=receipt('CONFLICT');
 qa(name,width,ctx(response,currentRead),async({page,snap,record})=>{
  const original=await open(page,response),other=await draft(page);
  await preview(page);await shown(plain(compare(page),'商品名稱：合成另一份本機草稿'));
  await run({page,snap,record,original,other});
 });
}

testConflict('dismiss-comparison-retains-original-operation-and-other-draft',390,async({page,snap,original,other})=>{
 await screenshotAt(heading(compare(page),'另一份已保存的本機草稿'),snap,'compare-without-changes');
 await button(compare(page),'先保留兩份紀錄').click();
 await compare(page).waitFor({state:'hidden'});
 await shown(box(page));
 assert.equal(await journal(page),original);
 assert.equal(await draft(page),other);
 assert.equal(await page.getByLabel('商品名稱',{exact:true}).count(),0);
});

testConflict('newer-draft-written-during-preview-requires-another-comparison',980,async({page,snap,original})=>{
 const newer=await draft(page,'合成另一分頁剛改的草稿');
 await replace(page).click();
 await shown(plain(compare(page),'商品名稱：合成另一分頁剛改的草稿'));
 assert.equal(await draft(page),newer);
 assert.equal(await journal(page),original);
 assert.equal(await plain(page,replayNote).count(),0);
 await screenshotAt(heading(compare(page),'另一份已保存的本機草稿'),snap,'newer-draft-compared-again');
});

testConflict('explicit-replacement-rebases-edit-only-in-browser',980,async({page,snap,other})=>{
 await replace(page).click();
 await shown(plain(page,replayNote));
 await box(page).waitFor({state:'hidden'});
 assert.equal(await journal(page),null);
 const after=JSON.parse(await draft(page));
 assert.notEqual(after.revision,JSON.parse(other).revision);
 assert.equal(after.baseVersion,current.version);
 assert.equal(after.baseFields.title,current.title);
 assert.deepEqual(after.fields,{title:body.changes.title,description:body.changes.description,price:'850'});
 const name=page.getByLabel('商品名稱',{exact:true});
 await shown(name);assert.equal(await name.inputValue(),body.changes.title);
 assert.equal(await page.getByLabel('商品說明',{exact:true}).inputValue(),body.changes.description);
 assert.equal(await page.getByLabel('售價（NT$，0 代表免費贈送）',{exact:true}).inputValue(),'850');
 await screenshotAt(name,snap,'rebased-local-edit-not-sent');
});
