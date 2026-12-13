import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4508);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'manual-step-one-occlusion');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell/manual';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-media/unused';
const id='11111111-1111-4111-8111-111111111111';
const listingId='22222222-2222-4222-8222-222222222222';
const receiptPath='/api/listings/creation-receipts/'+id;
const form={clientListingId:id,title:'合成原商品草稿',condition:'USED',category:'other',currency:'TWD',publish:false,consentToMap:false,mediaIds:[],deliveryMethods:[],negotiable:false};
const listing={id:listingId,ownerUserId:71,owner:{id:71,name:'合成帳號'},version:1,title:form.title,description:null,brand:null,condition:'USED',category:'other',price:null,currency:'TWD',deliveryMethods:[],negotiable:false,status:'DRAFT',createdAt:ts,updatedAt:ts,publishedAt:null,lastVerifiedAt:null,expiresAt:null,expiryMode:'DEFAULT_30_DAYS',location:null,media:[]};
const empty={path:accountPath,status:200,body:{items:[],nextCursor:null}};
const absent={path:receiptPath,status:404};
const found={path:receiptPath,status:200,listing};
const removed={path:receiptPath,status:200,listing:null};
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
      if (path==='/__qa_manual_seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local synthetic fixture</title>'});
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      // Keep the real form and MapLibre, but give the map an entirely local, empty style.
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (((path===accountPath && u.search==='?purpose=MANUAL_PHOTO') || (path===receiptPath && !u.search)) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || reply.path!==path) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:path===receiptPath&&reply.status===200?{receipt:{clientListingId:id,requestHash,state:"CREATED",listingId,createdAt:ts},listing:reply.listing}:reply.body||{}});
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
    return {page,context,snap,record,setHash:hash=>{requestHash=hash;}};
}
const headerFixture=headers=>headers.authorization==='Bearer '+fixtureAuth;
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.filter(x=>x.path===accountPath||x.path===receiptPath).map(x=>x.status);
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
    await page.goto(origin+path,{timeout:90000});await ready(page);clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record,setHash}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record,setHash});
      assert.deepEqual(record.requests.filter(r=>r.path===accountPath||r.path===receiptPath).map(r=>[r.path,r.status]),responses.account.map(r=>[r.path,r.status]));
      clean(record);
      record.result=record.layout?.result??'OBSERVATION';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const plain=(p,t)=>p.getByText(t,{exact:true});
const ready=async p=>{
 await shown(heading(p,'先存草稿，準備好再刊登'));
 await button(p,'下一步：交易與地點').and(p.locator(':enabled')).waitFor({state:'visible'});
};
const original=p=>p.getByRole('region',{name:'原商品操作結果',exact:true});
const group=p=>p.getByRole('group',{name:'商品資料',exact:true});
const acknowledge=p=>button(original(p),'已讀結果，開始下一件');
async function seed(page,setHash){
 await page.goto(origin+'/__qa_manual_seed');
 setHash(await page.evaluate(async ({form,api})=>{
   const {draftListingCreationJournal}=await import('/src/lib/listingCreationWeb.ts');
   const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const raw=await draftListingCreationJournal(JSON.stringify(form));
   const key=await pendingRequestKey(api,71,'listing-manual-create');
   await privatePendingStore.save(key,raw);
   if(await privatePendingStore.get(key)!==raw)throw Error('synthetic journal not retained');
   return JSON.parse(raw).requestHash;
 },{form,api:origin+'/api'}));
 await page.goto(origin+path);
 await shown(original(page));
}
async function verifyLocked(page){
 const input=group(page).getByRole('textbox',{name:'商品名稱',exact:true});
 await shown(input);
 assert.equal(await input.inputValue(),form.title);
 assert.equal(await input.isDisabled(),true);
}
async function measure(page){
 return page.evaluate(()=>{
   const labels=['商品名稱','品牌（選填）','分類'];
   const fieldset=[...document.querySelectorAll('fieldset')].find(el=>el.querySelector('legend')?.textContent==='商品資料');
   const bar=[...fieldset.querySelectorAll('button')].find(el=>el.textContent==='儲存商品草稿（不公開）')?.parentElement;
   if(!bar||getComputedStyle(bar).position!=='sticky')throw Error('action bar not found');
   const geometry=r=>Object.fromEntries(['left','top','right','bottom'].map(k=>[k,Math.round(r[k]*100)/100]));
   const read=(bounds,owner)=>{
     const points=[];
     for(const yFactor of [.15,.5,.85])for(const xFactor of [.15,.5,.85]){
       const x=bounds.left+bounds.width*xFactor,y=bounds.top+bounds.height*yFactor;
       const visible=x>=0&&x<innerWidth&&y>=0&&y<innerHeight;
       const hit=visible?document.elementFromPoint(x,y):null;
       points.push({x:Math.round(x),y:Math.round(y),center:xFactor===.5&&yFactor===.5,
          hit:!visible?'OUTSIDE_VIEWPORT':bar.contains(hit)?'ACTION_BAR':owner.contains(hit)?'FIELD':'OTHER',
          tag:hit?.tagName??null});
     }
     return {bounds:geometry(bounds),points,covered:points.filter(p=>p.hit==='ACTION_BAR').length,visible:points.filter(p=>p.hit!=='OUTSIDE_VIEWPORT').length};
   };
   const fields=labels.map(name=>{
     const label=[...fieldset.querySelectorAll('label')].find(el=>[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()===name));
     const control=label?.querySelector('input,select');
     if(!control)throw Error('missing field '+name);
     const range=document.createRange();range.selectNodeContents([...label.childNodes].find(n=>n.nodeType===3&&n.textContent.trim()===name));
     return {name,control:read(control.getBoundingClientRect(),control),label:read(range.getBoundingClientRect(),label)};
   });
   return {viewport:[innerWidth,innerHeight],scrollY,actionBar:geometry(bar.getBoundingClientRect()),fields};
 });
}
qa('desktop-step-one-action-bar-hit-points-after-draft-read',980,{account:[found,empty]},async({page,snap,setHash,record})=>{
 await seed(page,setHash);
 const panel=original(page);
 await shown(heading(panel,'商品草稿已儲存，尚未公開'));
 await verifyLocked(page);
 await panel.scrollIntoViewIfNeeded(); // same position as #508; no target scrolling yet
 await snap('original-receipt-position');
 const originalPosition=await measure(page);
 const centered=[];
 for(const [role,name,tag] of [['textbox','商品名稱','title'],['textbox','品牌（選填）','brand'],['combobox','分類','category']]){
   const field=group(page).getByRole(role,{name,exact:true});
   await field.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   await snap(tag+'-centered');
   centered.push({target:name,...await measure(page)});
 }
 const readings=[originalPosition,...centered];
 const covered=readings.some(state=>state.fields.some(({label,control})=>label.covered>0||control.covered>0));
 for(const label of ['商品名稱','品牌（選填）','分類']){
   assert(readings.some(state=>state.fields.find(f=>f.name===label).control.visible>0),'field must be sampled in viewport: '+label);
 }
 record.layout={result:covered?'FINDING':'OBSERVATION',originalPosition,centered};
});
