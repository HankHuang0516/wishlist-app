import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4550);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'api-showcase-short-viewport');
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
    const context=await browser.newContext({viewport:{width,height:600},locale});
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
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      if(window===window.top){
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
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
async function scrollAndHit(entry){
 const pos=await entry.evaluate(el=>{
   const before=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
   return {before,after:scrollY,hit:hit!==null&&el.contains(hit)};
 });
 assert(pos.hit,'the button or link is not covered after scrolling');
 return pos;
}
const zhTitle='讓 AI Agent 管理你的 願望清單';
qa('traditional-hero-and-clipboard-refusal-leave-endpoint-readable',390,async({page:p,snap,record})=>{
 await p.goto(origin+'/api-showcase');
 const title=h(p,zhTitle);
 await sh(title);
 assert.match(await title.innerText(),/^讓 AI Agent 管理你的\s+願望清單$/);
 await sh(title.getByText('願望清單',{exact:true}));
 await sh(mainText(p,'🔗 API 端點'));
 const address=p.locator('main code').filter({hasText:publicBase});
 const copy=button(p,'複製');
 await p.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const position=await scrollAndHit(copy);
 assert(position.after<position.before);
 await p.evaluate(()=>{window.qaClipboard.reject=true;});
 await copy.click();
 await sh(p.getByRole('alert').filter({hasText:'無法複製連結，請選取上方網址自行複製。'}));
 await sh(address);
 assert.equal(await address.innerText(),publicBase);
 assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[publicBase]);
 assert.equal(await p.getByRole('status').filter({hasText:'已複製'}).count(),0);
 record.clipboard={attempts:1,copied:false,manualEndpointVisible:true};
 await snap('copy-refused-keeps-address');
 noApi(record);
});
qa('pending-clipboard-attempt-does-not-accept-another-click',980,async({page:p,snap,record})=>{
 await p.goto(origin+'/api-showcase');
 await sh(h(p,zhTitle));
 await p.evaluate(()=>{window.qaClipboard.hold=true;});
 const copy=button(p,'複製');
 await copy.click();
 await p.waitForFunction(()=>window.qaClipboard.writes.length===1&&document.querySelector('main button:disabled')!==null);
 assert.equal(await copy.isDisabled(),true);
 const box=await copy.boundingBox();assert(box);
 await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
 assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[publicBase]);
 assert.equal(await p.getByRole('status').filter({hasText:'已複製'}).count(),0);
 await p.evaluate(()=>window.qaClipboard.settle());
 await sh(p.getByRole('status').filter({hasText:'已複製'}));
 assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[publicBase]);
 await snap('one-completed-local-clipboard-write');
 noApi(record);
});
qa('scrolled-cta-single-click-and-immediate-back-preserve-showcase',390,async({page:p,snap,record})=>{
 const start=origin+'/api-showcase?qa-cta=1';
 await p.goto(start);
 for(const [label,target] of [['免費註冊','/register'],['查看完整 API 文件','/api-docs']]){
   await sh(h(p,zhTitle));
   await p.evaluate(()=>window.scrollTo(0,0));
   const entry=l(p,label);
   const pos=await scrollAndHit(entry);assert(pos.after>pos.before);
   assert.equal(await entry.getAttribute('href'),target);
   await entry.click();await p.waitForURL(origin+target);
   await p.goBack();await p.waitForURL(start);await sh(h(p,zhTitle));
   await p.goForward();await p.waitForURL(origin+target);
   if(target==='/api-docs')await sh(h(p,'API 文件'));
   else {
     const el=p.locator('main input[type="password"]').first();await sh(el);
     assert.equal(await el.inputValue(),'');
   }
   await p.goBack();await p.waitForURL(start);
 }
 await sh(h(p,zhTitle));
 await scrollAndHit(l(p,'查看完整 API 文件'));
 await snap('cta-available-after-return');
 noApi(record);
});
