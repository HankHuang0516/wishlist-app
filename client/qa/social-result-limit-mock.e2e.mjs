import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4213);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'social-result-limit');
const path='/social';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/users/search', detailPath='/api/users/following';
const friend={id:72,name:'合成朋友',nicknames:null,phoneNumber:null,avatarUrl:null,birthday:null};
const search={status:200,path:accountPath,query:'小 樹',body:[{...friend,isFollowing:false}]};
const following={status:200,path:detailPath,body:[{...friend,isMutual:true}]};
const good={account:[]};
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
        if (!reply || u.search!==(reply.query ? '?'+new URLSearchParams({query:reply.query}) : '') || reply.path!==path) {record.unexpected.push('unexpected social read or query');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:responses.me||user});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'朋友'));await shown(button(page,'尋找朋友'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const field=p=>p.getByRole('textbox',{name:'姓名、手機號碼或電子信箱'});
const refine='目前顯示前20位；請加入更精確的內容以縮小範圍。';
const broad='合成朋友', narrow='合成暱稱';
const result=(query,body)=>({...search,query,body});
const filled=Array.from({length:20},(_,i)=>({...search.body[0],id:100+i,name:i===0?null:'合成朋友 '+i,
  nicknames:i===0?narrow:null,birthday:i===0?'1998-02-03T00:00:00.000Z':null}));
async function enter(page){
  await page.goto(origin+path);
  await shown(heading(page,'朋友'));
}
async function find(page,q){await field(page).fill(q);await field(page).press('Enter');}
qa('search-twenty-asks-to-refine-and-updates-on-narrower-query',390,{
 account:[result(broad,filled),result(narrow,filled.slice(0,1))]
},async({page,snap,record})=>{
  await enter(page);
  await shown(plain(page,'可搜尋公開顯示名稱與暱稱；手機、真實姓名與信箱僅在本人允許公開時可搜尋，信箱需完整輸入。'));
  await find(page,broad);
  await shown(page.getByRole('status').filter({hasText:refine}));
  assert.equal(await page.getByRole('link',{name:/^查看公開資料 · /}).count(),20);
  await shown(plain(page,'未設定顯示名稱'));
  await shown(plain(page,'暱稱: '+narrow));
  await shown(plain(page,'生日: 1998-02-03'));
  await snap('twenty-results');
  await find(page,narrow);
  await shown(page.getByRole('link',{name:'查看公開資料 · 未設定顯示名稱',exact:true}));
  assert.equal(await page.getByRole('link',{name:/^查看公開資料 · /}).count(),1);
  assert.equal(await plain(page,refine).count(),0);
  assert.deepEqual(record.requests.filter(r=>r.path===accountPath).map(r=>r.query.query),[broad,narrow]);
});
qa('oversized-friend-search-is-not-empty-and-can-retry',980,{
 account:[result(broad,[...filled,{...filled[1],id:121}]),result(broad,[])]
},async({page,snap})=>{
  await enter(page);await find(page,broad);
  await shown(page.getByRole('alert').filter({hasText:'讀取失敗，尚未取得結果，不代表沒有朋友。請重試。'}));
  assert.equal(await plain(page,'找不到使用者').count(),0);
  assert.equal(await plain(page,refine).count(),0);
  assert.equal(await page.getByRole('link',{name:/^查看公開資料 · /}).count(),0);
  await snap('invalid-size-not-empty');
  await button(page,'重試搜尋').click();
  await shown(plain(page,'找不到使用者'));
  assert.equal(await page.getByRole('alert').count(),0);
});
qa('premium-following-counter-and-unfollow-preview-only',390,{
 account:[following],me:{...user,isPremium:true}
},async({page,snap,record})=>{
  await enter(page);await button(page,'追蹤中').click();
  await shown(plain(page,'1 / ∞'));
  await shown(plain(page,friend.name));
  const listLink=page.getByRole('link',{name:'查看公開願望 · '+friend.name,exact:true});
  assert.equal(await listLink.getAttribute('href'),'/users/72/wishlists');
  const profile=page.getByRole('link',{name:'查看公開資料 · '+friend.name,exact:true});
  assert.equal(await profile.getAttribute('href'),'/users/72/profile');
  await button(page,'取消追蹤 · '+friend.name).click();
  const dialog=page.getByRole('dialog',{name:'取消追蹤',exact:true});
  await shown(plain(dialog,'確定要取消追蹤 '+friend.name+' 嗎？不會刪除對方的帳號或商品。'));
  await shown(button(dialog,'確認'));
  await snap('unfollow-preview-only');
  await button(dialog,'取消').click();
  await dialog.waitFor({state:'hidden'});
  await shown(plain(page,friend.name));await shown(plain(page,'1 / ∞'));
  assert.equal(record.requests.filter(r=>r.path===detailPath).length,1);
});
