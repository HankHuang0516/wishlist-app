import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4530);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'account-deletion-confirmation-boundaries');
const path='/account-deletion';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:'settings@example.invalid',
isAvatarVisible:false,isRealNameVisible:false,isBirthdayVisible:false,isAddressVisible:false,isPhoneVisible:false,isEmailVisible:false,marketingEmailsEnabled:false};
const reads={
 '/api/users/me':profile,
 '/api/chat/unread':{unreadCount:0},
};
const impactPath='/api/users/me/deletion-impact';
const preview={ version: 2, previewOnly: true, accountDeleted: false, capturedAt: '2026-09-26T00:00:00.000Z',
  counts: { reportsAuthored: 6, reportOperationReceipts: 7, reportsOnOwnedListings: 8, moderationActionsOnOwnedListings: 9, moderationActionsDetachingOwnReports: 10,
    wishlists: 1, wishes: 2, wishCreateReceipts: 11, listings: 3, uploadedPhotos: 4, conversations: 12, messagesAuthored: 5, otherMessagesInSharedConversations: 13,
    meetupAppointments: 14, upcomingMeetupAppointments: 15, purchaseRecords: 16, giftClaimsInOtherWishlists: 17, originalCreditsInOtherWishlists: 18,
    itemWatches: 19, followRelationships: 20, blockRelationships: 21, feedbackRecords: 22, crawlerRecords: 23 } };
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
async function setupCase(name,width,signedIn=true, impacts=[preview]) {
    let impactIndex=0;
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
    record.confirmations=[];
    page.on('dialog', dialog=>{
      record.confirmations.push({type:dialog.type(),message:dialog.message()});
      void dialog.dismiss();
    });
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
      if (!u.search && headerFixture(headers) && path===impactPath && impactIndex<impacts.length) {
        const value=impacts[impactIndex++];
        entry.status=value===null?503:200;
        return route.fulfill({status:entry.status,json:value??{error:'QA_PRIVATE_DETAIL_NOT_FOR_DISPLAY'}});
      }
      if (!u.search && headerFixture(headers) && Object.hasOwn(reads,path)) {
        entry.status=200;return route.fulfill({json:reads[path]});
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
function assertReads(record,signedIn) {
 const names=[...new Set(record.requests.map(r=>r.path))].sort();
 assert.deepEqual(names,signedIn?['/api/chat/unread','/api/users/me',impactPath].sort():[]);
}
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(page.getByText(/願望清單 1、願望 2、刊登 3/));clean(record);assertReads(record,true);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,signedIn=true,impacts=[preview]) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,signedIn,impacts);
    try {
      await run({page,snap,record});
      assertReads(record,signedIn);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const formButton=p=>button(p,'永久刪除本人帳號');
const counts=p=>p.getByLabel('完整資料影響盤點',{exact:true});
const inventoryReads=r=>r.requests.filter(x=>x.path===impactPath).map(x=>x.status);
const password=p=>p.getByLabel('刪除帳號的目前密碼',{exact:true});
const phrase=p=>p.getByLabel('輸入刪除帳號以確認',{exact:true});
const exact='刪除帳號';
const synthetic='qa-fixture-only';
const start=async p=>{
 await p.goto(origin+path);
 await shown(p.getByText(/願望清單 1、願望 2、刊登 3/));
 await shown(password(p));
 assert.deepEqual(await password(p).inputValue(),'');
 assert.deepEqual(await phrase(p).inputValue(),'');
};
async function insert(p,field,value,length,valueAtLimit=value) {
 await field.fill('');
 await field.focus();
 await p.keyboard.insertText(value);
 assert.equal((await field.inputValue()).length,length);
 assert.equal(await field.inputValue(),valueAtLimit);
}
qa('blank-and-bounded-password-stay-local',390,async({page:p,snap,record})=>{
 await start(p);
 const pass=password(p),go=formButton(p);
 await phrase(p).fill(exact);
 assert(await go.isDisabled());
 await insert(p,pass,'z'.repeat(1024),1024);
 assert(await go.isEnabled());
 await insert(p,pass,'x'.repeat(1024)+'y',1024,'x'.repeat(1024));
 assert(await go.isEnabled());
 await pass.fill('');
 assert(await go.isDisabled());
 assert.deepEqual(record.confirmations,[]);
 assert.deepEqual(inventoryReads(record),[200]);
 await go.scrollIntoViewIfNeeded();
 await snap('blank-current-password-keeps-confirmation-locked');
});
qa('confirmation-requires-exact-text-and-respects-length-limit',980,async({page:p,snap,record})=>{
 await start(p);
 const field=phrase(p),go=formButton(p);
 await password(p).fill(synthetic);
 assert(await go.isDisabled());
 for(const value of ['   ',' '+exact+' ',exact+'!',exact+'😀','a'.repeat(20)]){
   await insert(p,field,value,value.length);
   assert(await go.isDisabled());
   await field.press('Enter');
   assert.deepEqual(record.confirmations,[]);
 }
 await insert(p,field,'b'.repeat(20)+'c',20,'b'.repeat(20));
 assert(await go.isDisabled());
 await field.fill(exact+'😀');
 await go.scrollIntoViewIfNeeded();
 await snap('emoji-is-not-the-exact-phrase');
 assert.deepEqual(inventoryReads(record),[200]);
});
qa('exact-phrase-opens-final-warning-but-cancel-sends-nothing',390,async({page:p,snap,record})=>{
 await start(p);
 await password(p).fill(synthetic);
 await phrase(p).fill(exact);
 const go=formButton(p);
 assert(await go.isEnabled());
 const before=record.requests.length;
 await go.click();
 assert.deepEqual(record.confirmations,[{type:'confirm',message:'永久刪除目前本人帳號？願望、刊登與本人訊息將無法復原；照片清理可能需要後續處理。'}]);
 assert.equal(record.requests.length,before);
 assert.equal(new URL(p.url()).pathname,path);
 assert.equal(await phrase(p).inputValue(),exact);
 assert(await go.isEnabled());
 assert.equal(await p.getByRole('heading',{name:'原刪除操作',exact:true}).count(),0);
 await password(p).fill('');
 await snap('cancel-leaves-form-and-inventory');
 assert.deepEqual(inventoryReads(record),[200]);
});
