import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4496);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'feedback-receipt-recovery');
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
async function setupCase(name,width,locale="zh-TW",options={}) {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled',mask:[page.locator('#feedback-email')]});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale',locale);
    },locale);
    const replies=[...(options.replies||[])];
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
      if(options.fixture && path==='/api/feedback/submissions/'+options.fixture.clientSubmissionId&&!u.search&&headers['x-submission-hash']===options.fixture.requestHash){
        const reply=replies.shift();
        if(!reply){record.unexpected.push('unexpected receipt read');return route.abort();}
        entry.status=reply.status;return route.fulfill({status:reply.status,json:reply.body||{}});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'隱私權政策'));await shown(heading(page,'1. 適用範圍'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale,options) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale,options);
    try {
      await run({page,snap,record,options});
      assert.deepEqual(statuses(record),(options?.replies||[]).map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const content='QA 合成意見，只查舊回執。';
const email='qa-fixture@example.invalid';
const op='44444444-4444-4444-8444-000000000196';
const inbox='55555555-5555-4555-8555-000000000196';
async function seed(p,options,invalid=false){
 await p.goto(origin+path);
 const fixture=await p.evaluate(async({op,content,email,invalid})=>{
  const {config}=await import('/src/config.ts').then(m=>({config:m.API_URL}));
  const {feedbackJournal}=await import('/src/lib/feedbackWeb.ts');
  const {feedbackPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const form=JSON.parse(await feedbackJournal(content,email,null,'zh-TW'));
  form.clientSubmissionId=op;
  if(invalid)form.content='';
  const key=await feedbackPendingKey(config,null);
  await privatePendingStore.save(key,JSON.stringify(form));
  return {clientSubmissionId:form.clientSubmissionId,requestHash:form.requestHash};
 },{op,content,email,invalid});
 options.fixture=fixture;
 for(const r of options.replies||[])if(r.status===200)Object.assign(r.body,fixture);
}
async function stillStored(p){return p.evaluate(async()=>{
 const {API_URL}=await import('/src/config.ts');
 const {feedbackPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
 return !!(await privatePendingStore.get(await feedbackPendingKey(API_URL,null)));
});}
const accepted={status:200,body:{received:true,inquiryId:inbox,notificationStatus:'ACCEPTED'}};
const pending={status:200,body:{received:true,inquiryId:inbox,notificationStatus:'PENDING'}};
const plain=(p,t)=>p.getByText(t,{exact:true});
const read=p=>button(p,'只查核原收件結果');
const dialog=(p,name)=>p.getByRole('dialog',{name,exact:true});
const unsent='尚未確認收件；原內容與識別碼已保留。重開只查核，不會自動重送。';
qa('receipt-recovery-retains-readonly-original-until-confirmed',390,async({page:p,snap,record,options})=>{
 await seed(p,options);
 await button(p,'意見回饋與協助').click();
 const d=dialog(p,'意見回饋');
 await shown(plain(d,unsent));await shown(plain(d,'原操作識別碼：'+op));
 const body=d.locator('#feedback-content'),reply=d.locator('#feedback-email');
 assert.equal(await body.inputValue(),content);
 assert.equal(await reply.inputValue(),email);
 assert.equal(await body.evaluate(el=>el.readOnly),true);
 assert.equal(await reply.evaluate(el=>el.readOnly),true);
 assert(await button(d,'送出').isDisabled());
 await shown(button(d,'明確重試原回饋操作'));
 await snap('readonly-original');
 await button(d,'暫時關閉（保留原操作）').click();
 assert(await stillStored(p));assert.equal(record.requests.length,1);
 await button(p,'意見回饋與協助').click();
 await shown(plain(d,'收件編號：'+inbox));
 await shown(plain(d,'通知已交付郵件服務（不代表收件匣送達）'));
 await p.waitForFunction(async()=>{const {API_URL}=await import('/src/config.ts');const {feedbackPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');return !(await privatePendingStore.get(await feedbackPendingKey(API_URL,null)));});
 assert.equal(await body.count(),0);
 await snap('same-receipt-recovered');
},'zh-TW',{replies:[{status:404},accepted]});
qa('saved-feedback-does-not-claim-pending-notification-arrived',980,async({page:p,snap,record,options})=>{
 await seed(p,options);
 await button(p,'意見回饋與協助').click();
 const d=dialog(p,'意見回饋');
 await shown(plain(d,unsent));
 await read(d).click();
 await shown(plain(d,'收件編號：'+inbox));
 await shown(plain(d,'已保存，請保留收件編號。我們會由人工查閱與回覆。'));
 await shown(plain(d,'收件已保存；通知尚未確認，由管理端追蹤'));
 assert.equal(await plain(d,'通知已交付郵件服務（不代表收件匣送達）').count(),0);
 assert.equal(await d.locator('#feedback-content').count(),0);
 assert.equal(record.requests.length,2);
 await snap('saved-notification-pending');
},'zh-TW',{replies:[{status:503},pending]});
qa('unusable-local-recovery-record-never-dispatches',390,async({page:p,snap,options})=>{
 await seed(p,options,true);
 await button(p,'意見回饋與協助').click();
 const d=dialog(p,'意見回饋'), alert=d.getByRole('alert');
 await shown(alert);
 assert.equal(await alert.innerText(),'尚未安全讀取恢復資料，暫停送出；請重試讀取。');
 assert.equal(await d.locator('#feedback-content').inputValue(),'');
 assert(await button(d,'送出').isDisabled());
 await button(d,'重試安全讀取').click();
 await shown(alert);
 assert(await button(d,'送出').isDisabled());
 assert(await stillStored(p));
 await snap('invalid-record-stays-local');
},'zh-TW',{replies:[]});
