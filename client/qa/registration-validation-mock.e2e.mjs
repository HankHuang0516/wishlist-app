import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4453);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'registration-validation');
const path="/register";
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',timezoneId:'Asia/Taipei'});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,"建立帳號"));clean(record);assertReads(record);record.result='PASS';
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
const submit=p=>button(p,'建立帳號');
const issue=(p,text)=>p.getByRole('alert').getByText(text,{exact:true});
const name=p=>field(p,'顯示名稱');
const email=p=>field(p,'Email');
const pass=p=>p.locator('#password');
const confirmation=p=>field(p,'再次輸入密碼');
const birthday=p=>field(p,'生日（選填）');
const phone=p=>p.locator('#phoneNumber');
const syntheticEmail='registration-qa@example.invalid';
const dummy='qa-invalid';
async function dummyFields(page){await pass(page).fill(dummy);await confirmation(page).fill(dummy);}
const weak='請使用 8–72 字元、包含英文字母與數字的新密碼；符號限 @$!%*?&。';
async function open(page){
 await page.goto(origin+path);await shown(heading(page,'建立帳號'));
}
qa('required-name-and-email-guard-without-network',390,async({page,snap,record})=>{
 await open(page);
 assert.equal(await name(page).getAttribute('maxlength'),'50');
 assert.equal(await email(page).getAttribute('maxlength'),'254');
 await submit(page).click();
 assert.deepEqual(await name(page).evaluate(el=>({empty:el.validity.valueMissing,focused:el===document.activeElement})),{empty:true,focused:true});
 await name(page).fill('   ');await email(page).fill(syntheticEmail);await dummyFields(page);
 await submit(page).click();
 await shown(issue(page,'顯示名稱需為 1–50 個字元。'));
 await issue(page,'顯示名稱需為 1–50 個字元。').scrollIntoViewIfNeeded();await snap('blank-name');
 await name(page).fill('QA 合成暱稱');await email(page).fill('localinvalid');
 await submit(page).click();
 assert.deepEqual(await email(page).evaluate(el=>({invalid:el.validity.typeMismatch,focused:el===document.activeElement})),{invalid:true,focused:true});
 // The native field allows an address with no dot; the app rejects it before transport.
 await email(page).fill('qa@example');assert.equal(await email(page).evaluate(el=>el.validity.valid),true);
 await submit(page).click();
 await shown(issue(page,'請輸入有效的 Email。'));
 assert.equal(await pass(page).inputValue(),dummy);
 const alert=issue(page,'請輸入有效的 Email。');
 const position=await alert.evaluate(el=>{
   const r=el.getBoundingClientRect(),x=r.left+r.width/2;
   const samples=[r.top+4,r.top+r.height/2,r.bottom-4].map(y=>{
     const hit=document.elementFromPoint(x,y);
     return {y,visible:el.contains(hit),obstruction:el.contains(hit)?null:hit?.closest('header,nav')?.tagName??hit?.tagName??null};
   });
   return {top:r.top,bottom:r.bottom,viewportHeight:innerHeight,samples};
 });
 const fullyVisible=position.top>=0&&position.bottom<=position.viewportHeight&&position.samples.every(s=>s.visible);
 record.viewportObservation={case:'invalid-email-alert-without-manual-scroll',...position,fullyVisible,result:fullyVisible?'OBSERVED_VISIBLE':'FINDING'};
 await snap('after-submit-before-scroll');
 await alert.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap('invalid-email');
});
qa('weak-and-mismatched-placeholder-passwords-stay-local',980,async({page,snap})=>{
 await open(page);await name(page).fill('QA 合成暱稱');await email(page).fill(syntheticEmail);
 await shown(page.getByText('密碼 8–72 字元，包含英文字母與數字；符號限 @$!%*?&。',{exact:true}));
 // Deliberately invalid values, not credentials for any account.
 for(const value of ['A1'+'x'.repeat(71),'1'.repeat(8),'A1xx-xxx']){
  await pass(page).fill(value);await confirmation(page).fill(value);
  await submit(page).click();await shown(issue(page,weak));
 }
 await confirmation(page).fill('not-same');await submit(page).click();
 await shown(issue(page,'兩次新密碼不一致。'));
 assert.equal(await issue(page,weak).count(),0);
 assert.equal(await pass(page).getAttribute('type'),'password');
 assert.equal(await confirmation(page).getAttribute('type'),'password');
 assert.equal(await pass(page).inputValue(),'A1xx-xxx');
 assert.equal(await confirmation(page).inputValue(),'not-same');
 await snap('mismatch');
});
qa('invalid-optional-phone-and-future-birthday-are-not-sent',390,async({page,snap})=>{
 await page.clock.setFixedTime(new Date('2026-12-13T12:00:00Z'));
 await open(page);
 assert.equal(await phone(page).getAttribute('maxlength'),'10');
 assert.equal(await birthday(page).getAttribute('max'),'2026-12-13');
 assert.equal(await phone(page).evaluate(el=>el.required),false);
 assert.equal(await birthday(page).evaluate(el=>el.required),false);
 await name(page).fill('QA 合成暱稱');await email(page).fill(syntheticEmail);
 await phone(page).fill('0100000000');await dummyFields(page);
 await submit(page).click();
 await shown(issue(page,'請輸入 09 開頭的十位台灣手機號碼。'));
 await issue(page,'請輸入 09 開頭的十位台灣手機號碼。').scrollIntoViewIfNeeded();await snap('phone-format');
 await phone(page).clear();
 await birthday(page).fill('2026-12-14');await submit(page).click();
 assert.deepEqual(await birthday(page).evaluate(el=>({future:el.validity.rangeOverflow,focused:el===document.activeElement})),{future:true,focused:true});
 await snap('future-date');
 assert.equal(await pass(page).inputValue(),dummy);
});
