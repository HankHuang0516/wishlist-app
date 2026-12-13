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
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'social-read-races');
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
        try{return await route.fulfill({status:reply.status,json:reply.body||{}});}finally{reply.finish?.();}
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
const submit=p=>button(p,'搜尋使用者');
const errorText='讀取失敗，尚未取得結果，不代表沒有朋友。請重試。';
const noFollowing='尚未追蹤任何人';
async function enter(p){await p.goto(origin+path);await shown(heading(p,'朋友'));}
async function find(p,q){await field(p).fill(q);await submit(p).click();}
function link(p,name){return p.getByRole('link',{name,exact:true});}
function deferred(){
 let release,finish;
 const wait=new Promise(r=>{release=r;}),finished=new Promise(r=>{finish=r;});
 return {wait,finished,release,finish};
}
const stale=deferred(),cleared=deferred(),switched=deferred();
const prev={...friend,id:75,name:'合成舊搜尋'};
const current={...friend,id:76,name:'合成新搜尋',isFollowing:false};
const pending=(p,path,query)=>p.waitForRequest(r=>{const u=new URL(r.url());return u.pathname===path&&(!query||u.searchParams.get('query')===query);});
const paint=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const loading=p=>p.getByRole('status').filter({hasText:'正在讀取朋友資料…'});
qa('edit-in-flight-search-ignores-old-results',390,{account:[
 {...search,query:'舊搜尋',body:[{...prev,isFollowing:false}],wait:stale.wait,finish:stale.finish},
 {...search,query:'新搜尋',body:[current]}
]},async({page,snap})=>{
 await enter(page);
 try{
   const started=pending(page,accountPath,'舊搜尋');
   await find(page,'舊搜尋');await started;await shown(loading(page));
   await field(page).fill('新搜尋');await loading(page).waitFor({state:'hidden'});
   assert(await submit(page).isEnabled());
   await field(page).press('Enter');
   await shown(plain(page,current.name));
 }finally{stale.release();}
 await stale.finished;await paint(page);
 assert.equal(await plain(page,prev.name).count(),0);
 assert.equal(await plain(page,errorText).count(),0);
 assert.equal(await field(page).inputValue(),'新搜尋');
 await snap('only-new-search');
});
qa('clearing-a-pending-query-stays-idle',390,{account:[
 {...search,body:[{...prev,isFollowing:false}],wait:cleared.wait,finish:cleared.finish}
]},async({page,snap})=>{
 await enter(page);
 try{
   const started=pending(page,accountPath,'小 樹');
   await find(page,'小 樹');await started;await shown(loading(page));
   await button(page,'清除搜尋').click();
   await loading(page).waitFor({state:'hidden'});
   assert.equal(await field(page).inputValue(),'');
 }finally{cleared.release();}
 await cleared.finished;await paint(page);
 assert.equal(await plain(page,prev.name).count(),0);
 assert.equal(await plain(page,'找不到使用者').count(),0);
 assert.equal(await plain(page,errorText).count(),0);
 assert(await submit(page).isEnabled());
 await snap('clear-stays-idle');
});
qa('reopening-following-uses-current-read',980,{account:[
 {...following,body:[{...prev,isMutual:true}],wait:switched.wait,finish:switched.finish},
 {...following,body:[{...current,isMutual:false}]}
]},async({page,snap})=>{
 await enter(page);
 const followingTab=button(page,'追蹤中'),searchTab=button(page,'尋找朋友');
 try{
   const started=pending(page,detailPath);
   await followingTab.click();await started;
   assert.equal(await followingTab.getAttribute('aria-pressed'),'true');
   assert.equal(await plain(page,noFollowing).count(),0);
   await searchTab.click();await shown(field(page));
   assert.equal(await searchTab.getAttribute('aria-pressed'),'true');
   await followingTab.click();
   await shown(plain(page,current.name));
   await shown(plain(page,'1 / 100'));
 }finally{switched.release();}
 await switched.finished;await paint(page);
 assert.equal(await plain(page,prev.name).count(),0);
 assert.equal(await plain(page,noFollowing).count(),0);
 assert.equal(await followingTab.getAttribute('aria-pressed'),'true');
 assert.equal(await searchTab.getAttribute('aria-pressed'),'false');
 await snap('latest-following-only');
});
