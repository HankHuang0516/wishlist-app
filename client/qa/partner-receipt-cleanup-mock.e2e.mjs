import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4497);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partner-receipt-cleanup');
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled',mask:[page.locator('input[type=email], a[href^="mailto:"]')]});record.screens.push(file); };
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
      if(options.fixture && path==='/api/partner-inquiries/submissions/'+options.fixture.clientSubmissionId&&!u.search&&headers['x-submission-hash']===options.fixture.requestHash){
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
const op='44444444-4444-4444-8444-000000000197';
const inbox='55555555-5555-4555-8555-000000000197';
const input={organization:'QA 合成合作商家',contactName:'QA 合成聯絡人',contactEmail:'partner-fixture@example.invalid',
 websiteUrl:'https://example.invalid/qa',categories:['CAMERA'],estimatedActiveItems:0,updateMethod:'CSV',
 sampleUrls:['https://example.invalid/qa-a','https://example.invalid/qa-b'],message:'合成合作說明 1\n合成合作說明 2',contactConsent:true,companyFax:''};
const entry=p=>p.goto(origin+'/partners/inquiry');
async function seed(p,options,locale){
 await p.goto(origin+path);
 const fixture=await p.evaluate(async({op,input,locale})=>{
  const {API_URL}=await import('/src/config.ts');
  const {partnerJournal}=await import('/src/lib/partnerInquiryWeb.ts');
  const {partnerInquiryPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const form=JSON.parse(await partnerJournal(input,locale));
  form.clientSubmissionId=op;
  await privatePendingStore.save(await partnerInquiryPendingKey(API_URL),JSON.stringify(form));
  return {clientSubmissionId:form.clientSubmissionId,requestHash:form.requestHash};
 },{op,input,locale});
 options.fixture=fixture;
 for(const r of options.replies||[])if(r.status===200)Object.assign(r.body,fixture);
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const formField=(p,name)=>p.locator('form [name="'+name+'"]');
const r200=status=>({status:200,body:{received:true,inquiryId:inbox,notificationStatus:status}});
const stored=async p=>p.evaluate(async()=>{
 const {API_URL}=await import('/src/config.ts');
 const {partnerInquiryPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
 return !!(await privatePendingStore.get(await partnerInquiryPendingKey(API_URL)));
});
qa('cleanup-retry-uses-confirmed-receipt-without-reading-again',980,async({page:p,snap,record,options})=>{
 await seed(p,options,'en-US');
 await p.addInitScript(()=>{
  const remove=IDBObjectStore.prototype.delete;
  let failed=false;
  IDBObjectStore.prototype.delete=function(key){
    if(!failed&&this.name==='pending'&&typeof key==='string'&&key.endsWith('.partner-inquiry')){
      failed=true;
      throw new DOMException('QA cleanup is temporarily unavailable','UnknownError');
    }
    return Reflect.apply(remove,this,[key]);
  };
 });
 await entry(p);
 await shown(heading(p,'Partnership inquiry saved'));
 await shown(plain(p,'Receipt number: '+inbox));
 await shown(plain(p,'Notification was accepted by the mail service; inbox delivery is not confirmed.'));
 await shown(p.getByRole('alert').filter({hasText:'Retry cleanup only.'}));
 const cleanup=button(p,'Retry recovery journal cleanup');
 await shown(cleanup);
 assert.equal(await button(p,'Retry original partnership operation').count(),0);
 assert.equal(await button(p,'Send partnership inquiry').count(),0);
 assert(await stored(p));
 await snap('cleanup-only');
 await cleanup.click();
 await cleanup.waitFor({state:'detached'});
 await shown(plain(p,'Receipt number: '+inbox));
 assert.equal(record.requests.length,1);
 assert.equal(await stored(p),false);
 await snap('receipt-kept-after-local-cleanup');
},'en-US',{replies:[r200('ACCEPTED')]});
qa('failed-read-restores-original-fields-and-only-rechecks',390,async({page:p,snap,record,options})=>{
 await seed(p,options,'zh-TW');await entry(p);
 await shown(plain(p,'尚未確認收件；原內容與識別碼已保留。重開只查核，不會自動重送。'));
 await shown(plain(p,'原操作識別碼：'+op));
 for(const name of ['organization','contactName','contactEmail','websiteUrl','message']){
  const field=formField(p,name);
  assert.equal(await field.inputValue(),input[name]);
  assert(await field.evaluate(el=>el.readOnly));
 }
 assert.equal(await formField(p,'sampleUrls').inputValue(),input.sampleUrls.join('\n'));
 assert.equal(await formField(p,'estimatedActiveItems').inputValue(),'0');
 assert.equal(await formField(p,'category').inputValue(),'CAMERA');
 assert(await formField(p,'category').isDisabled());
 assert.equal(await formField(p,'updateMethod').inputValue(),'CSV');
 assert(await formField(p,'updateMethod').isDisabled());
 assert(await formField(p,'contactConsent').isChecked());
 assert(await formField(p,'contactConsent').isDisabled());
 assert(await button(p,'送出合作意向').isDisabled());
 await snap('original-fields-locked');
 await button(p,'只查核原收件結果').click();
 await shown(heading(p,'合作意向已保存'));
 await shown(plain(p,'通知尚未確認，資料已保存供管理端追蹤。'));
 assert.equal(record.requests.length,2);
 await snap('saved-notification-unconfirmed');
},'zh-TW',{replies:[{status:503},r200('UNKNOWN')]});
qa('saved-receipt-removes-journal-but-does-not-open-contact-links',390,async({page:p,snap,record,options})=>{
 await seed(p,options,'en-US');await entry(p);
 await shown(heading(p,'Partnership inquiry saved'));
 await shown(plain(p,'Notification is unconfirmed. The inquiry is saved for the team to track.'));
 await shown(plain(p,'We will reply using your supplied email. Keep this receipt number.'));
 await shown(plain(p,'Receipt number: '+inbox));
 assert.equal(await p.locator('form').count(),0);
 assert.equal(record.requests.length,1);
 await p.waitForFunction(async()=>{const {API_URL}=await import('/src/config.ts');const {partnerInquiryPendingKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');return !(await privatePendingStore.get(await partnerInquiryPendingKey(API_URL)));});
 await snap('receipt-not-delivered-email');
},'en-US',{replies:[r200('FAILED')]});
