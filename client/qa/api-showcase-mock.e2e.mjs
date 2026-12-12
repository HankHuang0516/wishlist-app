import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4192);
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:70,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top){
        localStorage.setItem('user-locale','zh-TW');
        const fake={writes:[],settle:null,reject:false,hold:false};
        Object.defineProperty(window,'qaClipboard',{value:fake});
        Object.defineProperty(navigator,'clipboard',{value:{writeText(value){
          fake.writes.push(value);
          if(fake.reject)return Promise.reject(Error('QA clipboard denied'));
          if(fake.hold)return new Promise(resolve=>{fake.settle=resolve;});
          return Promise.resolve();
        }}});
      }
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
        ['/api-showcase','heading','讓 AI Agent 管理你的 願望清單'],
        ['/api-docs','heading','API 文件'],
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
const sh=l=>l.waitFor({state:'visible'});
const h=(p,name)=>p.getByRole('heading',{name,exact:true});
const l=(p,name)=>p.getByRole('link',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});

const publicBase=origin+'/api';
const mainText=(page,value)=>page.locator('main').getByText(value,{exact:true});
qa('api-showcase-clipboard-busy',390,async({page,snap,record})=>{
 await page.goto(origin+'/api-showcase');await sh(h(page,'讓 AI Agent 管理你的 願望清單'));
 await sh(mainText(page,publicBase));await sh(mainText(page,'連結不含登入權限；私有操作需要有效憑證與各端點權限。'));
 const copy=button(page,'複製');
 await page.evaluate(()=>{window.qaClipboard.hold=true;});
 // Two same-tick calls exercise the re-entry guard before DOM updates; the first write remains pending.
 await copy.evaluate(el=>{el.click();el.click();});
 await copy.waitFor({state:'visible'});
 assert.equal(await copy.isDisabled(),true);
 const writes=await page.evaluate(()=>window.qaClipboard.writes.slice());
 assert.deepEqual(writes,[publicBase]);
 await page.evaluate(()=>window.qaClipboard.settle());
 await sh(button(page,'已複製'));
 assert.equal(await button(page,'已複製').isEnabled(),true);
 record.clipboard={writes,disabledWhilePending:true};
 await snap('copied');
});

qa('api-showcase-copy-denied',390,async({page,snap,record})=>{
 await page.goto(origin+'/api-showcase');await sh(button(page,'複製'));
 await page.evaluate(()=>{window.qaClipboard.reject=true;});
 await button(page,'複製').click();
 const error=page.locator('main').getByRole('alert');
 await sh(error);
 assert.equal((await error.textContent()).trim(),'無法複製連結，請選取上方網址自行複製。');
 assert.equal(await button(page,'複製').isEnabled(),true);
 await sh(mainText(page,publicBase));
 record.clipboard={writes:await page.evaluate(()=>window.qaClipboard.writes.slice()),retryEnabled:true};
 assert.deepEqual(record.clipboard.writes,[publicBase]);
 await snap('clipboard-denied');
});

qa('api-showcase-docs-return',390,async({page,snap,record})=>{
 await page.goto(origin+'/api-showcase');await sh(h(page,'讓 AI Agent 管理你的 願望清單'));
 const docs=l(page,'查看完整 API 文件');await sh(docs);
 assert.equal(await docs.getAttribute('href'),'/api-docs');
 await docs.click();await page.waitForURL(origin+'/api-docs');await sh(h(page,'API 文件'));
 await sh(mainText(page,publicBase));await sh(h(page,'📋 願望清單'));await sh(h(page,'👥 社交'));
 const auth=mainText(page,'Authorization: Bearer <JWT_TOKEN>');await sh(auth);
 await sh(mainText(page,'x-api-key: <API_KEY>'));
 const register=mainText(page,'/auth/register').locator('../..');
 const profile=mainText(page,'/users/me').first().locator('../..');
 assert.equal(await register.getByText('🔒 需認證',{exact:true}).count(),0);
 await sh(profile.getByText('🔒 需認證',{exact:true}));
 const note=page.locator('main').getByRole('note');
 await sh(note);assert.match(await note.textContent(),/PAYMENT_VERIFICATION_REQUIRED/);
 await snap('docs');
 await button(page,'返回').click();await page.waitForURL(origin+'/api-showcase');await sh(docs);
 record.navigation=['/api-showcase','/api-docs','/api-showcase'];
});

qa('api-showcase-register',390,async({page,record})=>{
 await page.goto(origin+'/api-showcase');await sh(h(page,'讓 AI Agent 管理你的 願望清單'));
 const register=l(page,'免費註冊');await sh(register);
 assert.equal(await register.getAttribute('href'),'/register');
 await register.click();await page.waitForURL(origin+'/register');await sh(h(page,'建立帳號'));
 assert.equal(await page.locator('#name').inputValue(),'');
 await page.goBack();await page.waitForURL(origin+'/api-showcase');await sh(register);
 record.navigation=['/api-showcase','/register','/api-showcase'];
});
