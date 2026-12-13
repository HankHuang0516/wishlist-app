import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4208);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-navigation');
const ts = '2026-12-12T00:00:00.000Z';
const path='/changelog';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const data=[
 ['2.0.877','2026-12-10','Fullstack','探索地圖放上所有有公開位置的商品',
  '探索地圖不再只放已載入的 60 件：所有符合條件、有公開位置的商品都在地圖上，縮圖堆上的數字是那裡的件數。點開一堆後每次載入 60 件，往下捲動繼續載入，已排好的縮圖不會跳動。沒有公開位置的商品不放上地圖，地圖上方會寫出件數，可以點去商品列表看。'],
 ['2.0.876','2026-12-05','Frontend','刊登好物可以直接選「贈物」',
  '刊登好物的新舊狀態多了「贈物（免費送）」：選了售價就是免費贈送、不用自己填 0，「可議價」會收起來；商品會自動放進贈物專區，關注這個類型的人會收到通知。要改回收錢，把新舊狀態改回二手或全新再填售價。App 會在下一版一起更新。'],
 ['2.0.875','2026-12-04','Fullstack','AI 額度用完時，按下去之前就會看到滿載說明',
  '照片辨識遇到 AI 額度用完時，照片會留在排隊等恢復，不再直接判失敗。'],
 ['2.0.872','2026-12-04','Backend','拍照刊登的 AI 建議恢復正常',
  '剛上傳的照片在相簿服務還沒準備好原圖時，AI 讀不到照片，拍照刊登的 AI 建議因此每次都失敗；現在剛上傳的照片會先由我們的伺服器提供，AI 也會在讀不到時稍候重試。'],
 ['2.0.871','2026-12-03','Fullstack','返回回到上一步',
  '網站的「返回」改成回到你剛才所在的頁面（例如從探索的商品去代問，返回就回到那件商品和原本的搜尋）；直接打開連結進來時，才回到所屬的上一層。']
];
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
const statuses=r=>r.requests.map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,false);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'進版日誌 (Changelog)'));await shown(page.getByRole('main').getByText('v2.0.877',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=false) {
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
qa('changelog-release-cards',390,good,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'進版日誌 (Changelog)'));
 const order=(await page.getByRole('heading',{level:2}).allTextContents()).map(s=>s.trim());
 for(const [version,date,kind,title,note] of data){
   const h=heading(page,title);await shown(h);
   const card=h.locator('../..');
   for(const t of ['v'+version,date,kind,note])await shown(plain(card,t));
 }
 assert.deepEqual(order.slice(0,3),data.slice(0,3).map(row=>row[3]));
 assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth>document.documentElement.clientWidth),false);
 await snap('released');
 const legacy=heading(page,'Wishlist.ai 二手願望地圖');await shown(legacy);
 const legacyCard=legacy.locator('../..');
 await shown(plain(legacyCard,'驗證案例:'));
 await shown(plain(legacyCard,'server/src/__tests__/integration, mobile/src/__tests__, mobile/ios/WishlistNativeQATests'));
 await shown(plain(legacyCard,'完成 Wishlist.ai 原生雙平台 MVP 與正式後端所需的刊登、探索、願望、聊天、面交及安全基礎建設。'));
 await legacy.scrollIntoViewIfNeeded();await snap('legacy-details');

});
for(const [key,width,from] of [['terms',390,'/terms?qa-return=terms'],['privacy',980,'/privacy?qa-return=privacy']]){
 qa('changelog-returns-to-'+key,width,good,async({page,snap})=>{
   await page.goto(origin+from);
   const entry=page.getByRole('link',{name:'進版日誌',exact:true});
   await shown(entry);assert.equal(await entry.getAttribute('href'),'/changelog');
   await entry.click();await shown(heading(page,'進版日誌 (Changelog)'));
   const back=button(page,'返回');const box=await back.boundingBox();assert(box.width>=44&&box.height>=44);
   if(key==='terms')await snap('from-terms');
   await Promise.all([page.waitForURL(origin+from),back.click()]);
   assert.equal(page.url(),origin+from);
   await shown(entry);
 });
}
