import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4427);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'profile-avatar-readback');
const path='/settings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:'settings@example.invalid',
realName:'本機合成姓名',birthday:'1999-05-12',address:'本機假寄送地址',isAvatarVisible:false,isRealNameVisible:true,isBirthdayVisible:true,isAddressVisible:false,isPhoneVisible:true,isEmailVisible:false,marketingEmailsEnabled:false};
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const photo='/uploads/qa-avatar.png';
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
async function setupCase(name,width,signedIn=true) {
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
    const opts={readStatus:200,currentAvatar:null};
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (path==='/qa-fixture-bootstrap.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA fixture</title>'});
      if (path===photo && !u.search && !headers.authorization && !headers.referer)
        return route.fulfill({contentType:'image/png',body:pixel});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (!u.search && headerFixture(headers) && Object.hasOwn(reads,path)) {
        entry.status=path==='/api/users/me'?opts.readStatus:200;
        return route.fulfill({status:entry.status,json:entry.status!==200?{}:
          path==='/api/users/me'&&opts.currentAvatar?{...reads[path],avatarUrl:opts.currentAvatar}:reads[path]});

      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record,opts};
}
const headerFixture=headers=>headers.authorization==='Bearer '+fixtureAuth;
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
function assertReads(record,signedIn) {
 const names=[...new Set(record.requests.map(r=>r.path))].sort();
 assert.deepEqual(names,signedIn?Object.keys(reads).sort():[]);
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的設定'));await shown(page.getByRole('navigation',{name:'設定目錄'}));clean(record);assertReads(record,true);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,signedIn=true) {
  test(name,{timeout:90000},async()=>{
    const {page,context,snap,record,opts}=await setupCase(name,width,signedIn);
    try {
      await run({page,snap,record,opts});
      assertReads(record,signedIn);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,n)=>p.getByRole('link',{name:n,exact:true});
const nav=p=>p.getByRole('navigation',{name:'設定目錄'});
const back=p=>button(p,'返回我的設定');
const start=origin+path+'?qa-return=directory';
const privatePage='/settings?section=profile';
const field=(p,name)=>p.getByLabel(name,{exact:true});
const box=p=>p.locator('#settings-private-information');
const mark={version:1,id:'88888888-8888-4888-8888-888888888887'};
const statusBox=p=>p.getByRole('region',{name:'大頭照上傳狀態',exact:true});
const stateText=(p,s)=>statusBox(p).getByRole('status').filter({hasText:s});
const picker=p=>button(p,'上傳大頭照');
const proof=p=>button(statusBox(p),'查核目前大頭照');
const cleanHint=p=>button(statusBox(p),'清除本機上傳提醒');
const pending='上次大頭照上傳結果尚未確認。重開不會再次上傳；請查核目前大頭照。';
const notProof='已讀取目前大頭照。此查核無法證明原上傳是否完成；原請求仍可能稍後完成。';
async function seed(page,expected=mark){
 await page.goto(origin+'/qa-fixture-bootstrap.html');
 await page.evaluate(async ({origin,expected})=>{
  const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const key=await pendingRequestKey(origin+'/api',71,'avatar');
  await privatePendingStore.save(key,JSON.stringify(expected));
 },{origin,expected});
 await page.goto(origin+privatePage);
 await shown(heading(page,'個人資料'));
}
qa('pending-avatar-locks-picker-and-is-not-retried-on-reload',390,async({page,snap,record})=>{
 await seed(page);
 await shown(stateText(page,pending));
 assert.equal(await picker(page).getAttribute('aria-disabled'),'true');
 assert.equal(await picker(page).getAttribute('tabindex'),'-1');
 assert.equal(await cleanHint(page).count(),0);
 await shown(proof(page));
 await statusBox(page).scrollIntoViewIfNeeded();await snap('pending-picker-locked');
 await page.reload();await shown(stateText(page,pending));
 assert.equal(await picker(page).getAttribute('aria-disabled'),'true');
 assert.equal(record.requests.some(r=>r.path.includes('/avatar')),false);
});
qa('profile-read-failure-retains-marker-and-current-photo-is-not-a-receipt',980,async({page,snap,record,opts})=>{
 await seed(page);await shown(stateText(page,pending));
 opts.readStatus=503;
 await proof(page).click();
 await shown(stateText(page,'無法查核目前大頭照；上傳結果仍未知，請重試查核。'));
 assert.equal(await cleanHint(page).count(),0);
 assert.equal(await picker(page).getAttribute('aria-disabled'),'true');
 await statusBox(page).scrollIntoViewIfNeeded();await snap('read-failed-still-pending');
 opts.readStatus=200;opts.currentAvatar=photo;
 await proof(page).click();await shown(stateText(page,notProof));
 const img=page.locator('.settings-avatar').getByRole('img',{name:'大頭照',exact:true});
 await shown(img);assert.equal(await img.evaluate(async el=>{await el.decode();return el.naturalWidth;}),1);
 await cleanHint(page).click();
 await shown(statusBox(page).getByText('僅清除本機提醒，不會取消原請求。原上傳仍可能稍後完成；再次上傳可能覆蓋目前大頭照。是否清除提醒？',{exact:true}));
 await button(statusBox(page),'保留提醒').click();
 assert.equal(await button(statusBox(page),'確認只清除提醒').count(),0);
 assert.equal(await picker(page).getAttribute('aria-disabled'),'true');
 assert.equal(record.requests.filter(r=>r.path==='/api/users/me'&&r.status===503).length,1);
 await snap('readback-is-not-proof');
});
qa('confirmed-clear-affects-only-synthetic-browser-marker',390,async({page,snap,record})=>{
 await seed(page);await shown(stateText(page,pending));
 await proof(page).click();await shown(stateText(page,notProof));
 await cleanHint(page).click();
 const previous=record.requests.length;
 await button(statusBox(page),'確認只清除提醒').click();
 await shown(stateText(page,'已清除本機提醒。這不會取消原請求或撤回後台大頭照。'));
 assert.equal(await picker(page).getAttribute('aria-disabled'),'false');
 assert.equal(await proof(page).count(),0);
 assert.equal(record.requests.length,previous);
 await snap('cleared-local-marker-only');
 await page.reload();await shown(heading(page,'個人資料'));
 await shown(picker(page).and(page.locator('[aria-disabled=false]')));
 assert.equal(await statusBox(page).count(),0);
 assert.equal(record.requests.some(r=>r.path.includes('/avatar')),false);
});
