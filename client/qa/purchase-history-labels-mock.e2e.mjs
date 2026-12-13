import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4473);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'purchase-history-labels');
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
async function setupCase(name,width,responses=good,signedIn=true,locale='zh-TW') {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user,locale})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user,locale}));
      }
    },{signedIn,origin,fixtureAuth,user,locale});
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
      if(path==='/uploads/dispatch18-claim.svg') return route.fulfill({
        contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#96a9b5"/></svg>'
      });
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
function qa(name,width,responses,run,signedIn=true,locale='zh-TW') {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn,locale);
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
const panel=(p,name)=>p.getByRole('region',{name,exact:true});
const plain=(p,text)=>p.getByText(text,{exact:true});
const responses=(account,claims)=>({account:[{status:200,body:account}],claims:[{status:200,body:claims}]});
const sampleTransactions=[
  [{...tx,id:100,type:'LIMIT_WISHLIST',amount:0,currency:'TWD',status:'PENDING'},'Wishlist capacity','TWD 0','Pending'],
  [{...tx,id:101,type:'LIMIT_FOLLOWING',amount:1200,currency:'JPY',status:'CANCELLED'},'Following capacity','JPY 1200','Cancelled'],
  [{...tx,id:102,type:'QA_NEW_TYPE',amount:0.75,currency:'EUR',status:'QA_NEW_STATE'},'Other transaction · QA_NEW_TYPE','EUR 0.75','Other status · QA_NEW_STATE'],
  [tx,'Premium subscription','USD 12.5','Refunded'],
  [{...tx,id:103,type:'QA_NEXT',amount:8,currency:'GBP',status:'FAILED'},'Other transaction · QA_NEXT','GBP 8','Failed'],
];
const transactions=sampleTransactions.map(x=>x[0]);
qa('mobile-account-history-preserves-currencies-and-unknown-status',390,responses(transactions,[]),async({page:p,snap})=>{
  await p.goto(origin+path);
  await shown(heading(p,'Transactions and gift claims'));
  const account=panel(p,'Account transactions');
  for(const [,label,amount,status] of sampleTransactions){
    const row=account.getByRole('article').filter({has:heading(p,label)});
    await shown(plain(row,amount));await shown(plain(row,status));
    assert.equal(await row.locator('time').getAttribute('datetime'),ts);
  }
  assert.equal(await account.getByRole('table').count(),0);
  assert.equal(await account.getByRole('article').count(),5);
  await shown(plain(panel(p,'Gift claims'),'No current gift claims'));
  await heading(account,'Other transaction · QA_NEW_TYPE').scrollIntoViewIfNeeded();await snap('unknown-state-not-paid');
},true,'en-US');

qa('desktop-table-keeps-the-same-refund-and-currency-pairs',980,responses(transactions,[hidden]),async({page:p,snap})=>{
  await p.goto(origin+path);
  const account=panel(p,'Account transactions');
  const table=account.getByRole('table');await shown(table);
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['Item','Date','Amount','Status']);
  for(const [,label,amount,status] of sampleTransactions){
    const row=table.getByRole('row').filter({has:p.getByRole('cell',{name:label,exact:true})});
    await shown(row.getByRole('cell',{name:amount,exact:true}));
    await shown(plain(row,status));
    assert.equal(await row.locator('time').getAttribute('datetime'),ts);
  }
  assert.equal(await account.getByRole('article').count(),0);
  await shown(heading(panel(p,'Gift claims'),'This claimed wish is currently unavailable'));
  await shown(plain(panel(p,'Gift claims'),'The owner hid the wish or made the list private. A claim does not grant access.'));
  await table.scrollIntoViewIfNeeded();await snap('desktop-transaction-history');
},true,'en-US');

const unnamed={...claim,wishlist:{title:'',user:{...claim.wishlist.user,name:null,nicknames:null}}};
const zero={...unnamed,id:44,name:'QA zero reference value',price:'0',currency:'TWD'};
const missing={...unnamed,id:45,name:'QA absent reference value'};
qa('unnamed-gift-claims-use-fallbacks-without-inventing-a-price',390,responses([], [zero,missing]),async({page:p,snap})=>{
  await p.goto(origin+path);
  const account=panel(p,'Account transactions'),claims=panel(p,'Gift claims');
  await shown(plain(account,'No account transactions'));
  const z=claims.getByRole('article').filter({has:heading(p,zero.name)});
  const absent=claims.getByRole('article').filter({has:heading(p,missing.name)});
  await shown(plain(z,'TWD 0'));await shown(plain(absent,'No reference price'));
  assert.equal(await plain(absent,'TWD 0').count(),0);
  for(const row of [z,absent]){
    await shown(plain(row,'Untitled wishlist'));
    await shown(plain(row,'Wishlist owner：Unnamed user'));
    assert.equal(await row.getByRole('link').count(),0);
    assert.equal(await row.getByRole('img').count(),0);
  }
  await shown(plain(claims,'These are wishes currently claimed by you, not proof of payment or delivery. Deleted lists or released claims may no longer appear.'));
  await claims.scrollIntoViewIfNeeded();await snap('zero-vs-no-reference');
},true,'en-US');
