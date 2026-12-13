import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4455);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'purchase-history-independent');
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
      if(path==='/uploads/private-claim-should-not-load.svg'){record.unexpected.push('Unexpected private image read');return route.abort();}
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
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(x=>x.path===claimPath).map(x=>x.status),responses.claims.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const panel=(page,label)=>page.getByRole('region',{name:label,exact:true});
const plain=(page,text)=>page.getByText(text,{exact:true});
const claims=p=>panel(p,'送禮認領紀錄'), account=p=>panel(p,'帳號交易紀錄');
const fixtureLink='https://example.invalid/item/synthetic';
const visual={...claim,link:fixtureLink,imageUrl:'/uploads/dispatch18-claim.svg',price:'80',currency:'TWD',
  wishlist:{...claim.wishlist,user:{...claim.wishlist.user,nicknames:'合成暱稱'}}};
function hold(){
 let release;const wait=new Promise(r=>{release=r;});return {wait,release};
}
const txWait=hold(),claimWait=hold();
const load='正在讀取紀錄…';
const emptyAccount='沒有帳號交易紀錄',emptyClaims='目前沒有送禮認領';
const accountRetry='重試讀取帳號交易',claimsRetry='重試讀取送禮認領';
const denied='登入或權限已失效，請重新登入後核對。';
const privateCopy='對方已隱藏願望或將清單設為私人；紀錄不授予閱覽權限。';
const ok=(body,wait)=>({status:200,body,wait});
qa('waiting-for-transactions-does-not-hide-ready-claims',980,{
 account:[ok([tx],txWait.wait)],claims:[ok([claim])],
},async({page,snap})=>{
 await page.goto(origin+path);
 const a=account(page),c=claims(page);
 try{
  await shown(plain(a.getByRole('status'),load));
  await shown(heading(c,claim.name));
  await shown(plain(c,'這是目前仍由你認領的願望，不是付款或送達證明。清單刪除或取消認領後可能不再列出。'));
  await shown(plain(a,'目前未開放新的購買與訂閱；這裡保留既有帳號紀錄。'));
  assert.equal(await plain(a,emptyAccount).count(),0);
  assert.equal(await button(a,accountRetry).count(),0);
  assert.equal(await c.getByRole('status').count(),0);
  await snap('transactions-pending');
 }finally{txWait.release();}
 const table=a.getByRole('table');await shown(table);
 assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['項目','日期','金額','狀態']);
 for(const h of await table.getByRole('columnheader').all())assert.equal(await h.getAttribute('scope'),'col');
 assert.equal(await table.locator('time').getAttribute('datetime'),ts);
 await shown(heading(c,claim.name));
 await snap('transactions-ready');
});
qa('expired-claims-offer-return-path-and-double-click-reads-once',390,{
 account:[ok([])],claims:[{status:401,body:{}},ok([],claimWait.wait)]
},async({page,snap,record})=>{
 await page.goto(origin+path);
 const a=account(page),c=claims(page);
 await shown(plain(a,emptyAccount));
 await shown(plain(c.getByRole('alert'),denied));
 const signIn=c.getByRole('link',{name:'登入後查看紀錄',exact:true});
 await shown(signIn);
 assert.equal(await signIn.getAttribute('href'),'/login?next=%2Fpurchase-history');
 assert.equal(await plain(c,emptyClaims).count(),0);
 await snap('expired-with-return-link');
 try{
  await button(c,claimsRetry).evaluate(el=>{el.click();el.click();});
  await shown(plain(c.getByRole('status'),load));
  assert.equal(await button(c,claimsRetry).count(),0);
  assert.equal(await c.getByRole('link',{name:'登入後查看紀錄'}).count(),0);
  await shown(plain(a,emptyAccount));
 }finally{claimWait.release();}
 await shown(plain(c,emptyClaims));
 assert.equal(await c.getByRole('alert').count(),0);
 assert.deepEqual(record.requests.filter(x=>x.path===accountPath).map(x=>x.status),[200]);
});
qa('private-claim-with-extra-fields-is-rejected-before-rendering',390,{
 account:[ok([tx])],claims:[ok([{...hidden,name:'QA 不應顯示的合成文字',imageUrl:origin+'/uploads/private-claim-should-not-load.svg'}]),ok([hidden,claim])]
},async({page,snap,record})=>{
 await page.goto(origin+path);
 const a=account(page),c=claims(page);
 const leak='QA 不應顯示的合成文字';
 await shown(plain(c.getByRole('alert'),'無法讀取紀錄；不代表沒有紀錄。'));
 assert.equal(await plain(c,leak).count(),0);
 assert.equal(await c.getByRole('img').count(),0);
 assert.equal(await plain(c,emptyClaims).count(),0);
 await shown(plain(a,'USD 12.5').filter({visible:true}));
 await button(c,claimsRetry).click();
 const locked=c.getByRole('article').filter({has:heading(page,'此認領願望目前不可閱覽')});
 await shown(plain(locked,privateCopy));
 assert.equal(await locked.locator('time').getAttribute('datetime'),ts);
 assert.equal(await locked.getByRole('link').count(),0);
 assert.equal(await locked.getByRole('img').count(),0);
 await shown(heading(c,claim.name));
 assert.equal(await plain(c,leak).count(),0);
 assert.deepEqual(record.requests.filter(x=>x.path===accountPath).map(x=>x.status),[200]);
 await plain(locked,privateCopy).scrollIntoViewIfNeeded();
 await snap('private-placeholder-without-details');
});
