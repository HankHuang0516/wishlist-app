import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4214);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'api-docs-navigation');
const path='/api-docs';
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'API 文件'));await shown(heading(page,'Base URL'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const auth='🔒 需認證';
const endpoints=[
 ['POST','/auth/register','註冊帳號；電子信箱必填、手機選填；登入前須完成郵件驗證。',false],
 ['POST','/auth/forgot-password','請求郵件重設連結；回覆不證明收件匣送達。',false],
 ['POST','/auth/verify-otp','保留的舊 OTP 驗證入口；不會寄出密碼重設郵件。',false],
 ['GET','/wishlists/:id','依擁有者與公開權限讀取清單。',true],
 ['GET','/items/:id','依擁有者及目前公開權限讀取項目。',true],
 ['GET','/users/:id/delivery-info','須互相追蹤，且各寄送欄位允許公開。',true],
 ['GET','/users/me','讀取我的資料；不包含金鑰或密碼。',true],
 ['GET','/users/me/transaction-history','讀取帳號原幣別金額與交易狀態。',true],
 ['GET','/users/me/purchases','讀取目前認領項目；不是付款或配送證明。',true],
 ['POST','/ai/analyze-image','分析圖片，檔案上限 5 MB；仍需可用服務及額度。',true],
];
const showcase='查看完整 API 文件';
qa('api-docs-static-reference-at-320',320,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'API 文件'));
 const body=page.getByRole('main');
 for(const name of ['🔑 認證方式','🔐 認證','📋 願望清單','🎁 項目','👥 社交','👤 帳號與 AI 整合','🤖 AI 功能'])
   await shown(heading(body,name));
 for(const [method,url,label,required] of endpoints){
   const description=plain(body,label);await shown(description);
   const row=description.locator('..');
   await shown(plain(row,method));await shown(plain(row,url));
   if(required)await shown(plain(row,auth));
   else assert.equal(await plain(row,auth).count(),0);
 }
 await shown(plain(body,'Authorization: Bearer <JWT_TOKEN>'));await shown(plain(body,'x-api-key: <API_KEY>'));
 await shown(plain(body,origin+'/api'));
 await shown(plain(body,'將下方相對路徑接到此網址，例如 Base URL + /auth/login；不要再次加上 /api。'));
 await shown(plain(body,'下列標示「需認證」的端點接受有效 JWT 或個人 API 金鑰，仍需符合擁有者、公開與互相追蹤等權限。認證區的入口不要求登入。'));
 const note=body.getByRole('note');
 await shown(plain(note,'站內付款與自動配送未開通。付款及訂閱購買入口目前回覆 503 PAYMENT_VERIFICATION_REQUIRED；商品認領不代表已付款。'));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
 const back=await button(body,'返回').boundingBox();assert(back.width>=44&&back.height>=44);
 await snap('narrow');
 await plain(body,endpoints[5][2]).scrollIntoViewIfNeeded();await snap('visibility-labels');
});
qa('api-docs-back-to-exact-showcase-url',390,async({page,snap})=>{
 const start=origin+'/api-showcase?qa-return=docs';
 await page.goto(start);
 const entry=page.getByRole('link',{name:showcase,exact:true});await shown(entry);
 await entry.click();await page.waitForURL(origin+path);await shown(heading(page,'API 文件'));
 await button(page,'返回').click();await page.waitForURL(start);await shown(entry);await snap('showcase-return');
});
qa('api-docs-direct-visit-back-fallback',980,async({page})=>{
 await page.goto(origin+path);await shown(heading(page,'API 文件'));
 const initial=await page.evaluate(()=>history.length);
 await button(page,'返回').click();await page.waitForURL(origin+'/api-showcase');
 await shown(page.getByRole('link',{name:showcase,exact:true}));
 assert.equal(await page.evaluate(()=>history.length),initial);
});
