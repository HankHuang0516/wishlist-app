import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4524);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'feedback-receipt-cleanup');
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg';
      await page.evaluate(async()=>{
        for(const a of document.querySelectorAll('a[href^="mailto:" i]')){
          a.textContent='Email redacted';for(const attr of ['href','title','aria-label'])a.removeAttribute(attr);
        }
        for(const field of document.querySelectorAll('input[type=email],#profile-email')){
          field.value='';field.removeAttribute('placeholder');
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.evaluate(()=>document.body.innerText.includes('@')||
        [...document.querySelectorAll('input,textarea')].some(n=>n.getClientRects().length&&((n.value||'')+(n.placeholder||'')).includes('@'))||
        Boolean(document.querySelector('a[href^="mailto:" i]'))),false,'no email in screenshot DOM');
      await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      if(window===window.top){Object.defineProperty(navigator,'serviceWorker',{value:undefined});localStorage.setItem('user-locale',locale);}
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
      if((options.fixtures??[options.fixture]).filter(Boolean).some(f=>path==='/api/feedback/submissions/'+f.clientSubmissionId&&headers['x-submission-hash']===f.requestHash)&&!u.search){
        const reply=replies.shift();
        if(!reply){record.unexpected.push('unexpected receipt read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;return route.fulfill({status:reply.status,json:reply.body||{}});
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
const accepted=()=>({status:200,body:{received:true,inquiryId:inbox,notificationStatus:'ACCEPTED'}});
const plain=(p,t)=>p.getByText(t,{exact:true});
const read=p=>button(p,'只查核原收件結果');
const dialog=(p,name)=>p.getByRole('dialog',{name,exact:true});
const unsent='尚未確認收件；原內容與識別碼已保留。重開只查核，不會自動重送。';
const nextOp='44444444-4444-4444-8444-000000000224';
const nextContent='QA 合成的後續回饋，只保留它的本機資料。';
const cleanupNotice='原收件結果已確認；本機恢復紀錄尚未清理，只需重試清理。';
const keptNotice='另一份回饋操作仍存在；請重新讀取。';
const loading='正在安全讀取原回饋操作…';
const open=p=>button(p,'意見回饋與協助').click();
async function injectCleanupBoundary(p,mode){
 return p.evaluate(async({mode,nextOp,nextContent,email})=>{
   const {feedbackJournal}=await import('/src/lib/feedbackWeb.ts');
   const {privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const before=privatePendingStore.clear.bind(privatePendingStore);
   const newer=JSON.parse(await feedbackJournal(nextContent,email,null,'zh-TW'));
   newer.clientSubmissionId=nextOp;
   privatePendingStore.clear=async (key,raw)=>{
     privatePendingStore.clear=before;
     if(mode==='failure')throw Error('QA local cleanup failed once');
     await privatePendingStore.clear(key,raw);
     await privatePendingStore.save(key,JSON.stringify(newer));
     return true;
   };
   return {clientSubmissionId:newer.clientSubmissionId,requestHash:newer.requestHash};
 },{mode,nextOp,nextContent,email});
}
function storedOp(p){
 return p.evaluate(async()=>{
   const {API_URL}=await import('/src/config.ts');
   const {feedbackPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const raw=await privatePendingStore.get(await feedbackPendingKey(API_URL,null));
   return raw?JSON.parse(raw).clientSubmissionId:null;
 });
}

qa('successful-receipt-with-local-cleanup-failure-retries-only-cleanup',390,async({page:p,snap,record,options})=>{
 await seed(p,options);await injectCleanupBoundary(p,'failure');await open(p);
 const d=dialog(p,'意見回饋');
 await shown(plain(d,cleanupNotice));
 await shown(plain(d,'收件編號：'+inbox));
 const retry=button(d,'重試清理恢復紀錄');await shown(retry);
 assert.equal(await read(d).count(),0);
 assert.equal(await button(d,'明確重試原回饋操作').count(),0);
 assert.equal(await storedOp(p),op);
 await snap('confirmed-cleanup-pending');
 await retry.click();await retry.waitFor({state:'hidden'});
 assert.equal(await storedOp(p),null);
 await shown(plain(d,'收件編號：'+inbox));
 assert.equal(record.requests.length,1);
 await snap('cleanup-only-complete');
},'zh-TW',{replies:[accepted()]});

qa('confirmed-original-does-not-clear-a-newer-local-feedback-journal',980,async({page:p,snap,record,options})=>{
 await seed(p,options);
 const newer=await injectCleanupBoundary(p,'replacement');
 options.fixtures=[options.fixture,newer];
 await open(p);
 const d=dialog(p,'意見回饋');
 await shown(plain(d,keptNotice));await shown(plain(d,'原操作識別碼：'+nextOp));
 assert.equal(await storedOp(p),nextOp);
 assert.equal(await plain(d,'收件編號：'+inbox).count(),0);
 assert.equal(await button(d,'送出').isDisabled(),true);
 await snap('newer-local-journal-protected');
 await button(d,'重試安全讀取').click();
 await shown(plain(d,unsent));
 assert.equal(await d.locator('#feedback-content').inputValue(),nextContent);
 assert.equal(await d.locator('#feedback-content').evaluate(e=>e.readOnly),true);
 assert.equal(await storedOp(p),nextOp);
 assert.deepEqual(record.requests.map(r=>r.path),[op,nextOp].map(id=>'/api/feedback/submissions/'+id));
},'zh-TW',{replies:[accepted(),{status:404}]});

let release;
const held=new Promise(r=>{release=r;});
qa('opening-retains-recovery-loading-until-original-read-returns',390,async({page:p,snap,options})=>{
 await seed(p,options);
 const d=dialog(p,'意見回饋');
 try{
  await open(p);await shown(plain(d,loading));
  await shown(plain(d,'回覆 Email（未登入時必填）'));
  assert.equal(await d.locator('#feedback-email').isDisabled(),true);
  await snap('safe-read-in-progress');
 }finally{release();}
 await shown(plain(d,'收件編號：'+inbox));
 await plain(d,loading).waitFor({state:'hidden'});
},'zh-TW',{replies:[{...accepted(),wait:held}]});
