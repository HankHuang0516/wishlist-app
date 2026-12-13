import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4222);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'terms-read');
const path='/terms';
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'使用者條款 (Terms of Use)'));await shown(heading(page,'1. 同意條款'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const title='使用者條款 (Terms of Use)';
const grouped='贊助、訂閱、行銷額度與代問';
qa('terms-zh-narrow-disclosures',320,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,title));
 const main=page.getByRole('main');
 const outline=['1. 同意條款','2. 服務內容','3. 使用者帳戶與安全','4. 使用者規範','5. 智慧財產權','6. 免責聲明','7. 條款修改','8. 聯絡我們'];
 assert.deepEqual((await main.getByRole('heading',{level:2}).allTextContents()).map(t=>t.trim()),[grouped,...outline]);
 const billing=heading(main,grouped).locator('..');
 await shown(plain(billing,'未訂閱者每週一台灣時間 00:00 重新取得 3 次免費代問，不累積。明確授權的新一輪委託收件才計次；查看、更正同輪與同筆重試不重複計次。收件不保證已送達賣家、在售或成交。'));
 await shown(plain(billing,'請於原付款平台管理訂閱或申請退款。刪除 Wishlist 帳號不會取消平台訂閱；單次贊助不會轉為訂閱。權益須完成後端核實，付款結果不明時請查核原交易。'));
 const conduct=heading(main,outline[3]).locator('..');
 await shown(plain(conduct,'本服務限年滿 18 歲使用。對不當內容及濫用行為採零容忍；違規內容可被移除，濫用者的使用權可被限制或終止。'));
 await shown(plain(conduct,'可在商品詳情檢舉商品，在聊天室檢舉不當內容或對方，並封鎖對方停止新訊息。檢舉交由人工查閱；收件不代表已移除內容。'));
 await shown(plain(conduct,'商品地圖不是使用者即時定位。站內商品的大約位置須由賣家同意才會顯示，最長到這次刊登結束（賣出、下架或到期）；可不顯示或隨時停止。來源圖釘僅為公開地區示意。'));
 await shown(plain(main,'最後更新日期：2026-10-03'));
 const back=button(main,'返回');const hit=await back.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return {width:r.width,height:r.height,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
 });
 assert(hit.width>=44&&hit.height>=44&&hit.hit);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
 await snap('narrow');
});
qa('terms-en-plain-language-and-date',980,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'Terms of Use'));
 const main=page.getByRole('main');
 const billing=heading(main,'Support, subscriptions, credits and inquiries').locator('..');
 await shown(billing.getByText(/Deleting your Wishlist account does not cancel platform subscriptions/));
 await shown(billing.getByText(/Reads, corrections in the same round and exact retries do not count again/));
 await shown(billing.getByText(/Acceptance does not guarantee seller delivery, availability or a transaction/));
 await shown(heading(main,'4. User Conduct'));await shown(heading(main,'8. Contact Us'));
 await shown(plain(main,'Last updated: 2026-10-03'));
 assert.equal(await heading(main,title).count(),0);
 await snap('english');
},'en-US');
qa('terms-back-to-original-help-query',390,async({page})=>{
 const start=origin+'/support?qa-return=terms';
 await page.goto(start);await shown(heading(page,'Wishlist.ai 支援與聯絡'));
 const terms=page.getByRole('contentinfo').getByRole('link',{name:'使用者條款',exact:true});
 await shown(terms);await terms.click();await page.waitForURL(origin+path);await shown(heading(page,title));
 await button(page.getByRole('main'),'返回').click();
 await page.waitForURL(start);await shown(heading(page,'Wishlist.ai 支援與聯絡'));
});
