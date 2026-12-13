import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4273);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishes-pagination');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishes';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/native-wishes/lists', detailPath=accountPath+'/1';
const list={id:1,title:'相機願望',description:null,isPublic:false,maxItems:100,_count:{items:2}};
const list2={...list,id:2,title:'書本願望',isPublic:true,_count:{items:0}};
const w1={id:4,wishlistId:1,name:'合成鏡頭',notes:'合成詳細說明',link:null,imageUrl:null,aiStatus:'COMPLETED',price:'59',currency:'TWD',aiLink:null,maxPrice:100,priceCurrency:'TWD',isHidden:false,isPurchased:false};
const w2={...w1,id:5,name:'合成書籤',notes:null,aiStatus:'SKIPPED',price:null,maxPrice:null,isHidden:true,isPurchased:true};
const listReply={status:200,body:{items:[list,list2],nextCursor:null},path:accountPath};
const detail={status:200,body:{list,items:[w1,w2],nextCursor:null},path:detailPath};
const empty={status:200,body:{items:[],nextCursor:null},path:accountPath};
const good={account:[listReply]};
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
        if (!reply || u.search!==(reply.search||'') || reply.path!==path) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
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
    (x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的願望'));await shown(page.getByText('相機願望',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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




const plain=(page,text)=>page.getByText(text,{exact:true});
const moreLists='載入更多清單',moreWishes='載入更多願望';
const failure='願望讀取失敗，不代表沒有資料。請重新載入核對。';
const listPage=(items,nextCursor,search='')=>({status:200,path:accountPath,body:{items,nextCursor},search});
const wishPage=(list,items,nextCursor,search='')=>({status:200,path:detailPath,body:{list,items,nextCursor},search});
const allLists=Array.from({length:25},(_,i)=>({...list2,id:i+1,title:'合成清單 '+String(i+1).padStart(2,'0')}));
const lastList={...list2,id:26,title:'第二頁合成清單'};
qa('list-search-scope-expands-only-when-second-page-loaded',390,{account:[listPage(allLists,25),{status:503,path:accountPath,search:'?cursor=25'},listPage([lastList],null,'?cursor=25')]},async({page,snap})=>{
 await page.goto(origin+path);
 await shown(heading(page,allLists[0].title));
 const scope=plain(page,'還有未載入清單，搜尋只涵蓋目前已載入內容。');
 await shown(scope);
 const cards=page.getByRole('article');
 assert.equal(await cards.count(),25);
 const filter=page.getByRole('textbox',{name:'搜尋已載入清單',exact:true});
 await filter.fill('第二頁');assert.equal(await cards.count(),0);
 await shown(scope);await button(page,moreLists).click();
 await shown(page.getByRole('alert').filter({hasText:failure}));
 assert.equal(await filter.inputValue(),'第二頁');assert.equal(await cards.count(),0);
 await filter.clear();await shown(heading(page,allLists[0].title));assert.equal(await cards.count(),25);
 await snap('second-page-503');
 await filter.fill('第二頁');await button(page,moreLists).click();
 await shown(heading(page,lastList.title));assert.equal(await cards.count(),1);
 assert.equal(await scope.count(),0);assert.equal(await button(page,moreLists).count(),0);
 await filter.clear();assert.equal(await cards.count(),26);
 await shown(heading(page,allLists[0].title));await shown(heading(page,lastList.title));
});
const fullList={...list,isPublic:true,maxItems:51,_count:{items:51}};
const allWishes=Array.from({length:50},(_,i)=>({...w1,id:i+1,name:'合成願望 '+String(i+1).padStart(2,'0'),notes:null}));
const lastWish={...w1,id:51,name:'第二頁的合成願望',notes:null};
qa('full-list-count-includes-unloaded-wishes',980,{account:[listPage([fullList],null),wishPage(fullList,allWishes,50),{status:503,path:detailPath,search:'?cursor=50'},wishPage(fullList,[lastWish],null,'?cursor=50')]},async({page,snap})=>{
 await page.goto(origin+path);await button(page,'查看「相機願望」').click();
 await shown(heading(page,allWishes[0].name));await shown(plain(page,'公開清單：未隱藏願望與備註可供他人查看 · 51/51'));
 await shown(plain(page,'清單已達上限（51/51）。仍可編輯現有願望或使用其他清單；重新讀取可核對最新容量。'));
 const cards=page.getByRole('article');
 const create=button(page,'新增願望 · 拍照／上傳／手動');
 assert(await create.isDisabled());assert.equal(await cards.count(),50);
 assert(await button(cards.first(),'編輯願望').isEnabled());
 await button(page,moreWishes).click();await shown(page.getByRole('alert').filter({hasText:failure}));
 assert.equal(await cards.count(),50);assert(await create.isDisabled());
 await button(page,moreWishes).click();await shown(heading(page,lastWish.name));
 assert.equal(await cards.count(),51);await shown(heading(page,allWishes[0].name));
 assert.equal(await button(page,moreWishes).count(),0);
 assert(await create.isDisabled());
 await page.evaluate(()=>scrollTo(0,0));await snap('capacity');
});
const noWishes={...list,_count:{items:0}};
qa('successful-detail-refresh-shows-confirmed-empty',390,{account:[listPage([list],null),detail,{status:503,path:detailPath},wishPage(noWishes,[],null)]},async({page,snap})=>{
 await page.goto(origin+path);await button(page,'查看「相機願望」').click();await shown(heading(page,w1.name));
 const refresh=button(page,'重新讀取願望');
 await refresh.click();await shown(page.getByRole('alert').filter({hasText:failure}));
 assert.equal(await plain(page,'這個清單還沒有願望。').count(),0);
 await shown(heading(page,w1.name));await shown(heading(page,w2.name));
 await refresh.click();await shown(plain(page,'這個清單還沒有願望。'));
 assert.equal(await page.getByRole('article').count(),0);
 assert.equal(await page.getByRole('alert').count(),0);
 await snap('confirmed-empty');
});
