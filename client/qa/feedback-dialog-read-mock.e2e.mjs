import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4268);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'feedback-dialog-read');
const path='/privacy';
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
async function setupCase(name,width,locale="zh-TW",failStorage=false) {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({locale,failStorage})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
        if(failStorage){
          const open=IDBFactory.prototype.open;
          window.qaFeedbackStorage={failed:0,opened:0};
          IDBFactory.prototype.open=function(name,...args){
            if(name==='wishlist-private-pending-v1'){
              if(window.qaFeedbackStorage.failed===0){
                window.qaFeedbackStorage.failed++;
                throw new DOMException('QA local storage unavailable','UnknownError');
              }
              window.qaFeedbackStorage.opened++;
            }
            return Reflect.apply(open,this,[name,...args]);
          };
        }
      }
    },{locale,failStorage});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'隱私權政策'));await shown(heading(page,'1. 適用範圍'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale,failStorage) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale,failStorage);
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
const dialog=(page,name)=>page.getByRole('dialog',{name,exact:true});
const focused=loc=>loc.evaluate(el=>el===document.activeElement);
const locked=page=>page.evaluate(()=>document.body.style.overflow==='hidden');
qa('anonymous-footer-opens-and-restores-focus',320,async({page,snap})=>{
  await page.goto(origin+path);
  const opener=button(page.getByRole('contentinfo'),'意見回饋');
  await opener.click();
  const d=dialog(page,'意見回饋');
  await shown(d);
  const close=d.getByRole('button',{name:'關閉',exact:true});
  assert.equal(await close.count(),2);
  await close.first().waitFor();
  const reply=d.getByRole('textbox',{name:'回覆 Email（未登入時必填）',exact:true});
  const body=d.getByRole('textbox',{name:'問題與回饋內容',exact:true});
  await shown(reply);await shown(body);
  await page.waitForFunction(()=>!document.querySelector('#feedback-email').disabled);
  await shown(d.getByText('請勿提供密碼或完整付款資料。結果不明時，先查核原收件結果。',{exact:true}));
  const send=button(d,'送出');await shown(send);assert(await send.isDisabled());
  assert.equal(await d.getAttribute('aria-modal'),'true');
  assert(await locked(page));
  assert.equal(await reply.getAttribute('type'),'email');
  assert.equal(await reply.getAttribute('maxlength'),'254');
  assert.equal(await body.getAttribute('placeholder'),'遇到問題？有功能建議？或只是想聊天？');
  assert.equal(await body.getAttribute('maxlength'),'5000');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  await snap('anonymous');
  await close.last().click();
  await d.waitFor({state:'hidden'});assert(await focused(opener));assert.equal(await locked(page),false);
  await opener.press('Enter');await shown(d);
  await page.waitForFunction(()=>!document.querySelector('#feedback-email').disabled);
  await page.keyboard.press('Escape');
  await d.waitFor({state:'hidden'});assert(await focused(opener));
});
qa('english-header-keyboard-focus-loops-and-no-submission',390,async({page,snap})=>{
  await page.goto(origin+path);
  const opener=button(page,'Feedback and help');
  await opener.focus();await opener.press('Enter');
  const d=dialog(page,'Feedback');
  await shown(d);
  const email=d.getByRole('textbox',{name:'Email (Required for reply)',exact:true});
  const body=d.getByRole('textbox',{name:'Issue or feedback',exact:true});
  const close=d.getByRole('button',{name:'Close',exact:true});
  const send=button(d,'Submit Feedback');await shown(send);
  await page.waitForFunction(()=>!document.querySelector('#feedback-email').disabled);
  assert(await focused(d));
  await page.keyboard.press('Shift+Tab');assert(await focused(close.last()));
  await page.keyboard.press('Tab');assert(await focused(close.first()));
  await page.keyboard.press('Tab');assert(await focused(email));
  await page.keyboard.press('Tab');assert(await focused(body));
  await body.fill('QA local unsent feedback');
  assert(await send.isDisabled(),'anonymous feedback requires reply email');
  await email.fill('qa-fixture@example.invalid');
  assert(await send.isEnabled(),'only enable; do not submit');
  await shown(d.getByText('Never include passwords or full payment details. If the result is unknown, check the original receipt first.',{exact:true}));
  await snap('unsent');
  await close.first().click();await d.waitFor({state:'hidden'});
  assert(await focused(opener));
},'en-US');
qa('local-storage-error-disables-form-until-explicit-reread',390,async({page,snap})=>{
  await page.goto(origin+path);
  await button(page,'意見回饋與協助').click();
  const d=dialog(page,'意見回饋');
  const alert=d.getByRole('alert');
  await shown(alert);
  assert.equal(await alert.innerText(),'尚未安全讀取恢復資料，暫停送出；請重試讀取。');
  const reread=button(d,'重試安全讀取');
  await shown(reread);
  const reply=d.getByRole('textbox',{name:'回覆 Email（未登入時必填）',exact:true});
  assert(await reply.evaluate(el=>el.readOnly));
  assert(await button(d,'送出').isDisabled());
  await snap('local-read-failed');
  await reread.click();
  await alert.waitFor({state:'hidden'});
  await reread.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{const input=document.querySelector('#feedback-email');return !input.disabled&&!input.readOnly;});
  assert.deepEqual(await page.evaluate(()=>window.qaFeedbackStorage),{failed:1,opened:1});
  assert(await button(d,'送出').isDisabled());
  await snap('local-read-recovered');
},'zh-TW',true);
