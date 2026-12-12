import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4186);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partner-inquiry');
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmupTimeout=90000;
const fixture={organization:'合成合作商家',contactName:'合成聯絡人',contactEmail:'qa@example.invalid',
  websiteUrl:'',categories:['BOOKS'],estimatedActiveItems:0,updateMethod:'CSV',sampleUrls:[],
  message:'完全合成的本機測試資料',contactConsent:true,companyFax:''};
const api='/api/partner-inquiries';
const inquiryId='22222222-2222-4222-8222-222222222222';
const heading=(page,name)=>page.getByRole('heading',{name,exact:true});
const submit=page=>page.getByRole('button',{name:'送出合作意向',exact:true});
const visible=locator=>locator.waitFor({state:'visible'});
const ready=page=>page.waitForFunction(()=>Array.from(document.querySelectorAll('form button')).some(x=>x.textContent==='送出合作意向'&&!x.disabled));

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
    const snap=async tag=>{ const file=name+'-'+tag+'.png'; await page.screenshot({path:join(output,file),animations:'disabled',mask:[page.locator('a[href^="mailto:"], a[target="_blank"]')]});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
    });
    let sent=null;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname,method=req.method();
      const reject=reason=>{record.unexpected.push(reason);return route.abort('blockedbyclient');};
      if (u.origin!==origin) {record.blockedExternal.push(method+' '+u.origin);return route.abort('blockedbyclient');}
      if(req.headers().authorization||req.headers().cookie)return reject('credentialed local request');
      if(path==='/analytics-frame.html'&&method==='GET')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      const writeCase=name==='partner-receipt' || name==='partner-recover-after-reload';
      const reply=()=>({received:true,...sent,inquiryId,notificationStatus:name==='partner-receipt'?'ACCEPTED':'PENDING'});
      if(path===api && !u.search && method==='POST' && writeCase && !sent){
        let post;
        try{post=req.postDataJSON();}catch{return reject('unparseable mock request');}
        const {clientSubmissionId,requestHash,...body}=post||{};
        if(typeof clientSubmissionId!=='string'||!/^[-a-f0-9]{36}$/.test(clientSubmissionId)||typeof requestHash!=='string'||!/^[a-f0-9]{64}$/.test(requestHash))
          return reject('missing mock journal identity');
        try{assert.deepEqual(body,fixture);}catch{return reject('unexpected mock form payload');}
        sent={clientSubmissionId,requestHash};
        const status=name==='partner-receipt'?201:503;
        record.requests.push({method,path,status,fixtureValidated:true,estimatedActiveItems:body.estimatedActiveItems});
        return route.fulfill({status,json:status===201?reply():{errorCode:'QA_UNAVAILABLE'}});
      }
      if(name==='partner-recover-after-reload'&&method==='GET'&&sent&&!u.search&&
          path===api+'/submissions/'+sent.clientSubmissionId&&req.headers()['x-submission-hash']===sent.requestHash&&record.requests.length===1){
        record.requests.push({method,path:api+'/submissions/:syntheticId',status:200,matchedOriginalIdentity:true});
        return route.fulfill({status:200,json:reply()});
      }
      if(method!=='GET'||path.startsWith('/api/'))return reject('unexpected '+method+' '+path);
      return route.continue();
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>
    !(record.requests.some(r=>r.status===503)&&url===origin+api&&text.includes('503'))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(warmupTimeout);
    for (const [path,label] of [['/partners','讓好物，遇見正在尋找它的人。'],['/partners/inquiry','提出合作意向']]) {
      await page.goto(origin+path,{timeout:warmupTimeout});
      await visible(heading(page,label));
    }
    await ready(page);
    clean(record);
    record.result='PASS';
  } finally {await context.close();}
}
function qa(name,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,390);
    try {
      await run({page,snap,record});
      clean(record);record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
async function fill(page,consent=true) {
  await ready(page);
  for(const [field,value] of Object.entries({organization:fixture.organization,contactName:fixture.contactName,
      contactEmail:fixture.contactEmail,estimatedActiveItems:'0',message:fixture.message}))
    await page.locator('[name='+field+']').fill(value);
  await page.locator('[name=category]').selectOption('BOOKS');
  await page.locator('[name=updateMethod]').selectOption('CSV');
  if(consent)await page.locator('[name=contactConsent]').check();
}
qa('partner-landing-process-return',async({page,snap,record})=>{
  await page.goto(origin+'/partners');
  await visible(heading(page,'讓好物，遇見正在尋找它的人。'));
  await visible(page.getByText('此頁是合作邀請，不表示任何來源已授權、商品已匯入，或 Wishlist.ai 為外站商品的賣家。',{exact:true}));
  await page.getByRole('link',{name:'查看合作方式',exact:true}).click();
  await page.waitForURL(origin+'/partners#cooperation');
  const process=heading(page,'先小量驗證，再決定是否擴大');
  await visible(process);
  await page.waitForFunction(()=>{const r=document.querySelector('#cooperation h2').getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;});
  await snap('process');
  await page.goBack();await page.waitForURL(origin+'/partners');
  await visible(heading(page,'讓好物，遇見正在尋找它的人。'));
  assert.deepEqual(record.requests,[]);
});
for(const [id,label] of [['hero','聯絡 Wishlist.ai'],['footer','提出合作意向']])
 qa('partner-landing-'+id+'-inquiry-back',async({page,snap,record})=>{
   await page.goto(origin+'/partners');
   const link=page.getByRole('link',{name:label,exact:true});
   await link.scrollIntoViewIfNeeded();
   const scrollBefore=await page.evaluate(()=>scrollY);
   await link.click();await page.waitForURL(origin+'/partners/inquiry');
   await visible(heading(page,'提出合作意向'));await ready(page);
   assert.equal(await page.locator('[name=organization]').inputValue(),'');
   await snap('inquiry');
   await page.goBack();await page.waitForURL(origin+'/partners');
   await visible(link);
   await page.waitForFunction(y=>Math.abs(scrollY-y)<=2,scrollBefore);
   assert.deepEqual(record.requests,[]);
 });
qa('partner-consent-required',async({page,snap,record})=>{
  await page.goto(origin+'/partners/inquiry');await fill(page,false);
  await submit(page).click();
  const consent=page.locator('[name=contactConsent]');
  assert.equal(await consent.evaluate(el=>el.validity.valueMissing),true);
  assert.equal(await page.locator('[name=organization]').inputValue(),fixture.organization);
  assert.equal(await heading(page,'合作意向已保存').count(),0);
  assert.deepEqual(record.requests,[]);
  await snap('blocked');
});
qa('partner-receipt',async({page,snap,record})=>{
  await page.goto(origin+'/partners/inquiry');await fill(page);
  await submit(page).click();await visible(heading(page,'合作意向已保存'));
  await visible(page.getByText('收件編號：'+inquiryId,{exact:true}));
  await visible(page.getByText('通知已交付郵件服務，尚不代表收件匣送達。',{exact:true}));
  assert.deepEqual(record.requests.map(x=>[x.method,x.status]),[['POST',201]]);
  await snap('saved');
});
qa('partner-recover-after-reload',async({page,snap,record})=>{
  await page.goto(origin+'/partners/inquiry');await fill(page);
  await submit(page).click();
  await visible(page.getByRole('alert').filter({hasText:'尚未確認收件'}));
  assert.equal(await page.locator('[name=organization]').getAttribute('readonly'),'');
  assert.deepEqual(record.requests.map(x=>[x.method,x.status]),[['POST',503]]);
  await snap('unconfirmed');
  await page.reload();
  await visible(heading(page,'合作意向已保存'));
  await visible(page.getByText('通知尚未確認，資料已保存供管理端追蹤。',{exact:true}));
  assert.deepEqual(record.requests.map(x=>[x.method,x.status]),[['POST',503],['GET',200]]);
  assert.equal(record.requests[1].matchedOriginalIdentity,true);
  await snap('recovered');
});
