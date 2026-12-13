import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4437);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'legacy-wish-create-preflight');
const path='/wishlists/11';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/wishlists/11',aiPath='/api/ai/status';
const wish={id:4,wishlistId:11,name:'合成旅行鏡頭',price:'59',currency:'TWD',maxPrice:750.75,priceCurrency:'TWD',isPurchased:false,notes:'合成備註',link:'https://example.invalid/reference',imageUrl:null};
const list={id:11,title:'合成私用測試清單',description:'合成公開說明',user:{id:72,name:'合成許願者'},isPublic:true,items:[wish]};
const detail={status:200,body:{...list,userId:user.id,user:{id:user.id,name:user.name},isPublic:false}};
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
    const pending=[...responses.account],ai=[...(responses.ai||[])];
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
      if (!u.search && path===aiPath && headerFixture(headers)) {
        const reply=ai.shift();
        if(!reply){record.unexpected.push('unexpected AI status read');return route.abort();}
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
  const {page,context,record}=await setupCase('warmup',390,good,true);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成私用測試清單'));await shown(button(page,'新增').and(page.locator(':enabled')));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async t=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(r=>r.path===aiPath).map(r=>r.status),(responses.ai||[]).map(r=>r.status));
      clean(record);
      record.result=record.escapeObservation?.status==='MISSED_OUTSIDE_DIALOG'?'FINDING':'PASS';
      if(record.result==='FINDING')t.diagnostic('FINDING (not PASS coverage): Escape did not reach the enabled dialog after focus left it.');
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}







const plain=(p,t)=>p.getByText(t,{exact:true});
const fab=p=>button(p,'新增');
const titleFor=photo=>'新增願望 · '+(photo?'照片辨識':'網址或文字');
const submit=d=>button(d,'保存並新增願望');
const textBox=(p,n)=>p.getByRole('textbox',{name:n,exact:true});
const source=d=>textBox(d,'商品網址或願望文字');
const invalid='請輸入無帳密的公開 http(s) 網址，或200字內的願望文字。';
async function start(page,photo=false){
 await page.goto(origin+path);
 await shown(heading(page,list.title));
 await fab(page).click();
 const buttonText=photo?'上傳圖片':'新增連結';
 const open=button(page,buttonText);
 await shown(open);await open.click();
 const d=page.getByRole('dialog',{name:titleFor(photo),exact:true});
 await shown(d);assert.equal(await open.count(),0);
 return d;
}
qa('plain-text-link-form-refuses-only-whitespace-and-201-characters',390,good,async({page,snap,record})=>{
 const d=await start(page);
 const entry=source(d);
 assert.equal(await entry.getAttribute('aria-describedby'),'legacy-create-tip');
 await shown(plain(d,'HTTPS 商品網址交給 AI 排隊；文字直接保存為手動願望。HTTP 網址保留參考連結，請使用 HTTPS 或上傳截圖做辨識。'));
 const init=record.requests.length;
 await entry.fill('   ');await submit(d).click();
 const error=d.getByRole('alert').filter({hasText:invalid});await shown(error);
 assert.equal(await entry.inputValue(),'   ');
 await page.evaluate(()=>{
   const trail=[];
   for(const type of ['focusin','focusout','keydown']) document.addEventListener(type,event=>{
     if(type==='keydown'&&event.key!=='Escape')return;
     const target=event.target;
     trail.push({type,tag:target?.tagName??null,inside:!!target?.closest?.('[role="dialog"]'),
       button:target?.tagName==='BUTTON'?target.textContent.trim():null,
       disabled:target?.tagName==='BUTTON'?target.disabled:null});
   },true);
   window.qaEscapeTrail=trail;
 });
 const beyond='願'.repeat(201);
 await entry.fill(beyond);await submit(d).click();
 await shown(error);
 await shown(submit(d).and(page.locator(':enabled')));
 assert.equal(await entry.inputValue(),beyond);
 assert.equal(record.requests.length,init);
 // Synchronize with the final controls, not the old validation alert.
 await shown(button(d,'取消').and(page.locator(':enabled')));
 await shown(button(d,'關閉').and(page.locator(':enabled')));
 const state=()=>page.evaluate(()=>{
   const panel=document.querySelector('[role="dialog"]'),el=document.activeElement;
   return {tag:el?.tagName??null,inDialog:!!panel?.contains(el),dialogVisible:!!panel,
     buttons:[...(panel?.querySelectorAll('button')??[])].map(b=>({name:b.textContent.trim(),disabled:b.disabled}))};
 });
 const beforeEscape=await state();
 await snap('invalid-text-no-send');
 await page.keyboard.press('Escape');
 let closed=true;
 try { await d.waitFor({state:'hidden',timeout:1800}); }
 catch (e) { if(e.name!=='TimeoutError')throw e; closed=false; }
 const afterEscape=await state();
 const events=await page.evaluate(()=>window.qaEscapeTrail);
 record.escapeObservation={status:closed?'CLOSED_NATURALLY':'MISSED_OUTSIDE_DIALOG',beforeEscape,afterEscape,events};
 if(!closed){
   // Do not hide a failed Escape by focusing first. Record it, then separately
   // check that Escape works after the user restores focus to the form.
   assert.equal(beforeEscape.inDialog,false);
   assert.equal(afterEscape.inDialog,false);
   assert.equal(afterEscape.buttons.find(b=>b.name==='關閉')?.disabled,false);
   assert.equal(events.some(e=>e.type==='keydown'&&e.tag==='BODY'&&!e.inside),true);
   await snap('finding-escape-focus-outside-dialog');
   await entry.focus();
   assert.equal(await entry.evaluate(el=>document.activeElement===el),true);
   await page.keyboard.press('Escape');await d.waitFor({state:'hidden'});
   record.escapeObservation.closesAfterRefocus=true;
 }
 await shown(heading(page,list.title));
});
let release;
const gate=new Promise(resolve=>{release=resolve;});
qa('photo-preflight-waits-for-status-and-never-uploads-without-selection',980,{
 ...good,ai:[{status:200,wait:gate,body:{wishPhoto:{state:'OFFLINE',since:null,until:null},listingPhoto:null,marketing:null}}],
},async({page,snap,record})=>{
 const d=page.getByRole('dialog',{name:titleFor(true),exact:true});
 try{
  await start(page,true);
  await shown(plain(d,'照片會去除位置資訊並縮小；知道圖片網址的人仍可能查看。請勿上傳個資。'));
  await shown(button(d,'選擇願望照片'));await shown(button(d,'拍攝願望照片'));
  const files=d.locator('input[type=file]');
  assert.equal(await files.count(),2);
  assert.equal(await files.nth(0).getAttribute('accept'),'image/jpeg,image/png,image/webp,image/heic,image/heif');
  assert.equal(await files.nth(0).getAttribute('capture'),null);
  assert.equal(await files.nth(1).getAttribute('capture'),'environment');
  assert.equal(await files.evaluateAll(inputs=>inputs.every(el=>el.files.length===0)),true);
  assert.equal(await submit(d).isDisabled(),true);
  await submit(d).evaluate(el=>el.click());
  assert.equal(record.requests.some(r=>r.method!=='GET'),false);
  await snap('photo-status-pending');
 }finally{release();}
 const notice=d.getByRole('alert').filter({hasText:'連不上 AI 辨識服務，恢復時間還不確定。願望會先存好，恢復後會自動接著辨識，不會重複扣辨識次數。'});
 await shown(notice);
 assert.equal(await submit(d).isDisabled(),true);
 const before=record.requests.length;
 await submit(d).evaluate(el=>el.click());
 assert.equal(await d.getByRole('alert').filter({hasText:invalid}).count(),0);
 assert.equal(record.requests.length,before);
 await shown(textBox(d,'願望名稱（選填，照片可由 AI 更新）'));
 await snap('photo-empty-and-unavailable-ai');
 await button(d,'取消').click();await d.waitFor({state:'hidden'});
});
qa('link-draft-input-limit-and-cancel-leave-the-list-unchanged',980,good,async({page,snap,record})=>{
 const d=await start(page),entry=source(d);
 assert.equal(await entry.getAttribute('maxlength'),'2000');
 await entry.focus();await page.keyboard.insertText('A'.repeat(2000));
 assert.equal((await entry.inputValue()).length,2000);
 await page.keyboard.insertText('MORE');assert.equal((await entry.inputValue()).length,2000);
 const name=textBox(d,'願望名稱（選填，照片可由 AI 更新）');
 const price=textBox(d,'原網站參考價格'), budget=textBox(d,'最高預算');
 await entry.fill('合成手動願望');
 await name.fill('合成未存名稱');await price.fill('50');await budget.fill('200');
 assert.equal(await price.inputValue(),'50');assert.equal(await budget.inputValue(),'200');
 assert.equal(await textBox(d,'參考價格幣別').inputValue(),'TWD');
 assert.equal(await textBox(d,'預算幣別').inputValue(),'TWD');
 await snap('separate-reference-and-budget');
 const before=record.requests.length;
 await button(d,'取消').click();await d.waitFor({state:'hidden'});
 await shown(heading(page,list.title));await shown(plain(page,wish.name));
 assert.equal(await plain(page,'合成未存名稱').count(),0);
 assert.equal(record.requests.length,before);
});
