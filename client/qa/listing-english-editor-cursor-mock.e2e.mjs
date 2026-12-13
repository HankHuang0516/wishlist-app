import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4484);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'listing-english-editor-cursor');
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
      // The empty location picker still mounts MapLibre with a Taiwan overview.
      // Point the real map at a synthetic raster style before it can resolve any CDN URLs.
      if (path==='/src/lib/libertyZhHantStyle.ts') {
        const style={version:8,sources:{qa:{type:'raster',tiles:[origin+'/__qa-map-tile/{z}/{x}/{y}.png'],tileSize:256,maxzoom:16}},layers:[{id:'qa',type:'raster',source:'qa'}]};
        return route.fulfill({contentType:'application/javascript',body:'export const libertyZhHantStyle='+JSON.stringify(style)+';'});
      }
      if (/^\/__qa-map-tile\/\d+\/\d+\/\d+\.png$/.test(path)&&!u.search) {
        record.localMapTiles=(record.localMapTiles||0)+1;
        return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=','base64')});
      }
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

const plain=(p,t)=>p.getByText(t,{exact:true});
const card=(p,t)=>p.getByRole('article',{name:t,exact:true});
const fixture=(...items)=>({status:200,body:{items,nextCursor:null}});
const open=async p=>{await p.goto(origin+path);await shown(heading(p,'My listings'));};
qa('english-listing-management-guest-preserves-return',390,{account:[]},async({page,snap,record})=>{
 await page.goto(origin+path);
 const login=page.locator('a[href="/login?next=%2Fmy-listings"]');
 await shown(login);
 assert.equal(await login.innerText(),'sign in');
 assert.match(await login.locator('..').innerText(),/^Please\s+sign in\s+to view and manage your listings\.$/);
 assert.equal(await page.getByRole('tablist',{name:'My listing status'}).count(),0);
 assert.deepEqual(record.requests,[]);
 await snap('guest-sign-in-not-listing-data');
},false,'en-US');

const second={...row,id:id.slice(0,-1)+'4',title:'QA Free Basket',description:null,price:'0'};
qa('english-editor-does-not-carry-another-listings-values',980,{account:[fixture(row,second)]},async({page,snap})=>{
 await open(page);
 const title=page.getByLabel('Listing title',{exact:true});
 const price=page.getByLabel('Price (TWD; 0 means free giveaway)',{exact:true});
 const desc=page.getByLabel('Description',{exact:true});
 await button(card(page,row.title),'Edit details').click();
 await shown(heading(page,'Edit listing details'));
 assert.equal(await title.inputValue(),row.title);
 assert.equal(await desc.inputValue(),row.description);
 assert.equal(await price.inputValue(),row.price);
 const close=button(page,'Close editor and keep draft');
 await shown(button(page,'Save changes'));
 await close.click();await title.waitFor({state:'hidden'});
 await button(card(page,second.title),'Edit details').click();
 await shown(title);
 assert.equal(await title.inputValue(),second.title);
 assert.equal(await desc.inputValue(),'');
 assert.equal(await price.inputValue(),'0');
 const danger=page.getByRole('region',{name:'Listing danger zone',exact:true});
 await shown(plain(danger,'Removal stops this listing. Unsaved edits will not be applied. You will be asked to confirm.'));
 await shown(button(danger,'Remove listing'));
 await danger.scrollIntoViewIfNeeded();await snap('read-only-warning-and-independent-editor');
 await close.click();await shown(heading(page,second.title));
},true,'en-US');

qa('english-expired-cursor-retains-first-page-until-explicit-reload',390,{account:[
 paged,{status:400,body:{code:'QA_CURSOR_EXPIRED'}},fixture(second)
]},async({page,snap,record})=>{
 await open(page);await shown(heading(page,row.title));
 const more=button(page,'Load more listings');
 await more.click();
 const error=page.getByRole('alert').filter({hasText:'The listing cursor is no longer valid. Reload; your loaded listings are retained.'});
 await shown(error);
 await shown(heading(page,row.title));
 assert.equal(await heading(page,second.title).count(),0);
 await snap('expired-cursor-keeps-previous-items');
 await button(page,'Reload').click();
 await shown(heading(page,second.title));
 await heading(page,row.title).waitFor({state:'hidden'});
 assert.equal(await error.count(),0);
 assert.deepEqual(record.requests.filter(r=>r.path===accountPath).map(r=>r.query),[
   {limit:'50'},{limit:'50',cursor:id},{limit:'50'}
 ]);
 await snap('explicit-reload-starts-at-first-page');
},true,'en-US');
