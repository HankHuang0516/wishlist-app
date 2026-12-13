import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4448);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'owner-status-partitions');
const ts = '2026-12-12T00:00:00.000Z';
const path='/my-listings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listings/mine';
const id='10000000-0000-4000-8000-000000000001';
const row={id,ownerUserId:71,owner:{id:71},version:1,title:'合成桌燈',description:'合成商品說明',status:'ACTIVE',condition:'USED',category:null,createdAt:ts,publishedAt:ts,expiresAt:'2099-01-01T00:00:00.000Z',currency:'TWD',price:'1250',media:[],location:null};
const sold={...row,id:id.slice(0,-1)+'2',title:'合成收納箱',status:'SOLD'};
const draft={...row,id:id.slice(0,-1)+'3',title:'QA 未公開草稿',status:'DRAFT',publishedAt:null,expiresAt:null,price:null,description:null};
const pendingRow={...row,id:id.slice(0,-1)+'4',title:'QA 等待確認',status:'PENDING_CONFIRMATION',publishedAt:null,expiresAt:null,price:'0'};
const removed={...row,id:id.slice(0,-1)+'5',title:'QA 已移除商品',status:'REMOVED',version:7};
const known=new Set([row,sold,draft,pendingRow,removed].map(x=>'listing:'+x.id));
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
      if ((path===accountPath && (u.search==='?limit=50'||u.search==='?limit=50&cursor='+id||u.search==='?limit=50&cursor='+pendingRow.id)) && headerFixture(headers)) {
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
      if (path==='/api/product-interest' && u.searchParams.size===1 && u.searchParams.get('keys')?.split(',').every(k=>known.has(k))) {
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
      record.result=record.finding?'FINDING':'PASS';
      if(record.finding)console.log('FINDING '+name+': '+record.finding.message);
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const plain=(page,text)=>page.getByText(text,{exact:true});
const next='載入更多我的商品';
const listed=(...items)=>({status:200,body:{items,nextCursor:null}});
const tab=(p,name)=>p.getByRole('tab',{name,exact:true});
const card=(p,item)=>p.getByRole('article',{name:item.title,exact:true});
const menu=p=>p.locator('summary[aria-label="更多操作"]');
const link=(p,name)=>p.getByRole('link',{name,exact:true});
const boot=async p=>{await p.goto(origin+path);await shown(heading(p,'我的商品'));};
qa('draft-and-pending-share-a-section-but-not-status-or-actions',390,{account:[listed(draft,pendingRow)]},async({page,record,snap})=>{
 await boot(page);await tab(page,'草稿 (2)').click();
 const d=card(page,draft),p=card(page,pendingRow);
 await shown(plain(d,'草稿 · 二手'));await shown(plain(p,'待確認 · 二手'));
 await shown(plain(d,'售價未填'));await shown(plain(p,'免費贈送'));
 await shown(button(d,'編輯資訊'));assert.equal(await button(p,'編輯資訊').count(),0);
 await button(d,'查看詳情').click();
 await shown(plain(d,'尚未填寫說明'));
 await shown(plain(d,'分類：未分類 · 建立：2026-12-12 · 商品編號：'+draft.id));
 await menu(d).click();
 await shown(button(d,'移除商品'));
 assert.equal(await button(d,'分享連結').count(),0);
 assert.equal(await link(d,'商品網址').count(),0);
 assert.equal(await button(d,'在地圖顯示').count(),0);
 await menu(d).click();
 assert.equal(await button(p,'移除商品').count(),0);
 assert.equal(await link(p,'商品網址').count(),0);
 await p.scrollIntoViewIfNeeded();await snap('different-draft-states');
 assert.equal(record.requests.filter(q=>q.path===accountPath).length,1);
});
qa('removed-item-retains-versioned-link-but-no-edit-or-reactivation',980,{account:[listed(removed)]},async({page,snap,record})=>{
 await boot(page);await tab(page,'已移除 (1)').click();
 const a=card(page,removed);
 await shown(plain(a,'已移除 · 二手'));
 await shown(plain(a,'分享連結仍可複製，但其他人只會看到「已停止刊登」。'));
 assert.equal(await button(a,'編輯資訊').count(),0);
 await menu(a).click();
 await shown(button(a,'分享連結'));
 const url=link(a,'商品網址');
 assert.equal(await url.getAttribute('href'),'/listings/'+removed.id+'?v=7');
 for(const name of ['在地圖顯示','停止地圖顯示','恢復在售','標記售出','移除商品','延長期限'])assert.equal(await button(a,name).count(),0,name);
 await a.scrollIntoViewIfNeeded();await snap('historical-link-only');
 assert.equal(record.requests.filter(q=>q.path===accountPath).length,1);
 assert.equal(record.requests.some(q=>q.path==='/api/listings/'+removed.id),false);
});
const partial={status:200,body:{items:[draft,pendingRow],nextCursor:pendingRow.id}};
qa('draft-filter-does-not-count-other-statuses-after-next-page',390,{account:[partial,listed(row,removed)]},async({page,snap,record})=>{
 await boot(page);
 await shown(plain(page,'這個狀態目前沒有已載入商品；可繼續載入更多。'));
 await tab(page,'草稿 (2)').click();
 await shown(plain(page,'本頁「草稿」已載入 2 件；全部狀態共已載入 2 件，還有更多。'));
 await button(page,next).click();
 await button(page,next).waitFor({state:'hidden'});
 await shown(heading(page,draft.title));await shown(heading(page,pendingRow.title));
 assert.equal(await tab(page,'草稿 (2)').getAttribute('aria-selected'),'true');
 assert.equal(await heading(page,row.title).count(),0);
 assert.equal(await heading(page,removed.title).count(),0);
 await tab(page,'在售 (1)').click();
 await shown(heading(page,row.title));
 assert.equal(await heading(page,draft.title).count(),0);
 assert.deepEqual(record.requests.filter(q=>q.path===accountPath).map(q=>q.query),[{limit:'50'},{limit:'50',cursor:pendingRow.id}]);
 await snap('active-tab-after-second-page');
});

const popup=a=>a.locator('details[data-listing-actions] > div');
async function menuObservation(a) {
 const details=a.locator('details[data-listing-actions]');
 assert(await details.evaluate(el=>el.open));
 const frame=popup(a);
 await shown(frame);
 return frame.evaluate(el=>{
  const box=el.getBoundingClientRect();
  const controls=[...el.querySelectorAll('button,a[href],input,select,textarea,[role="button"],[role="menuitem"],[tabindex]:not([tabindex="-1"])')];
  const actionable=controls.filter(c=>{
   const b=c.getBoundingClientRect(),s=getComputedStyle(c);
   return b.width>0&&b.height>0&&s.visibility==='visible'&&s.display!=='none'&&s.pointerEvents!=='none'&&
    !c.matches(':disabled')&&!c.closest('[aria-disabled="true"],[aria-hidden="true"],[inert]');
  });
  const x=box.left+box.width/2,y=box.top+box.height/2;
  return {itemCount:controls.length,actionableCount:actionable.length,
   labels:actionable.map(c=>c.getAttribute('aria-label')||c.textContent.trim()),
   frame:{left:box.left,top:box.top,width:box.width,height:box.height},viewport:{width:innerWidth,height:innerHeight},
   frameVisibleAtCenter:el.contains(document.elementFromPoint(x,y))};
 });
}
qa('pending-card-more-actions-is-not-an-empty-menu',390,{account:[listed(draft,pendingRow)]},async({page,snap,record})=>{
 await boot(page);await tab(page,'草稿 (2)').click();
 const d=card(page,draft),p=card(page,pendingRow);
 await shown(plain(p,'待確認 · 二手'));
 // Positive control: the same popup selector sees the real option on a draft.
 await menu(d).click();
 const control=await menuObservation(d);
 assert(control.actionableCount>0&&control.labels.includes('移除商品'));
 await menu(d).click();
 await menu(p).click();
 const frame=popup(p);
 await frame.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const observation=await menuObservation(p);
 record.menuObservation={control,pending:observation};
 assert(observation.frame.width>0&&observation.frame.height>0&&observation.frameVisibleAtCenter,
  '待確認的彈出框必須露出，不能把不可見或沒開啟的選單當成空選單');
 await snap('pending-open-menu');
 if(observation.actionableCount===0)record.finding={
  message:'待確認卡顯示 ⋯，但打開是空選單',source:'client/src/pages/MyListingsPage.tsx:325–335',
  disposition:'只記不修，這項不算 PASS'
 };
 assert.equal(record.requests.filter(q=>q.path===accountPath).length,1);
});
