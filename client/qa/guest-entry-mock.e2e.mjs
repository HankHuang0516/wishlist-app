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
        ['/login','selector','#identifier'],
        ['/register','heading','建立帳號'],
        ['/forgot-password','heading','忘記密碼'],
        ['/terms','heading','使用者條款 (Terms of Use)'],
        ['/privacy','heading','隱私權政策'],
        ['/changelog','heading','進版日誌 (Changelog)'],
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
const sh=l=>l.waitFor({state:'visible'});
const h=(p,name)=>p.getByRole('heading',{name,exact:true});
const l=(p,name)=>p.getByRole('link',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const atScroll=page=>page.evaluate(async()=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  return {y:scrollY,width:innerWidth,document:document.documentElement.scrollWidth};
});
qa('guest-login-forgot-return',390,async({page,snap,record})=>{
 await page.goto(origin+'/login?next=%2Fexplore'); const id=page.locator('#identifier'); await sh(id);
 const target=l(page,'忘記密碼？'); await target.scrollIntoViewIfNeeded();
 const before=await atScroll(page); await target.click(); await page.waitForURL(origin+'/forgot-password');
 await sh(h(page,'忘記密碼')); const email=page.locator('#recovery-email'); await sh(email);
 assert.equal(await email.getAttribute('type'),'email'); assert.equal(await email.inputValue(),'');
 await sh(button(page,'寄送重設連結')); await sh(l(page,'我已有重設連結')); await snap('forgot');
 await page.goBack(); await page.waitForURL(origin+'/login?next=%2Fexplore'); await sh(id);
 assert.equal(await id.inputValue(),''); await sh(target); await snap('login-back');
 const after=await atScroll(page);record.scroll={before,after};assert.deepEqual(after,before);
});
for(const [route,label,heading] of [['/terms','使用條款','使用者條款 (Terms of Use)'],['/privacy','隱私權政策','隱私權政策']])
 qa('guest-register-'+route.slice(1)+'-back',390,async({page,snap,record})=>{
  await page.goto(origin+'/register'); await sh(h(page,'建立帳號'));
  const name=page.locator('#name'); await sh(name);
  const target=page.locator('main').getByRole('link',{name:label,exact:true});
  await target.scrollIntoViewIfNeeded();const before=await atScroll(page);await snap('register');
  await target.click();await page.waitForURL(origin+route);await sh(h(page,heading));await snap('policy');
  await page.goBack();await page.waitForURL(origin+'/register');await sh(name);await sh(target);
  assert.equal(await name.inputValue(),'');await snap('back');
  const after=await atScroll(page);record.scroll={before,after};assert.deepEqual(after,before);
 });
qa('guest-login-register-switch',390,async({page,snap,record})=>{
 await page.goto(origin+'/login');await sh(page.locator('#identifier'));const target=l(page,'註冊');
 await target.scrollIntoViewIfNeeded();const before=await atScroll(page);await target.click();
 await page.waitForURL(origin+'/register');await sh(h(page,'建立帳號'));await sh(page.locator('#name'));await snap('register');
 await page.goBack();await page.waitForURL(origin+'/login');await sh(page.locator('#identifier'));await sh(target);await snap('login');
 const after=await atScroll(page);record.scroll={before,after};assert.deepEqual(after,before);
});

qa('guest-changelog-footer-return',390,async({page,snap,record})=>{
 await page.goto(origin+'/login');await sh(page.locator('#identifier'));
 const target=page.locator('footer a[href="/changelog"]');
 await target.scrollIntoViewIfNeeded();const before=await atScroll(page);
 await target.click();await page.waitForURL(origin+'/changelog');
 await sh(h(page,'進版日誌 (Changelog)'));await sh(page.getByRole('heading',{level:2}).first());
 await sh(page.getByText(/^v\d+\.\d+/).first());await snap('changelog');
 await button(page,'返回').click();await page.waitForURL(origin+'/login');await sh(page.locator('#identifier'));await sh(target);await snap('return');
 const after=await atScroll(page);record.scroll={before,after};assert.deepEqual(after,before);
});
