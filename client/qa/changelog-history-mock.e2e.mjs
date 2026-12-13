import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4267);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-history');
const path='/changelog';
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
async function setupCase(name,width,locale="zh-TW") {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
      }
    },locale);
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path==='/api/source-leads/summary' && !u.search) {
        entry.status=200;
        return route.fulfill({json:{enabled:true,count:0}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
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
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'進版日誌 (Changelog)'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale,expected=[]) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
    try {
      await run({page,snap,record});
      assert.deepEqual(record.requests.map(({path,status})=>[path,status]),expected);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const card=(page,title)=>heading(page.getByRole('main'),title).locator('../..');
const release=async(p,title,version,date,type)=>{
  const c=card(p,title);
  await shown(heading(c,title));
  for(const text of [version,date,type])await shown(plain(c,text));
  return c;
};
qa('release-notes-wrap-at-320',320,async({page,snap})=>{
  await page.goto(origin+path);
  const copy=[
    ['AI 額度用完時，按下去之前就會看到滿載說明','v2.0.875','2026-12-04','Fullstack',[
      '行銷小助手、拍照刊登的 AI 辨識和願望照片辨識，在 AI 額度用完或忙線時，按鈕旁會先寫「滿載」和從幾點開始；工作會留在排隊，恢復後自動接著做，不用重新按，並寫明次數怎麼算。',
    ]],
    ['商品可以一直顯示在地圖上，地點也更好選','v2.0.874','2026-12-04','Fullstack',[
      '勾選在地圖顯示後，商品的大約位置（約 2 公里範圍）會顯示到這次刊登結束（賣出、下架或到期）；延長刊登會一起延長，隨時可以在「我的商品」停止。',
      '已上架的商品可以改地點；改地點時要在同一個畫面勾選，新位置才會在地圖顯示。',
      '選地點時，路名或地標搜尋、縣市與行政區選單、地圖上的大頭針三者會一起移動；淡藍色圓圈標出買家看得到的大約範圍。',
    ]],
    ['AI 排隊會顯示前面幾件和大約多久','v2.0.873','2026-12-04','Fullstack',[
      '拍照刊登的 AI 辨識和行銷小助手排隊時，會顯示前面還有幾件、大約多久完成；AI 服務暫停或連不上時，會寫從幾點開始，恢復後自動接著做，不用重新按。',
      '行銷小助手的生圖服務暫時沒有額度時，工作會留在排隊等恢復，不再直接失敗；一天內沒有恢復才停止，不扣次數。沒有完成時會寫原因。',
      '網頁的「已儲存」改成狀態文字；有一件商品正在儲存時，其他會被擋下的按鈕會先停用。辨識 3 次都沒有成功的照片不再顯示「重新辨識」。',
    ]],
  ];
  let last=-1;
  for(const [title,version,date,type,lines] of copy){
    const c=await release(page,title,version,date,type);
    const y=await c.evaluate(el=>el.getBoundingClientRect().top+scrollY);
    assert(y>last,'adjacent release cards must be newest first');last=y;
    for(const line of lines){
      const text=plain(c,line);
      await shown(text);
      // Check the text's actual line boxes, not only the clipped card/document widths.
      const wraps=await text.evaluate(el=>{
        const range=document.createRange();range.selectNodeContents(el);
        const r=[...range.getClientRects()];
        return r.length>1&&r.every(b=>b.left>=0&&b.right<=innerWidth+.5);
      });
      assert(wraps,'release description must wrap entirely within the viewport');
    }
    await c.scrollIntoViewIfNeeded();await snap(version);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
});
qa('long-archive-retains-launch-release',980,async({page,snap})=>{
  await page.goto(origin+path);
  const main=page.getByRole('main');
  await shown(heading(main,'進版日誌 (Changelog)'));
  const headings=main.getByRole('heading',{level:2});
  assert((await headings.count())>=40,'older releases should remain part of the archive');
  const c=await release(page,'Wishlist.ai 二手願望地圖','v2.0.0','2026-09-22','Fullstack');
  for(const text of [
    '新增新品／二手商品地圖、搜尋、篩選與願望清單交叉配對。',
    '新增商品刊登、實拍照片、選填失效日（未填預設 30 天）與刊登狀態管理。',
    '新增買賣雙方聊天、面交提議與雙方確認流程。',
    '強化帳號工作階段撤銷、刪除復原、管理權限、檢舉與商品審核流程。',
    '新增 iOS／Android 原生 App API、隔離整合測試與媒體清理機制。',
  ])await shown(plain(c,text));
  await c.scrollIntoViewIfNeeded();await snap('launch');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),980);
});
qa('direct-entry-back-replaces-with-home',390,async({page,snap})=>{
  await page.goto(origin+path+'?qa-direct=1');
  await shown(heading(page,'進版日誌 (Changelog)'));
  const before=await page.evaluate(()=>history.length);
  const summary=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/source-leads/summary'&&r.status()===200);
  await button(page.getByRole('main'),'返回').click();
  await page.waitForURL(origin+'/');await summary;
  await shown(heading(page,'整理你的願望。'));
  assert.equal(await page.evaluate(()=>history.length),before);
  const link=page.getByRole('contentinfo').getByRole('link',{name:'進版日誌',exact:true});
  await link.click();await page.waitForURL(origin+path);
  await shown(heading(page,'進版日誌 (Changelog)'));
  await snap('reopened');
},'zh-TW',[['/api/source-leads/summary',200]]);
