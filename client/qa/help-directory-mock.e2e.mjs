import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4221);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'help-directory');
const path='/support';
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
async function setupCase(name,width) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
      }
    });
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'Wishlist.ai 支援與聯絡'));await shown(heading(page,'常用協助'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width);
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
const support='Wishlist.ai 支援與聯絡';
const deletion='刪除 Weesh（Wishlist.ai）帳號與相關資料';
const start=origin+path+'?qa-return=help';
const link=(p,n)=>p.getByRole('link',{name:n,exact:true});
qa('help-directory-guest-and-recovery-link',320,async({page,snap})=>{
 await page.goto(start);await shown(heading(page,support));await shown(heading(page,'常用協助'));
 await shown(heading(page,'需要協助？'));
 await shown(plain(page,'願望、二手刊登、帳號登入與隱私相關協助。'));
 await shown(plain(page,'請按下方按鈕送出問題與回覆用 Email；不必先登入。請勿提供密碼或完整付款資料。'));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
 await snap('help');
 const forgot=link(page.getByRole('main'),'忘記密碼');
 await shown(forgot);await forgot.click();await page.waitForURL(origin+'/forgot-password');
 await shown(page.getByRole('main').locator('form input[type="email"]'));
 await page.goBack();await page.waitForURL(start);await shown(heading(page,support));
});
qa('help-merchant-inquiry-separate-entry',390,async({page})=>{
 await page.goto(start);
 const partner=link(page,'商家合作意向（專用收件表單）');
 await shown(partner);await partner.click();await page.waitForURL(origin+'/partners/inquiry');
 await shown(heading(page,'提出合作意向'));await page.goBack();await page.waitForURL(start);
 await shown(heading(page,support));
});
qa('help-deletion-disclosure-privacy-and-guest-gate',390,async({page,snap})=>{
 await page.goto(start);
 await link(page.getByRole('main'),'刪除帳號與資料').click();
 await page.waitForURL(origin+'/account-deletion');await shown(heading(page,deletion));
 for(const t of [
   '不需要重新安裝 App；可在此網頁登入後提出刪除。此操作只處理目前登入的本人帳號。',
   '帳號、本人願望與刊登、本人發送的訊息將依後台刪除流程處理；共享聊天室會封存，對方自有訊息不因你的要求而刪除。',
   '商品照片與舊資產可能由背景工作後續清理；「帳號已刪除」不代表照片或備份已即時清空。若有透過商店購買的訂閱，請另至購買平台確認取消。',
   '請先以原帳號登入，再在此頁確認刪除影響並提出要求。若忘記密碼，可先使用網頁密碼重設；不需透過 App。'
 ])await shown(plain(page,t));
 const main=page.getByRole('main');
 assert.equal(await main.locator('input[type="password"]').count(),0);
 assert.equal(await button(main,'永久刪除本人帳號').count(),0);
 assert.equal(await link(main,'重設密碼').getAttribute('href'),'/forgot-password');
 await snap('disclosures');
 await link(main,'隱私權政策').click();await page.waitForURL(origin+'/privacy');
 await shown(heading(page,'隱私權政策'));
 await page.goBack();await page.waitForURL(origin+'/account-deletion');
 await link(main,'登入後繼續').click();await page.waitForURL(origin+'/login?next=%2Faccount-deletion');
});
