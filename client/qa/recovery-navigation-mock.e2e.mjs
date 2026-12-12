import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4193);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'qa-evidence');
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmupTimeout=90000;
before(async () => {
  await mkdir(output, {recursive:true});
  // Development render only: no env values or hooks from a user's shell are propagated.
  const env = {PATH:process.env.PATH, HOME:process.env.HOME, VITE_API_URL:origin};
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'], {env, stdio:['ignore','pipe','pipe']});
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
async function setupCase(name,width,replies=[]) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:70,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
    });
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      if (req.method()==='GET' && path==='/api/source-leads/summary' && !u.search) {
        if(req.headers().authorization || req.headers().cookie) {
          record.unexpected.push('credentialed home summary');return route.abort('blockedbyclient');
        }
        record.requests.push({method:'GET',path,fixture:'synthetic disabled catalog',response:'summary'});
        return route.fulfill({status:200,contentType:'application/json',body:'{"count":0,"enabled":false}'});
      }
      if (req.method()==='POST' && path==='/api/auth/resend-verification' && !u.search) {
        const expected='qa-resend@example.invalid';
        const headers=req.headers();
        const reply=replies.shift();
        if(headers.authorization || headers.cookie || req.postData()!==JSON.stringify({email:expected}) || !reply) {
          record.unexpected.push('unexpected resend request');return route.abort('blockedbyclient');
        }
        record.requests.push({method:req.method(),path,fixture:'synthetic email only',response:reply.name});
        if(reply.wait)await reply.wait;
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(reply.body)});
      }
      if (req.method()!=='GET') {record.unexpected.push(req.method()+' '+path);return route.abort('blockedbyclient');}
      // Analytics is out of scope and its isolated sandbox would otherwise attempt a third-party script.
      if (path==='/analytics-frame.html') return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      record.requests.push({method:req.method(),path});
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
async function warmup() {
    const started=Date.now();
    const {page,context,record}=await setupCase('warmup',390);
    warmupRecord=record;
    try {
      page.setDefaultTimeout(warmupTimeout);
      // Warm each tested public entry, including lazy-loaded route modules.
      for(const [route,kind,label] of [
        ['/qa-missing-route','heading','404'],
        ['/','selector','main h1'],
        ['/resend-verification','heading','重新寄送驗證信'],
        ['/login','selector','#identifier'],
      ]){
        await page.goto(origin+route,{timeout:warmupTimeout});
        await (kind==='selector'?page.locator(label):page.getByRole(kind,{name:label,exact:true})).waitFor({state:'visible'});
      }
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      assert.deepEqual(record.consoleErrors,[]);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;throw error;
    } finally {
      record.elapsedMs=Date.now()-started;
      await context.close();
    }
}
function qa(name,width,scenario,replies=[]) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,replies);
    try {
      await scenario({page,snap,record});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.pageErrors,[]);
      assert.deepEqual(record.consoleErrors,[]);
      assert.deepEqual(record.blockedExternal,[]);
      record.result='PASS';
    } catch (e) {record.result='FAIL';record.error=e.message;await snap('failure').catch(()=>{});throw e;}
    finally {evidence.push(record);await context.close();}
  });
}
const sh=l=>l.waitFor({state:'visible'});
const h=(p,name)=>p.getByRole('heading',{name,exact:true});
const l=(p,name)=>p.getByRole('link',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});


const input=page=>page.locator('#recovery-email');
const fixtureEmail='qa-resend@example.invalid';
const validReply={name:'acknowledged',body:{message:'synthetic request acknowledged'}};
const badReply={name:'incomplete',body:{}};
const receipt=page=>page.locator('main').getByText(/已收到請求；若帳號符合條件/);
const attempt=page=>button(page,'寄送驗證信');

qa('missing-page-return-home',390,async({page,snap,record})=>{
 await page.goto(origin+'/qa-missing-route');await sh(h(page,'404'));await sh(h(page,'發生錯誤'));
 const back=button(page,'返回');await sh(back);
 const size=await back.boundingBox();assert.ok(size.width>=44 && size.height>=44);
 await snap('missing');
 const before=await page.evaluate(()=>history.state.idx);assert.equal(before,0);
 await back.click();await page.waitForURL(origin+'/');await sh(page.locator('main h1'));
 record.navigation=['/qa-missing-route','/'];record.historyIndex=await page.evaluate(()=>history.state.idx);
 assert.equal(record.historyIndex,before);
 assert.ok(record.requests.every(r=>r.method==='GET'&&r.path==='/api/source-leads/summary'));
});

let release;
const wait=new Promise(resolve=>{release=resolve;});
qa('resend-one-pending-request',390,async({page,snap,record})=>{
 await page.goto(origin+'/resend-verification');await sh(h(page,'重新寄送驗證信'));
 await input(page).fill(fixtureEmail);
 try {
   // Two same-tick activations while the only response waits.
   await attempt(page).evaluate(el=>{el.click();el.click();});
   await sh(button(page,'確認中…'));
   assert.equal(await button(page,'確認中…').isDisabled(),true);
   assert.equal(await input(page).isDisabled(),true);
   record.pending={buttonDisabled:true,inputDisabled:true};
 } finally { release(); }
 await sh(receipt(page));
 assert.equal(record.requests.length,1);
 await snap('acknowledged');
 await button(page,'重新申請寄信').click();
 await sh(input(page));
 assert.equal(await input(page).inputValue(),fixtureEmail);
 assert.equal(await receipt(page).count(),0);
 assert.equal(record.requests.length,1);
 record.reopenedWithoutSending=true;
},[{...validReply,wait}]);

qa('resend-incomplete-then-manual-retry',390,async({page,snap,record})=>{
 await page.goto(origin+'/resend-verification');await sh(input(page));await input(page).fill(fixtureEmail);
 await attempt(page).click();
 const error=page.locator('main').getByRole('alert');
 await sh(error);assert.match(await error.textContent(),/服務回應不完整，尚未確認成功；不會自動重送/);
 assert.equal(await input(page).inputValue(),fixtureEmail);
 assert.equal(await attempt(page).isEnabled(),true);
 assert.equal(await receipt(page).count(),0);
 assert.equal(record.requests.length,1);
 await snap('incomplete');
 await attempt(page).click();await sh(receipt(page));
 assert.deepEqual(record.requests.map(req=>req.response),['incomplete','acknowledged']);
 assert.equal(await error.count(),0);
},[badReply,validReply]);

qa('resend-return-to-login',390,async({page,record})=>{
 await page.goto(origin+'/resend-verification');await sh(h(page,'重新寄送驗證信'));
 const back=l(page,'返回登入');await sh(back);
 await back.click();await page.waitForURL(origin+'/login');await sh(page.locator('#identifier'));
 assert.equal(await page.locator('#identifier').inputValue(),'');
 record.navigation=['/resend-verification','/login'];
 assert.deepEqual(record.requests,[]);
});
