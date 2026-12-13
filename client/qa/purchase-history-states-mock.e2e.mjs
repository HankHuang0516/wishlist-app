import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4197);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'purchase-history-states');
const ts = '2026-12-12T00:00:00.000Z';
const path='/purchase-history';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/users/me/transaction-history', claimPath='/api/users/me/purchases';
const tx={id:11,type:'PREMIUM',amount:12.5,currency:'USD',status:'REFUNDED',createdAt:ts};
const claim={id:21,updatedAt:ts,unavailable:false,name:'合成送禮認領',price:null,currency:null,link:null,imageUrl:null,wishlist:{title:'合成願望清單',user:{id:72,name:'合成願望擁有者',nicknames:null,avatarUrl:null}}};
const hidden={id:22,updatedAt:ts,unavailable:true};
const good={account:[{status:200,body:[tx]}],claims:[{status:200,body:[claim,hidden]}]};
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
    const pending={account:[...responses.account],claims:[...responses.claims]};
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
      if (!u.search && (path===accountPath||path===claimPath) && headerFixture(headers)) {
        const reply=pending[path===accountPath?'account':'claims'].shift();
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
    (x.status===401||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'交易與送禮紀錄'));await shown(page.getByText('USD 12.5',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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
const panel=(page,label)=>page.getByRole('region',{name:label,exact:true});
const textOf=(p,value)=>p.getByText(value,{exact:true}).filter({visible:true});
const account=p=>p.getByRole('region',{name:'帳號交易紀錄',exact:true});
const claims=p=>p.getByRole('region',{name:'送禮認領紀錄',exact:true});
const hist=(account,claims)=>({account:[{status:200,body:account}],claims:[{status:200,body:claims}]});
const txRow=(id,type,status,amount)=>({...tx,id,type,status,amount});
qa('desktop-history-types-and-settlement-labels',980,hist([
  txRow(31,'LIMIT_WISHLIST','COMPLETED',10),
  txRow(32,'LIMIT_FOLLOWING','PENDING',20),
  txRow(33,'SYNTHETIC_OTHER','FAILED',30),
],[]),async({page,snap})=>{
  await page.goto(origin+path);
  await shown(heading(page,'交易與送禮紀錄'));
  const section=account(page);
  await shown(textOf(section,'目前未開放新的購買與訂閱；這裡保留既有帳號紀錄。'));
  const table=section.getByRole('table');
  for (const values of [
    ['清單容量擴充','完成','USD 10'],
    ['追蹤人數擴充','處理中','USD 20'],
    ['其他交易 · SYNTHETIC_OTHER','失敗','USD 30'],
  ]) {
    const line=table.getByRole('row').filter({hasText:values[0]});
    for (const value of values) await shown(textOf(line,value));
    assert.equal(await line.locator('time').getAttribute('datetime'),ts);
  }
  await snap('desktop-transaction-types');
});
qa('mobile-history-cancelled-and-new-status-visible',390,hist([
  txRow(34,'LIMIT_WISHLIST','CANCELLED',15),
  txRow(35,'LIMIT_FOLLOWING','SYNTHETIC_PENDING_REVIEW',0),
],[]),async({page,snap})=>{
  await page.goto(origin+path);
  const section=account(page);
  const cancelled=section.getByRole('article').filter({has:heading(page,'清單容量擴充')});
  const unknown=section.getByRole('article').filter({has:heading(page,'追蹤人數擴充')});
  await shown(textOf(cancelled,'已取消'));
  await shown(textOf(unknown,'其他狀態 · SYNTHETIC_PENDING_REVIEW'));
  await shown(textOf(unknown,'USD 0'));
  assert.equal(await section.getByRole('table').count(),0);
  await snap('mobile-status-cards');
});
const unlabeled={...claim,wishlist:{...claim.wishlist,title:'',user:{...claim.wishlist.user,name:null}}};
qa('claim-retry-is-independent-and-fills-display-labels',390,{
  account:[{status:200,body:[tx]}],claims:[{status:503},{status:200,body:[unlabeled]}]
},async({page,snap,record})=>{
  await page.goto(origin+path);
  const section=claims(page);
  await shown(section.getByRole('alert'));
  await shown(textOf(account(page),'已退款'));
  await button(section,'重試讀取送禮認領').click();
  await shown(heading(section,claim.name));
  await shown(textOf(section,'未提供參考價格'));
  await shown(textOf(section,'未命名清單'));
  await shown(textOf(section,'願望所屬使用者：未命名使用者'));
  assert.equal(await section.getByRole('alert').count(),0);
  assert.deepEqual(record.requests.filter(r=>r.path===claimPath).map(r=>r.status),[503,200]);
  assert.deepEqual(statuses(record),[200]);
  await snap('claim-missing-display-labels');
});
