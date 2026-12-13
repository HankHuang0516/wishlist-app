import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4466);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'api-showcase-permissions');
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
async function setupCase(name,width,locale='zh-TW') {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:70,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top){
        localStorage.setItem('user-locale',locale);
        const fake={writes:[],settle:null,reject:false,hold:false};
        Object.defineProperty(window,'qaClipboard',{value:fake});
        Object.defineProperty(navigator,'clipboard',{value:{writeText(value){
          fake.writes.push(value);
          if(fake.reject)return Promise.reject(Error('QA clipboard denied'));
          if(fake.hold)return new Promise(resolve=>{fake.settle=resolve;});
          return Promise.resolve();
        }}});
      }
    },locale);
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
function qa(name,width,scenario,locale='zh-TW') {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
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
const card=(p,title)=>h(p,title).locator('../..');
const noApi=record=>assert.deepEqual(record.requests,[]);
qa('english-use-cases-keep-permissions-and-purchasing-distinct',980,async({page:p,snap,record})=>{
  await p.goto(origin+'/api-showcase');
  await sh(h(p,'Let an AI agent manage your wishlists'));
  await sh(h(p,'Three ways to use the API'));
  const gift=card(p,'What gift would you like?');
  const friend=card(p,'Looking for a Valentine’s gift?');
  const purchase=card(p,'Buying a gift for a friend?');
  for(const [c,expected] of [
    [gift,['Tell your AI agent','Save wishes to your account. Friends and tools can read only content allowed by its permissions.','Available with the required permissions']],
    [friend,['Unsure what to give?','A tool given your personal key can help read public wishlists. Private data remains subject to account and visibility permissions.','Available with the required permissions']],
    [purchase,['Start with your friend’s public wishlist','Platform payment and automatic delivery are unavailable. Use the original product link to buy from the merchant and confirm delivery separately.','Platform payment and delivery unavailable']]
  ]){
    for(const value of expected)await sh(c.getByText(value,{exact:true}));
  }
  assert.equal(await purchase.getByRole('link').count(),0);
  assert.equal(await purchase.getByRole('button').count(),0);
  noApi(record);
  await h(p,'Three ways to use the API').scrollIntoViewIfNeeded();
  await snap('localized-use-cases');
},'en-US');

qa('trusted-tool-disclaimer-with-no-credentials-copied',390,async({page:p,snap,record})=>{
  await p.goto(origin+'/api-showcase');
  await sh(mainText(p,'API integration with access controls'));
  await sh(mainText(p,'Copy the API link, then get your personal instructions in Settings to authorize a trusted tool.'));
  await sh(mainText(p,'This link grants no login access. Private operations require valid credentials and the permissions of each endpoint.'));
  await sh(mainText(p,publicBase));
  assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[]);
  await button(p,'Copy').click();
  await sh(button(p,'Copied'));
  assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[publicBase]);
  await snap('endpoint-only');
  await sh(h(p,'Ready to get started?'));
  await sh(mainText(p,'Create an account and get instructions containing your personal key in Settings. Share only with a trusted tool.'));
  assert.equal(await l(p,'Register free').getAttribute('href'),'/register');
  assert.equal(await l(p,'View full API docs').getAttribute('href'),'/api-docs');
  noApi(record);
},'en-US');

qa('late-clipboard-success-does-not-change-new-showcase-visit',390,async({page:p,snap,record})=>{
  await p.goto(origin+'/api-showcase');
  await p.evaluate(()=>{window.qaClipboard.hold=true;});
  await button(p,'複製').click();
  await p.waitForFunction(()=>window.qaClipboard.writes.length===1);
  assert(await button(p,'複製').isDisabled());
  await l(p,'查看完整 API 文件').click();
  await sh(h(p,'API 文件'));
  await p.evaluate(async()=>{window.qaClipboard.settle();await Promise.resolve();});
  assert.equal(await p.getByText('已複製',{exact:true}).count(),0);
  await p.goBack();
  await sh(h(p,'讓 AI Agent 管理你的 願望清單'));
  await sh(button(p,'複製'));
  assert(await button(p,'複製').isEnabled());
  assert.equal(await p.getByText('已複製',{exact:true}).count(),0);
  assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[publicBase]);
  await snap('old-write-not-carried-forward');
  noApi(record);
});
