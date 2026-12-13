import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4414);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'api-docs-method-labels');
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
const exact=(root,label)=>root.getByText(label,{exact:true});
async function verifyRows(page,rows) {
  const main=page.getByRole('main');
  for(const [method,url,description,auth,body] of rows){
    const message=exact(main,description);
    await shown(message);
    const row=message.locator('..');
    await shown(exact(row,method));
    const endpoint=exact(row,url);
    await shown(endpoint);
    assert.equal(await endpoint.evaluate(el=>!!el.closest('a,button,form')),false);
    assert.equal(await exact(row,'🔒 需認證').count(),auth?1:0);
    if(body)await shown(exact(row,body));
  }
}
qa('recovery-docs-describe-distinct-steps',390,async({page,snap})=>{
  await page.goto(origin+path);
  await shown(heading(page,'API 文件'));
  await verifyRows(page,[
    ['POST','/auth/login','使用手機或電子信箱登入，取得 JWT。',false,'{ phoneNumber, password }'],
    ['POST','/auth/reset-password','使用郵件連結的一次性 token 重設密碼。',false,'{ token, newPassword }'],
    ['POST','/auth/verify-email','使用郵件 token 驗證電子信箱。',false,'{ token }'],
    ['POST','/auth/resend-verification','重新請求驗證郵件。',false,'{ email }'],
  ]);
  await exact(page,'使用郵件 token 驗證電子信箱。').scrollIntoViewIfNeeded();
  await snap('separate-recovery-steps');
});
qa('wishlist-docs-keep-same-path-methods-distinct',390,async({page,snap})=>{
  await page.goto(origin+path);
  await shown(heading(page,'API 文件'));
  await verifyRows(page,[
    ['GET','/wishlists','讀取我的清單。',true],
    ['POST','/wishlists','建立清單。',true,'{ title, description?, isPublic? }'],
    ['PUT','/wishlists/:id','更新自己的清單。',true,'{ title?, description?, isPublic? }'],
    ['DELETE','/wishlists/:id','刪除自己的清單。',true],
    ['POST','/wishlists/:id/items','新增項目；照片選填。',true,'multipart/form-data: name, price?, notes?, image?'],
    ['PUT','/items/:id','更新項目；欄位依擁有者或認領權限檢查。',true,'{ name?, price?, notes?, isPurchased? }'],
    ['DELETE','/items/:id','刪除自己的項目。',true],
  ]);
  await exact(page,'更新自己的清單。').scrollIntoViewIfNeeded();
  await snap('wishlist-methods');
  await exact(page,'更新項目；欄位依擁有者或認領權限檢查。').scrollIntoViewIfNeeded();
  await snap('item-methods');
});
qa('social-docs-separate-follow-visibility-and-birthdays',980,async({page,snap})=>{
  await page.goto(origin+path);
  await shown(heading(page,'API 文件'));
  await verifyRows(page,[
    ['GET','/users/search?q=:keyword','搜尋用戶；只提供允許公開的資料。',true],
    ['GET','/users/following','讀取我的追蹤名單。',true],
    ['POST','/users/:id/follow','追蹤用戶。',true],
    ['DELETE','/users/:id/follow','取消追蹤。',true],
    ['GET','/users/:id/wishlists','讀取目前公開的清單。',true],
    ['GET','/users/upcoming-birthdays','讀取允許公開的即將到來生日。',true],
  ]);
  await exact(page,'讀取我的追蹤名單。').scrollIntoViewIfNeeded();
  await snap('social-methods');
});
