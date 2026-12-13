import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4205);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'friend-profile');
const ts = '2026-12-12T00:00:00.000Z';
const path='/users/72/profile';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/users/72', detailPath='/api/users/me/follow-state/72';
const profile={id:72,name:'合成朋友',nicknames:null,phoneNumber:null,realName:null,address:null,avatarUrl:null,birthday:'2000-02-01T00:00:00.000Z',isFollowing:false};
const state={userId:71,targetUserId:72,targetExists:true,isFollowing:true,followingVersion:2,followingCount:1,maxFollowing:100,isPremium:false};
const recordReply={status:200,body:profile,path:accountPath}, followReply={status:200,body:state,path:detailPath};
const good={account:[recordReply,followReply]};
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
    const pending=[...responses.account];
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
      if ((path===accountPath||path===detailPath) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search || reply.path!==path) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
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
const statuses=r=>r.requests.filter(x=>x.path===accountPath||x.path===detailPath).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'好友資料'));await shown(page.getByText('合成朋友',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200,200]);record.result='PASS';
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





const plain=(p,t)=>p.getByText(t,{exact:true});
qa('friend-masked-read-and-confirmed-follow-label',390,good,async({page,snap})=>{
 await page.goto(origin+path);
 await shown(heading(page,'好友資料'));await shown(heading(page,'基本資料'));
 await shown(button(page,'返回')); await shown(plain(page,'照片未提供或未公開'));
 await shown(plain(page,'顯示名稱'));await shown(plain(page,profile.name));
 for(const label of ['暱稱','真實姓名','手機號碼','寄送地址']){
   const field=plain(page,label).locator('..');
   await shown(plain(field,'已隱藏'));
 }
 await shown(plain(page,'生日'));await shown(plain(page,'2000-02-01'));
 const link=page.getByRole('link',{name:'查看願望清單',exact:true});await shown(link);
 assert.equal(await link.getAttribute('href'),'/users/72/wishlists');
 assert.equal(await link.getByRole('button').count(),0);
 // Follow state from its GET overrides the legacy profile boolean. No follow action is clicked.
 await shown(button(page,'取消追蹤'));
 assert.equal(await button(page,'追蹤').count(),0);
 await snap('profile');
});
qa('friend-503-then-retry',390,{account:[{status:503,path:accountPath},recordReply,followReply]},async({page,snap})=>{
 await page.goto(origin+path);
 await shown(plain(page,'公開資料讀取失敗或無法核對；不代表使用者不存在。請重試。'));
 assert.equal(await plain(page,'這個使用者已不存在。').count(),0);
 assert.equal(await plain(page,profile.name).count(),0);
 await snap('unknown');await button(page,'重試讀取公開資料').click();await shown(plain(page,profile.name));
});
qa('friend-404-missing-not-unknown',390,{account:[{status:404,path:accountPath}]},async({page,snap})=>{
 await page.goto(origin+path);
 await shown(plain(page,'這個使用者已不存在。'));assert.equal(await plain(page,profile.name).count(),0);
 assert.equal(await button(page,'取消追蹤').count(),0);await snap('missing');
});
qa('friend-guest-no-target-read',390,{account:[]},async({page,snap})=>{
 await page.goto(origin+path);await shown(plain(page,'登入後才能查看朋友與追蹤資料。'));
 const link=page.getByRole('link',{name:'登入',exact:true}).filter({hasText:'登入'}).and(page.locator('a[href^="/login?next="]'));
 await shown(link);assert.equal(await link.getAttribute('href'),'/login?next=%2Fusers%2F72%2Fprofile');
 await snap('guest');
},false);
