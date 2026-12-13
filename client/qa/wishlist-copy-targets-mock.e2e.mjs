import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4433);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishlist-copy-targets');
const path='/wishlists/11';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/wishlists/11',targetPath='/api/wishlists';
const wish={id:4,wishlistId:11,name:'合成旅行鏡頭',price:'59',currency:'TWD',maxPrice:750.75,priceCurrency:'TWD',isPurchased:false,notes:'合成備註',link:'https://example.invalid/reference',imageUrl:null};
const list={id:11,title:'合成私用測試清單',description:'合成公開說明',user:{id:72,name:'合成許願者'},isPublic:true,items:[wish]};
const detail={status:200,body:list};
const good={account:[detail]};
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
    const pending=[...responses.account],targets=[...(responses.targets||[])];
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
      if (path===accountPath && (signedIn?headerFixture(headers):!headers.authorization)) {
        const reply=pending.shift();
        if (!reply || u.search) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path===targetPath && headerFixture(headers)) {
        const reply=targets.shift();
        if(!reply){record.unexpected.push('unexpected target list read');return route.abort();}
        entry.status=reply.status;
        if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body??{}});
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,false);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成私用測試清單'));await shown(page.getByText('喜歡這份清單？',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async t=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(r=>r.path===targetPath).map(r=>r.status),(responses.targets||[]).map(r=>r.status));
      clean(record);
      record.result=record.spacing ? (record.spacing.gapPx<6?'FINDING':'OBSERVED') : 'PASS';
      if(record.spacing)t.diagnostic(record.result+' (not PASS coverage): '+record.spacing.gapPx+' CSS px at '+width+'px; target ≥6px');
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}







const plain=(p,t)=>p.getByText(t,{exact:true});
const opener=p=>button(p,'加入我的清單 '+wish.name);
const chooser=p=>p.getByRole('dialog',{name:'加入我的清單 · '+wish.name,exact:true});
const fetchAgain=d=>button(d,'重新讀取我的清單');
const confirm=d=>button(d,'確認加入清單');
const noTarget='尚無可用的本人清單。';
const unsettled='尚未確認我的清單；請重試讀取。';
const reads=r=>r.requests.filter(x=>x.path===targetPath);
const target=(id,title,maxItems,count)=>({id,title,userId:user.id,maxItems,items:Array.from({length:count},(_,n)=>({id:1000+n}))});
const success=body=>({status:200,body});
async function open(page){
 await page.goto(origin+path);await shown(heading(page,list.title));
 await opener(page).click();
 const d=chooser(page);await shown(d);return d;
}
let release;
const waiting=new Promise(resolve=>{release=resolve;});
qa('target-read-loading-and-503-are-not-a-confirmed-empty-list',390,{
 ...good,targets:[{status:503,wait:waiting},success([])],
},async({page,snap,record})=>{
 const d=chooser(page);
 try{
   await open(page);
   await shown(d.getByRole('status'));
   assert.equal(await plain(d,noTarget).count(),0);
   assert.equal(await d.getByRole('radio').count(),0);
   assert.equal(await fetchAgain(d).isDisabled(),true);
   assert.equal(await confirm(d).isDisabled(),true);
   await fetchAgain(d).evaluate(el=>el.click());
   await confirm(d).evaluate(el=>el.click());
   assert.equal(reads(record).length,1);
 } finally {release();}
 await shown(d.getByRole('alert').filter({hasText:unsettled}));
 assert.equal(await plain(d,noTarget).count(),0);
 assert.equal(await confirm(d).isDisabled(),true);
 await snap('unknown-not-empty');
 await fetchAgain(d).click();
 await shown(plain(d,noTarget));
 assert.equal(await d.getByRole('alert').count(),0);
 assert.equal(await confirm(d).isDisabled(),true);
 const create=d.getByRole('link',{name:'建立我的清單',exact:true});
 await shown(create);assert.equal(await create.getAttribute('href'),'/dashboard');
 await snap('confirmed-no-targets');
});
const full=target(21,'合成已滿相機清單',2,2),openList=target(22,'合成尚有一本書清單',3,2);
qa('only-a-list-with-capacity-can-be-selected-and-reopen-clears-selection',980,{
 ...good,targets:[success([full,openList]),success([full,{...openList,maxItems:2}])],
},async({page,snap,record})=>{
 const d=await open(page);
 const fullOption=d.getByRole('radio',{name:full.title+' · 2/2',exact:true});
 const freeOption=d.getByRole('radio',{name:openList.title+' · 2/3',exact:true});
 await shown(fullOption);await shown(freeOption);
 assert.equal(await fullOption.isDisabled(),true);
 await fullOption.evaluate(el=>el.click());
 assert.equal(await fullOption.isChecked(),false);
 assert.equal(await confirm(d).isDisabled(),true);
 await freeOption.check();assert.equal(await freeOption.isChecked(),true);
 assert.equal(await confirm(d).isEnabled(),true);
 await snap('one-selected-no-submit');
 await page.keyboard.press('Escape');await d.waitFor({state:'hidden'});
 assert.equal(reads(record).length,1);
 assert.equal(await opener(page).evaluate(el=>document.activeElement===el),true);
 await opener(page).click();await shown(d);
 const nowFull=d.getByRole('radio',{name:openList.title+' · 2/2',exact:true});
 await shown(nowFull);assert.equal(await nowFull.isDisabled(),true);
 assert.equal(await nowFull.isChecked(),false);
 assert.equal(await confirm(d).isDisabled(),true);
 await snap('reopened-with-new-capacity');
});
qa('guest-copy-returns-to-original-public-list-after-login',390,good,async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(page,list.title));
 await opener(page).press('Enter');
 await page.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('next')===path);
 await shown(page.locator('input[type="password"]'));
 assert.equal(await chooser(page).count(),0);
 assert.equal(reads(record).length,0);
 await snap('guest-login-next');
},false);

// Existing issue, recorded separately from PASS coverage. Compare actual hit-box
// edges, not the visual text baselines or the amount of white space around them.
for (const width of [390,980]) {
 qa('finding-copy-target-actions-spacing-'+width,width,{...good,targets:[success([])]},async({page,snap,record})=>{
   const d=await open(page);
   await shown(plain(d,noTarget));
   const reload=fetchAgain(d),create=d.getByRole('link',{name:'建立我的清單',exact:true});
   await shown(reload);await shown(create);
   await create.scrollIntoViewIfNeeded();
   const bounds=await Promise.all([reload.boundingBox(),create.boundingBox()]);
   assert(bounds.every(box=>box && box.width>0 && box.height>0));
   const [a,b]=bounds;
   const dx=Math.max(0,a.x-b.x-b.width,b.x-a.x-a.width);
   const dy=Math.max(0,a.y-b.y-b.height,b.y-a.y-a.height);
   const gap=Math.hypot(dx,dy);
   record.spacing={gapPx:Number(gap.toFixed(2)),thresholdPx:6,viewport:width,
      first:'重新讀取我的清單',second:'建立我的清單',rects:bounds};
   await snap('adjacent-action-targets');
 });
}
const ownerList={...list,userId:user.id,user:{id:user.id,name:'合成清單本人'},isPublic:false};
const ownerReads={account:[{status:200,body:ownerList}]};
const input=(p,n)=>p.getByRole('textbox',{name:n,exact:true});
async function editItem(page){
 await page.goto(origin+path);await shown(heading(page,list.title));
 await button(page,'查看願望 '+wish.name).click();
 const d=page.getByRole('dialog',{name:wish.name,exact:true});
 await shown(d);
 await button(d,'編輯願望').click();
 const editor=page.getByRole('dialog',{name:'編輯願望 · '+wish.name,exact:true});
 await shown(editor);
 return editor;
}
qa('legacy-owner-draft-keeps-separated-fields-and-notes-boundaries',980,ownerReads,async({page,snap})=>{
 const d=await editItem(page);
 const title=input(d,'願望名稱'),price=input(d,'原網站參考價格'),budget=input(d,'最高預算');
 const currency=input(d,'參考價格幣別'),budgetCurrency=input(d,'預算幣別'),notes=input(d,'備註');
 for(const [entry,value] of [[title,wish.name],[price,'59'],[budget,'750.75'],[currency,'TWD'],[budgetCurrency,'TWD'],[notes,wish.notes]]){
  await shown(entry);assert.equal(await entry.inputValue(),value);
 }
 await notes.fill('  合成備註 📷  ');
 assert.equal(await notes.inputValue(),'  合成備註 📷  ');
 await notes.fill('');assert.equal(await notes.inputValue(),'');
 await notes.focus();await page.keyboard.insertText('記'.repeat(1000));
 assert.equal(await notes.inputValue(),'記'.repeat(1000));
 await page.keyboard.insertText('超出');assert.equal(await notes.inputValue(),'記'.repeat(1000));
 await notes.scrollIntoViewIfNeeded();await snap('legacy-notes-limit');
 await button(d,'取消').click();
 const details=page.getByRole('dialog',{name:wish.name,exact:true});
 await shown(details);await shown(plain(details,wish.notes));
 await button(details,'關閉').click();
});
qa('legacy-owner-inline-validation-never-sends-incomplete-draft',390,ownerReads,async({page,snap,record})=>{
 const d=await editItem(page);
 const name=input(d,'願望名稱'),budget=input(d,'最高預算'),currency=input(d,'預算幣別');
 const save=button(d,'儲存');
 const error=message=>d.getByRole('alert').filter({hasText:message});
 const before=record.requests.length;
 await name.fill('   ');await save.click();
 await shown(error('名稱需1–200字，備註最多1000字。'));
 await name.fill(wish.name);await budget.fill('-0.01');await save.click();
 await shown(error('價格與預算須為非負金額，最多兩位小數。'));
 await budget.fill('750.75');await currency.fill('ZZZ');await save.click();
 await shown(error('請使用支援的幣別，例如 TWD、USD、JPY。'));
 assert.equal(record.requests.length,before);
 await error('請使用支援的幣別，例如 TWD、USD、JPY。').scrollIntoViewIfNeeded();
 await snap('legacy-invalid-currency-no-send');
 await button(d,'取消').click();
 const details=page.getByRole('dialog',{name:wish.name,exact:true});
 await shown(details);await shown(plain(details,'750.75 TWD'));await shown(plain(details,'59 TWD'));
});
