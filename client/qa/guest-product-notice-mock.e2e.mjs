import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4178);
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
    const snap=async tag=>{ const file=name+'-'+tag+'.png'; await page.screenshot({path:join(output,file),animations:'disabled'});record.screens.push(file); };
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
      if (req.method()!=='GET'||req.headers().authorization||req.headers().cookie) {record.unexpected.push(req.method()+' '+path);return route.abort('blockedbyclient');}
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
        ['/login','selector','#identifier'],
        ['/register','heading','建立帳號'],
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
function qa(name,width,scenario) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width);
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
const key='wishlist.web-product-notice.v1';
const title='Weesh → Wishlist.ai：帳號與資料說明';
const remember='我了解，記住這份說明';
const oneVisit='這次繼續，不記住';
const revision='weesh-to-wishlist-2026-09';
const sh=l=>l.waitFor({state:'visible'});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const details=p=>p.locator('details').filter({hasText:title});
const summary=p=>details(p).locator('summary');
const storage=p=>p.evaluate(key=>localStorage.getItem(key),key);
async function mark(p,present) {
  const v=summary(p).getByText('（尚未確認）',{exact:true});
  await v.waitFor({state:present?'attached':'detached'});
}
async function open(p) {
  await summary(p).click();
  await sh(button(p,remember));
}
async function closed(p) {
  await button(p,remember).waitFor({state:'hidden'});
  assert.equal(await details(p).evaluate(el=>el.open),false);
}
qa('notice-is-optional-and-explains-migration',390,async({page,snap})=>{
  await page.goto(origin+'/register');
  await sh(page.locator('#name'));
  await mark(page,true);
  await closed(page);
  assert.equal(await storage(page),null);
  await open(page);
  for(const t of [
   'Weesh 已改版為 Wishlist.ai，加入附近商品地圖、商品聊天室與面交預約。',
   '新版使用 Wishlist.ai 帳號系統，不會自動匯入舊 Weesh 帳號或資料，也不代表已完成舊資料遷移。已有 Wishlist.ai 帳號請直接登入，既有 Wishlist.ai 願望不需重新建立；沒有帳號再註冊。',
   '確認這份說明不會建立帳號、匯入資料或接受隱私政策與使用條款。瀏覽器只記住說明版本與網站，不含帳號或登入資料；不確認也可以直接使用上方的登入／註冊表單。'
  ])await sh(details(page).getByText(t,{exact:true}));
  await snap('optional-migration-information');
  await summary(page).click();await closed(page);await mark(page,true);
  assert.equal(await storage(page),null);
});
qa('saved-notice-checks-revision-and-origin',980,async({page,snap})=>{
  await page.goto(origin+'/login');
  await sh(page.locator('#identifier'));
  for(const saved of [{version:1,revision:'outdated',apiBase:origin},{version:1,revision,apiBase:'https://example.invalid'}]){
    await page.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify(v)),[key,saved]);
    await page.reload();await mark(page,true);
  }
  await open(page);
  await button(page,remember).click();await closed(page);await mark(page,false);
  assert.deepEqual(JSON.parse(await storage(page)),{version:1,revision,apiBase:origin});
  await page.goto(origin+'/register');
  await sh(page.locator('#name'));
  await closed(page);await mark(page,false);
  await snap('remembered-on-registration');
});
qa('unconfirmed-storage-remains-visit-only',390,async({page,snap})=>{
  await page.goto(origin+'/login');
  await open(page);
  await page.evaluate(key=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(this===localStorage&&k===key)return; // Simulate a silent non-persistent write.
      return original.call(this,k,v);
    };
  },key);
  await button(page,remember).click();
  await sh(details(page).getByRole('status').getByText(/無法確認此瀏覽器是否記住說明/));
  await mark(page,true);
  assert.equal(await storage(page),null);
  await snap('unconfirmed-write');
  await button(page,oneVisit).click();await closed(page);await mark(page,false);
  await page.getByRole('link',{name:'註冊',exact:true}).click();
  await page.waitForURL(origin+'/register');await closed(page);await mark(page,false);
  assert.equal(await storage(page),null);
  await page.reload();await mark(page,true);
  await snap('new-visit-asks-again');
});
