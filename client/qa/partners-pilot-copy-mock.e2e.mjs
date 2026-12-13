import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4477);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partners-pilot-copy');
const path='/partners';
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
    const record={name,width,locale,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled',mask:[page.locator('a[href^="mailto:"]')]});record.screens.push(file); };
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'讓好物，遇見正在尋找它的人。'));await shown(heading(page,'先小量驗證，再決定是否擴大'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),[]);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,t)=>p.getByRole('link',{name:t,exact:true});
const main=p=>p.getByRole('main');
const hero='讓好物，遇見正在尋找它的人。';

qa('zh-partner-hero-and-source-transaction-terms',390,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(main(page),hero));
 await shown(plain(main(page),'Wishlist.ai 結合願望清單與附近商品探索，邀請二手店、寄賣夥伴和公共拍賣單位， 一起測試有來源、可更新、能導回原站的商品曝光方式。'));
 const source=heading(main(page),'交易方式由來源決定').locator('..');
 await shown(plain(source,'外站商品標明出處並導回原頁；賣家也可自行在 Wishlist.ai 刊登。競標底價不會偽裝成固定售價。'));
 await source.scrollIntoViewIfNeeded();await snap('source-price-is-not-auction-bid');
});
qa('zh-private-review-language-is-separate-from-public-display',980,async({page,snap})=>{
 await page.goto(origin+path+'#cooperation');await shown(heading(main(page),hero));
 const section=page.locator('#cooperation');
 await shown(plain(section,'合作流程'));
 const normalized=s=>s.replace(/\s+/g,' ').trim();
 assert.deepEqual((await section.locator('ol > li').allTextContents()).map(normalized),[
  '01 確認權利與展示方式。 共同核對可用的商品文字、圖片、標示出處和 AI 處理範圍。',
  '02 提供少量在售樣本。 先以可核對的單件商品和更新訊號測試，不批量複製整站。',
  '03 私人預檢與審核。 核對價格、行政區、時效及撤下方式後，才討論是否對外顯示。'
 ]);
 await shown(plain(section,'如為競標，請另提供起標價、目前出價、結標時間與狀態；我們會先確認是否適合以「外站競標」呈現，不套用一般固定售價刊登。'));
 await section.scrollIntoViewIfNeeded();await snap('private-checks-before-public-display');
});
qa('zh-small-pilot-contact-requires-no-marketplace-password',390,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(main(page),hero));
 const pilotTitle=heading(main(page),'歡迎先討論一小批商品');
 await shown(pilotTitle);
 const section=pilotTitle.locator('..');
 await shown(plain(section,'請提供來源名稱、負責窗口、3–10 件真實在售商品範例，以及可使用的圖文與更新方式。試點前會先確認權利與作業範圍，不需要提供賣場密碼。'));
 await shown(plain(section,'Wishlist.AI 的 Hank'));
 const card=link(section,'EClaw 合作名片');
 await shown(card);
 assert.equal(new URL(await card.getAttribute('href')).origin,'https://eclawbot.com');
 assert.equal(await card.getAttribute('target'),'_blank');
 assert.deepEqual((await card.getAttribute('rel')).split(/\s+/).sort(),['noopener','noreferrer']);
 assert.equal(await link(section,'提出合作意向').getAttribute('href'),'/partners/inquiry');
 assert.equal(await section.getByRole('textbox').count(),0);
 await card.scrollIntoViewIfNeeded();
 await snap('pilot-contact-no-password');
});
