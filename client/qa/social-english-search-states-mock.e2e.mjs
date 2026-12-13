import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4481);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'social-english-search-states');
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'en-US'});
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
        localStorage.setItem('user-locale','en-US');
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'Social'));await shown(button(page,'Find Friends'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const field=p=>p.getByRole('textbox',{name:'Name, phone number, or email',exact:true});
const queries=r=>r.requests.filter(x=>x.path===accountPath).map(x=>x.query.query);
const link=(p,n)=>p.getByRole('link',{name:n,exact:true});
const submit=p=>button(p,'Search Users');
const open=async p=>{await p.goto(origin+path);await shown(heading(p,'Social'));};

qa('english-guest-social-is-a-sign-in-gate-not-an-empty-list',390,good,async({page,snap,record})=>{
 await page.goto(origin+path);
 const gate=plain(page,'Sign in to view friends and following.');
 await shown(gate);
 const section=gate.locator('..');
 const signIn=section.locator('a[href="/login?next=%2Fsocial"]');
 await shown(signIn);
 assert.equal(await field(page).count(),0);
 assert.equal(await button(page,'Following').count(),0);
 assert.deepEqual(record.requests,[]);
 await snap('guest-not-an-empty-list');
},false);

const query='QA Birch';
qa('english-trim-search-and-keep-private-contact-off-card',980,{account:[{...search,query,body:[{...friend,name:'QA Birch',isFollowing:false}]}]},async({page,snap,record})=>{
 await open(page);
 await shown(button(page,'Find Friends'));await shown(button(page,'Following'));
 await shown(plain(page,'Search public display names and nicknames. Phone numbers, real names and emails are searchable only when their owner makes them public. Enter the complete email address.'));
 await field(page).fill('    ');await submit(page).click();
 await shown(plain(page,'Enter a search query of 1 to 100 characters.'));
 assert.deepEqual(queries(record),[]);
 await field(page).fill('  '+query+'  ');await field(page).press('Enter');
 await shown(plain(page,'Contact details are private'));
 const profile=link(page,'View public profile · QA Birch');
 const wishes=link(page,'View public wishes · QA Birch');
 await shown(profile);await shown(wishes);
 assert.equal(await profile.getAttribute('href'),'/users/72/profile');
 assert.equal(await wishes.getAttribute('href'),'/users/72/wishlists');
 await shown(button(page,'Follow · QA Birch'));
 assert.deepEqual(queries(record),[query]);
 await snap('private-contact-and-public-link-targets');
 await button(page,'Clear search').click();
 assert.equal(await field(page).inputValue(),'');
 await profile.waitFor({state:'hidden'});
 assert.deepEqual(queries(record),[query]);
});

let release;
const delay=new Promise(resolve=>{release=resolve;});
qa('english-failed-search-is-unknown-until-a-successful-empty-retry',390,{account:[
 {...search,status:503,query,wait:delay,body:{code:'QA_SYNTHETIC_FAILURE'}},
 {...search,query,body:[]}
]},async({page,snap,record})=>{
 await open(page);
 try{
  await field(page).fill(query);await field(page).press('Enter');
  await shown(page.getByRole('status').filter({hasText:'Loading friend details…'}));
  assert.equal(await plain(page,'No users found').count(),0);
 }finally{release();}
 await shown(page.getByRole('alert').filter({hasText:'The request failed; results are unknown, not empty. Please retry.'}));
 assert.equal(await plain(page,'No users found').count(),0);
 await snap('unknown-is-not-empty');
 await button(page,'Retry search').click();
 await shown(plain(page,'No users found'));
 assert.equal(await page.getByRole('alert').count(),0);
 assert.deepEqual(queries(record),[query,query]);
 await snap('successful-empty');
});
