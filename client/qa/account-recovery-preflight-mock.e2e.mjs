import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4440);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'account-recovery-preflight');
const path="/reset-password";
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
    page.on('dialog', dialog=>{record.unexpected.push('unexpected native confirmation'); void dialog.dismiss();});
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) localStorage.setItem('user-locale','zh-TW');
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
const field=(p,name)=>p.getByLabel(name,{exact:true});
function assertReads(record) { assert.deepEqual(record.requests,[]); }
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,"重設密碼"));clean(record);assertReads(record);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width);
    try {
      await run({page,snap,record});
      assertReads(record);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const help=p=>p.getByRole('navigation',{name:'帳號協助'});
const link=(p,name)=>help(p).getByRole('link',{name,exact:true});
const safelyLoaded=p=>p.getByText('連結已載入時仍須確認後提交；不會自動操作或切換登入帳號。連結與密碼不會保存為本機草稿。',{exact:true});
async function buttonHeight(locator) {
 const size=await locator.boundingBox();
 assert(size&&size.height>=44);
}
qa('reset-page-loads-one-placeholder-without-acting',390,async({page,snap})=>{
 await page.goto(origin+'/reset-password?token=qa-placeholder');
 await shown(heading(page,'重設密碼'));
 await shown(page.getByText('確認下方的連結或驗證碼，並設定新密碼。',{exact:true}));
 const code=field(page,'密碼重設連結或驗證碼');
 assert.equal(await code.inputValue(),'qa-placeholder');
 assert.equal(await code.getAttribute('autocomplete'),'off');
 await shown(safelyLoaded(page));
 assert.equal(await code.getAttribute('aria-describedby'),await safelyLoaded(page).getAttribute('id'));
 const first=field(page,'新密碼'),second=field(page,'再次輸入新密碼');
 assert.equal(await first.getAttribute('type'),'password');
 assert.equal(await second.getAttribute('type'),'password');
 for(const f of [first,second]){
  assert.equal(await f.getAttribute('autocomplete'),'new-password');
  assert.equal(await f.inputValue(),'');
 }
 await shown(page.getByText('密碼 8–72 字元，包含英文字母與數字；符號限 @$!%*?&。',{exact:true}));
 await buttonHeight(button(page,'重設密碼'));
 await snap('unsubmitted');
});
qa('two-password-visibility-controls-are-independent-and-do-not-submit',980,async({page,snap})=>{
 await page.goto(origin+'/reset-password');
 const first=field(page,'新密碼'),second=field(page,'再次輸入新密碼');
 const toggle=button(page,'顯示密碼：新密碼');
 await toggle.focus();await toggle.press('Enter');
 const hide=button(page,'隱藏密碼：新密碼');
 assert.equal(await hide.getAttribute('aria-pressed'),'true');
 const box=await hide.boundingBox();assert(box&&box.width>=44&&box.height>=44);
 assert.equal(await first.getAttribute('type'),'text');
 assert.equal(await second.getAttribute('type'),'password');
 await snap('only-first-visible');
 await hide.press('Enter');
 assert.equal(await toggle.getAttribute('aria-pressed'),'false');
 assert.equal(await first.getAttribute('type'),'password');
 assert.equal(await first.inputValue(),'');
 assert.equal(await second.inputValue(),'');
 assert.equal(await link(page,'重新申請密碼重設信').getAttribute('href'),'/forgot-password');
 assert.equal(await link(page,'返回登入').getAttribute('href'),'/login');
});
qa('verification-ignores-two-placeholders-and-guides-to-resend',390,async({page,snap})=>{
 await page.goto(origin+'/verify-email?token=qa-one&token=qa-two');
 await shown(heading(page,'驗證 Email'));
 await shown(page.getByText('確認下方的連結或驗證碼，完成 Email 驗證。',{exact:true}));
 const code=field(page,'Email 驗證連結或驗證碼');
 assert.equal(await code.inputValue(),'');
 assert.equal(await code.getAttribute('autocomplete'),'off');
 await shown(safelyLoaded(page));
 assert.equal(await code.getAttribute('aria-describedby'),await safelyLoaded(page).getAttribute('id'));
 assert.equal(await page.locator('input[type=password]').count(),0);
 await buttonHeight(button(page,'驗證 Email'));
 await snap('no-code-inferred');
 await link(page,'重新寄送驗證信').click();
 await page.waitForURL(origin+'/resend-verification');
 await shown(heading(page,'重新寄送驗證信'));
 await shown(button(page,'寄送驗證信'));
 await snap('resend-without-sending');
});
