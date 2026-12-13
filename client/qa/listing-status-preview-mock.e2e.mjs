import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4201);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-status-preview');
const ts = '2026-12-12T00:00:00.000Z';
const path='/my-listings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listings/mine';
const id='10000000-0000-4000-8000-000000000001';
const row={id,ownerUserId:71,owner:{id:71},version:1,title:'合成桌燈',description:'合成商品說明',status:'ACTIVE',condition:'USED',category:null,createdAt:ts,publishedAt:ts,expiresAt:'2099-01-01T00:00:00.000Z',currency:'TWD',price:'1250',media:[],location:null};
const sold={...row,id:id.slice(0,-1)+'2',title:'合成收納箱',status:'SOLD'};
const paged={status:200,body:{items:[row],nextCursor:id}};
const done={status:200,body:{items:[sold],nextCursor:null}};
const empty={status:200,body:{items:[],nextCursor:null}};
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
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && (u.search==='?limit=50'||u.search==='?limit=50&cursor='+id)) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (path==='/api/product-interest' && u.searchParams.size===1 && [row,sold].some(item=>u.searchParams.get('keys')==='listing:'+item.id)) {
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
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const plain=(page,text)=>page.getByText(text,{exact:true});
const reserve='標記保留', release='恢復在售', sell='標記售出', remove='移除商品';
const card=p=>p.getByRole('article',{name:row.title,exact:true});
const menu=p=>card(p).locator('summary[aria-label="更多操作"]');
const panel=p=>p.getByRole('dialog',{name:'確認商品狀態',exact:true});
const tab=(p,name)=>p.getByRole('tab',{name,exact:true});
const confirmLabel='確認這次狀態變更';
const withStatus=(status)=>({account:[{status:200,body:{
  items:[{...row,status}],nextCursor:null
}}]});
const confirmation=(action)=>'確認'+action+'「'+row.title+'」？';
async function openCard(page,kind) {
  await page.goto(origin+path);
  if(kind) await tab(page,kind).click();
  await shown(heading(page,row.title));
  await menu(page).click();
}
async function openPreview(page,action) {
  const from=button(card(page),action);
  await from.click();
  const preview=panel(page);
  await shown(preview);
  assert.equal(await preview.getAttribute('aria-modal'),'true');
  await shown(button(preview,confirmLabel));
  return {preview,from};
}
qa('reserve-and-sold-previews-leave-active-listing',390,good,async({page,snap,record})=>{
  await openCard(page);
  await shown(plain(page,'本頁「在售」已載入 1 件；全部狀態共已載入 1 件，還有更多。'));
  assert.equal(await button(card(page),release).count(),0);
  await page.evaluate(()=>{
    const describe=el=>el&&({tag:el.tagName,role:el.getAttribute('role'),label:el===document.body?null:el.getAttribute('aria-label')??el.textContent.trim().slice(0,60)});
    window.qaFocusTrace=[];
    for(const name of ['pointerdown','click','focusin','focusout','keydown']) document.addEventListener(name,e=>{
      window.qaFocusTrace.push({event:e.type,key:e.key??null,target:describe(e.target),active:describe(document.activeElement)});
    },true);
  });
  const {preview,from}=await openPreview(page,reserve);
  await shown(plain(preview,confirmation(reserve)));
  await snap('reserve-not-confirmed');
  await page.keyboard.press('Escape');
  await preview.waitFor({state:'hidden'});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  record.focusObservation=await from.evaluate(el=>{
    const a=document.activeElement;
    return {returnedToTrigger:a===el,tag:a?.tagName,role:a?.getAttribute('role'),label:a===document.body?null:a?.textContent.trim().slice(0,60),triggerDisabled:el.disabled,menuOpen:el.closest('details')?.open,events:window.qaFocusTrace};
  });
  await snap('escape-focus');
  assert.equal(record.focusObservation.menuOpen,true);
  await openPreview(page,sell);
  await shown(plain(preview,confirmation(sell)));
  await snap('sold-not-confirmed');
  await button(preview,'取消').click();
  await preview.waitFor({state:'hidden'});
  await shown(plain(card(page),'在售 · 二手'));
  await shown(button(card(page),reserve));
});
qa('reserved-item-previews-return-to-sale',980,withStatus('RESERVED'),async({page,snap})=>{
  await openCard(page,'已保留 (1)');
  await shown(plain(card(page),'已保留 · 二手'));
  assert.equal(await button(card(page),reserve).count(),0);
  const {preview}=await openPreview(page,release);
  await shown(plain(preview,confirmation(release)));
  await snap('release-not-confirmed');
  await button(preview,'取消').click();
  await preview.waitFor({state:'hidden'});
  await shown(plain(card(page),'已保留 · 二手'));
  assert.equal(await tab(page,'已保留 (1)').getAttribute('aria-selected'),'true');
});
qa('remove-preview-warns-and-cancels-without-removing',980,good,async({page,snap})=>{
  await openCard(page);
  const {preview}=await openPreview(page,remove);
  await shown(plain(preview,confirmation(remove)+'移除後不會出現在探索地圖，無法從此頁恢復。'));
  await snap('remove-warning-not-confirmed');
  await button(preview,'取消').click();
  await preview.waitFor({state:'hidden'});
  await shown(heading(page,row.title));
  await shown(plain(card(page),'在售 · 二手'));
  assert.equal(await tab(page,'已移除 (0)').count(),1);
});
// A separate observation, not a PASS row: report whether the button is hit at this viewport.
qa('mobile-remove-button-hit-target-observation',390,good,async({page,snap,record})=>{
  await openCard(page);
  const target=button(card(page),remove);
  await shown(target);
  await target.scrollIntoViewIfNeeded();
  record.hitTarget=await target.evaluate(el=>{
    const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    const top=document.elementFromPoint(x,y);
    const link=top?.closest('a');
    return {x,y,hit:top===el||el.contains(top),interceptingLink:link?.getAttribute('href')??null};
  });
  await snap('mobile-remove-hit-target');
});

