import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4474);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-localized-tabs');
const ts = '2026-12-12T00:00:00.000Z';
const path='/my-listings';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listings/mine';
const id='10000000-0000-4000-8000-000000000001';
const row={id,ownerUserId:71,owner:{id:71},version:1,title:'合成桌燈',description:'合成商品說明',status:'ACTIVE',condition:'USED',category:null,createdAt:ts,publishedAt:ts,expiresAt:'2099-01-01T00:00:00.000Z',currency:'TWD',price:'1250',media:[],location:null};
const sold={...row,id:id.slice(0,-1)+'2',title:'合成收納箱',status:'SOLD'};
const paged={status:200,body:{items:[row],nextCursor:id}};
const done={status:200,body:{items:[sold],nextCursor:null}};
const empty={status:200,body:{items:[],nextCursor:null}};
const good={account:[paged]};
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
      if ((path===accountPath && (u.search==='?limit=50'||u.search==='?limit=50&cursor='+id)) && headerFixture(headers)) {
        const reply=pending.shift();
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
      if (path==='/api/product-interest' && u.searchParams.size===1 && (u.searchParams.get('keys')??'').split(',').every(key=>responses.account.flatMap(x=>x.body?.items??[]).some(item=>key==='listing:'+item.id))) {
        entry.status=200;return route.fulfill({json:{items:[]}});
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
    (x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的商品'));await shown(page.getByText('NT$ 1,250',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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

const plain=(page,text)=>page.getByText(text,{exact:true});
const next='載入更多我的商品', reload='重新載入';
const card=(p,title)=>p.getByRole('article',{name:title,exact:true});
const tab=(p,name)=>p.getByRole('tab',{name,exact:true});
const fixturePage=(items,nextCursor=null)=>({status:200,body:{items,nextCursor}});
const item=(n,title,changes)=>({...row,id:id.slice(0,-1)+n,title,...changes});
const free=item(1,'QA free listing',{price:'0'});
const draft=item(3,'QA plain draft',{status:'DRAFT',description:null,price:null,publishedAt:null,expiresAt:null});
const pending=item(4,'QA awaiting confirmation',{status:'PENDING_CONFIRMATION',publishedAt:null,expiresAt:null});
const taken=item(5,'QA reserved listing',{status:'RESERVED'});
const expired=item(6,'QA past deadline',{expiresAt:'2020-01-02T00:00:00.000Z'});
const removed=item(7,'QA removed listing',{status:'REMOVED'});
const ended=item(8,'QA sold listing',{status:'SOLD'});
const openTab=async(p,name)=>{const control=tab(p,name);await control.click();assert.equal(await control.getAttribute('aria-selected'),'true');};
qa('english-draft-and-pending-cards-remain-distinct',390,{account:[fixturePage([free,draft,pending])]},async({page:p,snap,record})=>{
  await p.goto(origin+path);
  await shown(heading(p,'My listings'));await shown(heading(p,free.title));
  const offer=card(p,free.title);await shown(plain(offer,'Free giveaway'));
  await openTab(p,'Drafts (2)');
  const saved=card(p,draft.title),checking=card(p,pending.title);
  await shown(plain(saved,'Drafts · Used'));
  await shown(plain(checking,'Pending confirmation · Used'));
  await shown(plain(saved,'Price not provided'));await shown(plain(saved,'No photo'));
  await shown(plain(saved,'Location not provided'));
  await shown(button(saved,'Edit details'));
  assert.equal(await button(checking,'Edit details').count(),0);
  await button(saved,'View details').click();
  await shown(plain(saved,'No description yet'));
  await shown(saved.getByText(/Uncategorized.*2026-12-12/));
  await button(saved,'Hide details').click();assert.equal(await plain(saved,'No description yet').count(),0);
  await snap('draft-and-pending-statuses');
  assert.equal(record.requests.filter(r=>r.path===accountPath).length,1);
},true,'en-US');

qa('reserved-and-expired-keep-different-read-only-actions',980,{account:[fixturePage([free,taken,expired])]},async({page:p,snap,record})=>{
  await p.goto(origin+path);await shown(heading(p,free.title));
  await openTab(p,'Reserved (1)');
  const held=card(p,taken.title);await shown(plain(held,'Reserved · Used'));
  await shown(button(held,'Edit details'));
  await held.locator('summary').click();
  await shown(button(held,'Return to sale'));
  await shown(button(held,'Mark sold'));
  assert.equal(await button(held,'Mark reserved').count(),0);
  await p.keyboard.press('Escape');
  await button(held,'Return to sale').waitFor({state:'hidden'});
  assert(await held.locator('summary').evaluate(el=>el===document.activeElement));
  await openTab(p,'Expired (1)');
  const ex=card(p,expired.title);await shown(plain(ex,'Expired · deadline passed · Used'));
  await shown(button(ex,'Extend expiry'));
  await shown(plain(ex,'This listing expired. Extend its expiry before editing or continuing publication.'));
  assert.equal(await button(ex,'Edit details').count(),0);
  assert.equal(record.requests.filter(r=>r.path===accountPath).length,1);
  await snap('expired-requires-extension');
},true,'en-US');

qa('ended-listing-url-has-stopped-publication-notice-and-no-edit',980,{account:[fixturePage([free,removed,ended])]},async({page:p,snap,record})=>{
  await p.goto(origin+path);await shown(heading(p,free.title));
  for(const [x,label] of [[ended,'Sold'],[removed,'Removed']]){
    await openTab(p,label+' (1)');
    const stopped=card(p,x.title);
    await shown(plain(stopped,label+' · Used'));
    await shown(plain(stopped,'You can copy the share link, but visitors will see that publication has stopped.'));
    assert.equal(await button(stopped,'Edit details').count(),0);
    await stopped.locator('summary').click();
    const url=stopped.getByRole('link',{name:'Listing URL',exact:true});await shown(url);
    assert.equal(await url.getAttribute('href'),'/listings/'+x.id+'?v=1');
    for(const name of ['Mark sold','Show on map','Remove listing'])assert.equal(await button(stopped,name).count(),0);
    await snap(label.toLowerCase()+'-read-only-menu');
  }
  assert.equal(record.requests.filter(r=>r.path===accountPath).length,1);
},true,'en-US');
