import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4521);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'profile-receipt-resolution');
const path='/settings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:null,
realName:'本機合成姓名',birthday:'1999-05-12',address:'本機假寄送地址',isAvatarVisible:false,isRealNameVisible:true,isBirthdayVisible:true,isAddressVisible:false,isPhoneVisible:true,marketingEmailsEnabled:false,isEmailVisible:false};
const action='11111111-2222-4333-8444-555555555555';
const updates={nicknames:'合成本機原暱稱'};
const receiptPath='/api/users/me/profile-operations/'+action;
const requestHash=createHash('sha256').update(JSON.stringify({expectedVersion:0,updates})).digest('hex');
const receipt=(state,nicknames,profileVersion)=>({profile:{...profile,profileVersion,nicknames},receipt:{
  clientActionId:action,requestHash,state,appliedVersion:state==='APPLIED'?1:null,createdAt:'2026-12-12T00:00:00.000Z'
}});
const reads={
 '/api/users/me':profile,
 '/api/users/me/ai-usage':{used:2,limit:10,isUnlimited:false},
 '/api/chat/unread':{unreadCount:0},
 '/api/marketing/availability':{freeMonthlyLimit:3,freeUsedThisMonth:1,permanentCreditsRemaining:8,paidPurchasesAvailable:false},
 '/api/payment/benefits':{inquiry:{premium:false,freeWeeklyLimit:3,freeUsedThisWeek:1,freeRemaining:2,resetsAt:'2030-01-01T00:00:00.000Z',timeZone:'Asia/Taipei'},accountToken:'00000000-0000-4000-8000-000000000071',obfuscatedAccountId:'0'.repeat(64),environment:'Sandbox',availability:{apple:false,google:false,web:false}},
};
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
async function setupCase(name,width,responses=[],signedIn=true) {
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
    const pending=[...responses];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (path==='/__qa-profile-local')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local profile fixture</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if(!u.search&&headerFixture(headers)&&path===receiptPath){
        const reply=pending.shift();
        if(!reply){record.unexpected.push('unexpected receipt read');return route.abort();}
        entry.status=reply.status;return route.fulfill({status:reply.status,json:reply.body??{error:'合成查無回執'}});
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
function assertReads(record,responses) {
 const names=[...new Set(record.requests.map(r=>r.path))].sort();
 assert.deepEqual(record.requests.filter(r=>r.path===receiptPath).map(r=>r.status),responses.map(r=>r.status));
 assert.deepEqual(names,[...Object.keys(reads),...(responses.length?[receiptPath]:[])].sort());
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的設定'));await shown(page.getByRole('navigation',{name:'設定目錄'}));clean(record);assertReads(record,[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:90000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses);
    try {
      await run({page,snap,record});
      assertReads(record,responses);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const route='/settings?section=profile';
const panel=page=>page.getByRole('region',{name:'個人資料儲存狀態',exact:true});
const subject=page=>page.locator('#nickname');
const exact=(area,name)=>area.getByText(name,{exact:true});
const success=body=>({status:200,body});
const notFound={status:404};
async function seed(page){
 await page.goto(origin+'/__qa-profile-local');
 assert.equal(await localJournal(page,true),requestHash);
 await page.goto(origin+route);
 await shown(heading(page,'個人資料'));
}
function localJournal(page,seed=false){
 return page.evaluate(async ({action,updates,seed,api})=>{
   const {profileJournal}=await import('/src/lib/profileWeb.ts');
   const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const key=await pendingRequestKey(api,71,'profile');
   if(seed)await privatePendingStore.save(key,await profileJournal(updates,0,action));
   const item=await privatePendingStore.get(key);
   return item?JSON.parse(item).requestHash:null;
 },{action,updates,seed,api:origin+'/api'});
}
async function screenshotAt(locator,snap,tag){
 await locator.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await snap(tag);
}

qa('missing-nickname-receipt-retains-journal-until-explicit-conflict-read',390,
 [notFound,notFound,success(receipt('CONFLICT','合成後台衝突後暱稱',2))],async({page,snap,record})=>{
 await seed(page);
 const box=panel(page),check=button(box,'查核原儲存結果');
 await shown(exact(box,'原儲存結果尚未確認；重開只查核，不會自動重送。'));
 assert.equal(await subject(page).isDisabled(),true);
 assert.equal(await subject(page).inputValue(),profile.nicknames);
 const retry=button(box,'重試同一儲存操作');
 await shown(retry);
 await button(box,'安全取消原操作').click();
 const prompt=exact(box,'尚未套用的原操作將永久停止；若後台已儲存，不會撤回資料。是否繼續？');
 await shown(prompt);await shown(button(box,'確認停止原操作'));
 await screenshotAt(prompt,snap,'preview-only');
 await button(box,'保留原操作').click();
 await prompt.waitFor({state:'hidden'});
 assert.equal(await localJournal(page),requestHash);
 await check.click();
 await shown(exact(box,'原儲存結果仍未確認；不會改用新操作，也不會自動重送。'));
 assert.equal(await localJournal(page),requestHash);
 await check.click();
 const conflict=exact(box,'資料已被其他操作更新；本次未套用。請核對保留的草稿後再儲存。');
 await shown(conflict);await retry.waitFor({state:'hidden'});
 assert.equal(await subject(page).inputValue(),'合成後台衝突後暱稱');
 assert.equal(await subject(page).isEnabled(),true);
 assert.equal(await localJournal(page),null);
 assert.deepEqual(record.requests.filter(r=>r.path===receiptPath).map(r=>r.status),[404,404,200]);
 await screenshotAt(conflict,snap,'conflict-uses-confirmed-nickname');
});

qa('applied-older-receipt-keeps-confirmed-newer-nickname',980,
 [success(receipt('APPLIED','合成後台後續暱稱',4))],async({page,snap})=>{
 await seed(page);
 const box=panel(page);
 const note=exact(box,'原變更已儲存，但資料已被之後的變更取代；請核對目前資料。');
 await shown(note);await button(box,'查核原儲存結果').waitFor({state:'hidden'});
 assert.equal(await subject(page).inputValue(),'合成後台後續暱稱');
 assert.equal(await page.locator('#nickname-saved').evaluate(x=>x.classList.contains('opacity-100')),false);
 assert.equal(await localJournal(page),null);
 await screenshotAt(note,snap,'older-receipt-current-values');
});

qa('abandoned-receipt-clears-only-local-marker-not-confirmed-nickname',390,
 [success(receipt('ABANDONED','合成後台原暱稱',2))],async({page,snap})=>{
 await seed(page);
 const box=panel(page);
 const note=exact(box,'原操作已安全取消，不會再套用；未儲存的草稿仍保留在本頁。');
 await shown(note);await button(box,'查核原儲存結果').waitFor({state:'hidden'});
 assert.equal(await subject(page).inputValue(),'合成後台原暱稱');
 assert.equal(await subject(page).isEnabled(),true);
 assert.equal(await localJournal(page),null);
 await screenshotAt(note,snap,'cancelled-original');
});
