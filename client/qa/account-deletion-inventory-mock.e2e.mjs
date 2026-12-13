import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4438);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'account-deletion-inventory');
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
const extended={...preview,additionalCounts:{productInterests:24,productInterestOperations:25,notificationPreferences:26,notificationOperations:27,pushDevices:28,pushEvents:29,pushDeliveries:30,sourceInquiries:31,photoCancellations:32}};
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('dialog', dialog=>{record.unexpected.push('unexpected native confirmation'); void dialog.dismiss();});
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
const disabled=async(p,loc)=>p.waitForFunction(text=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===text&&b.disabled),await loc.innerText());
qa('guest-deletion-info-offers-sign-in-and-password-reset-without-inventory',390,async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(heading(page,'刪除 Weesh（Wishlist.ai）帳號與相關資料'));
 await shown(page.getByText(/共享聊天室會封存，對方自有訊息不因你的要求而刪除/));
 await shown(page.getByText(/不代表照片或備份已即時清空/));
 const link=(name)=>page.locator('main').getByRole('link',{name,exact:true});
 assert.equal(await link('登入後繼續').getAttribute('href'),'/login?next=%2Faccount-deletion');
 assert.equal(await link('重設密碼').getAttribute('href'),'/forgot-password');
 assert.equal(await link('隱私權政策').getAttribute('href'),'/privacy');
 assert.equal(await formButton(page).count(),0);
 assert.deepEqual(inventoryReads(record),[]);
 await snap('guest');
},false);
qa('extended-inventory-is-preview-only-and-keeps-data-categories-distinct',980,async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(heading(page,'本人資料影響盤點'));
 await shown(page.getByText(/願望清單 1、願望 2、刊登 3、商品照片 4、本人訊息 5/));
 await shown(page.getByText(/唯讀盤點時間：.*尚未刪除/));
 await page.getByText('查看完整資料盤點（32項）',{exact:true}).click();
 await shown(counts(page));
 assert.equal(await counts(page).locator('dt').count(),32);
 for(const [label,value] of [['需封存聊天室','12'],['保留對方自有訊息','13'],['解除帳號關聯的購買紀錄','16'],['推播裝置與停用紀錄','28'],['聊天照片安全放棄回執','32']])
  assert.equal(await counts(page).getByText(label,{exact:true}).locator('xpath=following-sibling::dd').innerText(),value);
 assert(await formButton(page).isDisabled());
 assert.equal(await page.getByLabel('刪除帳號的目前密碼',{exact:true}).inputValue(),'');
 assert.equal(await page.getByLabel('輸入刪除帳號以確認',{exact:true}).inputValue(),'');
 assert.deepEqual(inventoryReads(record),[200]);
 await snap('expanded');
},true,[extended]);
qa('failed-refresh-retains-preview-and-requires-explicit-new-read',390,async({page,snap,record})=>{
 await page.goto(origin+path);
 const old=page.getByText(/願望清單 1、願望 2、刊登 3/);
 await shown(old);
 const refresh=button(page,'重新盤點');
 await refresh.click();
 await shown(page.getByRole('alert').filter({hasText:'沒有送出刪除'}));
 await shown(old);
 await shown(page.getByText(/目前保留上次盤點；尚未確認最新資料，暫時不能送出刪除/));
 await disabled(page,formButton(page));
 assert.equal(await page.getByText('QA_PRIVATE_DETAIL_NOT_FOR_DISPLAY').count(),0);
 assert.deepEqual(inventoryReads(record),[200,503]);
 await snap('stale-not-confirmed');
 await refresh.click();
 await shown(page.getByText(/願望清單 1、願望 9、刊登 3/));
 assert.equal(await old.count(),0);
 assert.equal(await page.getByRole('alert').filter({hasText:'沒有送出刪除'}).count(),0);
 assert(await formButton(page).isDisabled());
 assert.deepEqual(inventoryReads(record),[200,503,200]);
 await snap('explicit-recovery');
},true,[preview,null,{...preview,counts:{...preview.counts,wishes:9}}]);
