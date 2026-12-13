import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4472);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'settings-ai-reminder');
const path='/settings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const profile={...user,profileVersion:0,name:'合成設定帳號',nicknames:'合成暱稱',email:'settings@example.invalid',
isAvatarVisible:false,isRealNameVisible:false,isBirthdayVisible:false,isAddressVisible:false,isPhoneVisible:false,isEmailVisible:false,marketingEmailsEnabled:false};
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
async function setupCase(name,width,signedIn=true,probes=[]) {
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
    const updates=[...probes];
    record.probes=[];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/qa-fixture-bootstrap.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local QA fixture</title>'});
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path==='/api/users/me/ai-prompt'&&!u.search&&headerFixture(headers)){
        const probe=updates.shift();
        if(!probe){record.unexpected.push('unexpected instructions query');return route.abort();}
        entry.status=probe.status;record.probes.push(probe.status);
        return route.fulfill({status:probe.status,json:probe.body});
      }
      if (path==='/api/feedback/test'&&!u.search&&headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{canSend:false,userId:user.id}});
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
 const expected=signedIn?Object.keys(reads):[];
 if(record.name!=='warmup'&&signedIn)expected.push('/api/feedback/test');
 if(record.probes.length)expected.push('/api/users/me/ai-prompt');
 assert.deepEqual(names,expected.sort());
}
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>![...record.requests,...record.probes].some(x=>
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
function qa(name,width,probes,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,signedIn,probes);
    try {
      await run({page,snap,record});
      assertReads(record,signedIn);
      assert.deepEqual(record.probes,probes.map(p=>p.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const aid=p=>p.getByRole('region',{name:'AI 整合',exact:true});
const docLink=p=>aid(p).getByRole('link',{name:'查看 API 文件',exact:true});
const markerId='22222222-2222-4222-8222-222222222172';
const marker=JSON.stringify({version:1,localOperationId:markerId,startedAt:'2026-12-12T00:00:00.000Z'});
const service=origin+path+'?section=services';
async function seed(p,raw) {
  await p.goto(origin+'/qa-fixture-bootstrap.html');
  await p.evaluate(async ({origin,raw})=>{
    const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
    const key=await pendingRequestKey(origin+'/api',71,'api-integration');
    await privatePendingStore.save(key,raw);
  },{origin,raw});
}
async function expand(p) {
  await p.goto(service);
  await shown(heading(p,'權益與進階功能'));
  const details=p.locator('details.settings-advanced');
  assert.equal(await aid(p).count(),0);
  const feedback=p.waitForResponse(r=>r.url()===origin+'/api/feedback/test'&&r.status()===200);
  await details.locator('summary').click();await feedback;
  await shown(aid(p));
  return details;
}
qa('fresh-ai-panel-is-explanatory-until-explicit-action',390,[],async({page:p,snap,record})=>{
  const details=await expand(p);
  const region=aid(p);
  await shown(heading(region,'AI 整合'));
  await shown(plain(region,'🤖 讓 AI 幫你管理願望清單'));
  await shown(plain(region,'指令含您的個人 API 金鑰，只貼給信任的工具；工具可存取您有權限的願望資料。'));
  await shown(button(region,'一鍵複製 AI 指令'));
  await shown(button(region,'顯示可選取的指令'));
  assert.equal(await docLink(p).getAttribute('href'),'/api-showcase');
  assert.equal(await region.locator('textarea').count(),0);
  await region.scrollIntoViewIfNeeded();await snap('collapsed-until-open-then-text-only');
  await details.locator('summary').click();
  await region.waitFor({state:'detached'});
  assert.deepEqual(record.probes,[]);
});
qa('stored-reminder-reads-absence-without-creating-or-clearing',980,[{status:200,body:{available:false}}],async({page:p,snap,record})=>{
  await seed(p,marker);await expand(p);
  const region=aid(p);
  await shown(plain(region,'結果未確認；重開不會自動建立或複製。'));
  await shown(plain(region,'查詢只反映目前金鑰，不是原操作回執；原請求仍可能稍後完成。'));
  await shown(region.getByText(markerId,{exact:false}));
  assert.deepEqual(record.probes,[]);
  const clear=button(region,'只清理本機提醒');
  assert(await clear.isDisabled());
  assert.equal(await button(region,'一鍵複製 AI 指令').count(),0);
  await button(region,'讀取目前指令並複製').click();
  await shown(plain(region,'目前沒有可用金鑰；保留原提醒，查詢不會建立。'));
  await shown(region.getByText(markerId,{exact:false}));
  assert.equal(await region.locator('textarea').count(),0);
  assert(await clear.isDisabled());
  await region.scrollIntoViewIfNeeded();await snap('missing-key-keeps-original-marker');
});
qa('invalid-local-reminder-does-not-open-instruction-actions',390,[],async({page:p,snap,record})=>{
  await seed(p,'{}');await expand(p);
  const region=aid(p);
  const alert=plain(region,'無法安全讀取或保存提醒，請重試讀取；尚未複製。');
  await shown(alert);
  assert.equal(await button(region,'一鍵複製 AI 指令').count(),0);
  assert.equal(await button(region,'讀取目前指令並複製').count(),0);
  assert.equal(await button(region,'顯示可選取的指令').count(),0);
  assert.equal(await docLink(p).getAttribute('href'),'/api-showcase');
  await button(region,'重試讀取本機提醒').click();
  await shown(alert);
  assert.equal(await region.locator('textarea').count(),0);
  assert.deepEqual(record.probes,[]);
  await region.scrollIntoViewIfNeeded();await snap('invalid-marker-is-not-read-or-copied');
});
