import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4563);
assert(Number.isInteger(port) && port > 1024 && port < 65535);
const origin = 'http://127.0.0.1:' + port;
const invalidOrigin='http://127.0.0.1:'+(port+1);
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'api-showcase-release-and-pending');
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const vite=[];
let browser, viteLog = '', warmupRecord;
const warmupTimeout=90000;
before(async () => {
  await mkdir(output, {recursive:true});
  // Development render only: no env values or hooks from a user's shell are propagated.
  async function startVite(host,n,suffix=''){
    let log='';
    const env={PATH:process.env.PATH,HOME:process.env.HOME,VITE_API_URL:host+suffix};
    const child=spawn(process.execPath,['node_modules/vite/bin/vite.js','--mode','dispatch18-mock','--host','127.0.0.1','--port',String(n),'--strictPort'],{env,stdio:['ignore','pipe','pipe']});
    vite.push(child);
    for(const stream of [child.stdout,child.stderr]) stream.on('data',d=>{log+=d;viteLog+=d;});
    const end=Date.now()+30000;
    while(!log.includes(host)){
      if(child.exitCode!=null||Date.now()>end)throw Error('Vite did not start: '+log);
      await new Promise(r=>setTimeout(r,100));
    }
  }
  await startVite(origin,port);
  await startVite(invalidOrigin,port+1,'/__qa_invalid_base');
  browser = await chromium.launch({
    headless:true,
    ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),
    args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1']
  });
  await warmup();
}, {timeout:150000});
after(async () => {
  try { await browser?.close(); } finally {for(const child of vite)child.kill('SIGTERM');}
  await writeFile(join(output,'vite.log'),viteLog);
  if(warmupRecord)await writeFile(join(output,'warmup.json'),JSON.stringify(warmupRecord,null,2)+'\n');
  await writeFile(join(output,'result.json'),JSON.stringify(evidence,null,2)+'\n');
});
async function setupCase(name,width,locale='zh-TW',host=origin) {
    const context=await browser.newContext({viewport:{width,height:490},locale});
    const page=await context.newPage();
    const record={name,width,locale,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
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
      if (u.origin!==host) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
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
function qa(name,width,scenario,locale='zh-TW',host=origin) {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale,host);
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
const sh=el=>el.waitFor({state:'visible'});
const main=p=>p.getByRole('main');
const title=p=>main(p).getByRole('heading',{name:'讓 AI Agent 管理你的 願望清單',exact:true});
const tx=(p,text)=>main(p).getByText(text,{exact:true});
const btn=(p,name)=>main(p).getByRole('button',{name,exact:true});
const link=(p,name)=>main(p).getByRole('link',{name,exact:true});
const writes=p=>p.evaluate(()=>window.qaClipboard.writes);
const copied=p=>main(p).getByRole('status').filter({hasText:'已複製'});
const base=origin+'/api';
async function reach(el){
 await sh(el);
 const pos=await el.evaluate(e=>{
   const from=scrollY;
   e.scrollIntoView({block:'center',behavior:'instant'});
   const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
   return {x,y,from,to:scrollY,hit:e.contains(document.elementFromPoint(x,y))};
 });
 assert(pos.hit,'control must receive pointer input');
 return pos;
}
async function hold(page,el,check){
 const pos=await reach(el);
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();
 try{await new Promise(r=>setTimeout(r,550));await check();}
 finally{await page.mouse.up();}
}
qa('copy-activates-on-release-and-permission-copy-stays-visible',390,async({page,snap})=>{
 await page.goto(origin+'/api-showcase');await sh(title(page));
 await sh(tx(page,base));
 await sh(tx(page,'連結不含登入權限；私有操作需要有效憑證與各端點權限。'));
 await sh(tx(page,'提供個人金鑰的工具可協助讀取公開清單；私人資料仍受帳號與公開權限限制。'));
 const copy=btn(page,'複製');
 await hold(page,copy,async()=>assert.deepEqual(await writes(page),[]));
 await sh(copied(page));assert.deepEqual(await writes(page),[base]);
 await snap('copy-confirmed-with-permissions');
 await page.reload();await sh(title(page));await btn(page,'複製').click();
 await sh(copied(page));assert.deepEqual(await writes(page),[base]);
});
for(const [name,width,label,path] of [
 ['registration-during-copy-and-press-release',390,'免費註冊','/register'],
 ['docs-during-copy-and-press-release',980,'查看完整 API 文件','/api-docs'],
]){
 qa(name,width,async({page,snap,record})=>{
   const start=origin+'/api-showcase?qa-navigation='+name,dest=origin+path;
   await page.goto(start);await sh(title(page));
   await page.evaluate(()=>{window.qaClipboard.hold=true;});
   await btn(page,'複製').click();
   await page.waitForFunction(()=>window.qaClipboard.writes.length===1&&typeof window.qaClipboard.settle==='function');
   assert(await btn(page,'複製').isDisabled());
   const action=link(page,label);
   await hold(page,action,async()=>{
     assert.equal(page.url(),start);
     assert(await btn(page,'複製').isDisabled());
     assert.deepEqual(await writes(page),[base]);
   });
   await page.waitForURL(dest);
   const ready=path==='/register'?main(page).locator('input[type=password]').first():
       main(page).getByRole('heading',{name:'API 文件',exact:true});
   await sh(ready);
   await page.evaluate(()=>{window.qaClipboard.settle();window.qaClipboard.hold=false;});
   assert.equal(await copied(page).count(),0);
   if(path==='/register'){
     assert.equal(await ready.inputValue(),'');
     // Evidence is the still-active sign-up link after returning, without a filled user form.
     await page.goBack();await page.waitForURL(start);await sh(title(page));
     await reach(link(page,label));await snap('registration-cta-after-return');
   }else{
     await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
     const back=btn(page,'返回');
     const point=await reach(back);
     assert(point.from>0&&point.to<point.from,'scrolled back to the docs return button');
     await snap('docs-back-reachable');
     record.docsReturn=point;
     await back.click();await page.waitForURL(start);await sh(title(page));
   }
   assert.equal(await copied(page).count(),0);
   assert(await btn(page,'複製').isEnabled());
   await link(page,label).click();await page.waitForURL(dest);await sh(ready);
   await page.goBack();await page.waitForURL(start);await sh(title(page));
   assert.deepEqual(await writes(page),[base]);
 });
}
qa('invalid-showcase-base-never-copies',390,async({page,snap})=>{
 await page.goto(invalidOrigin+'/api-showcase');await sh(title(page));
 const note=tx(page,'API 網址目前無法使用。');
 const copy=btn(page,'複製');
 await sh(note);assert(await copy.isDisabled());
 // Disabled buttons may use pointer-events:none; click their geometric location, not a forced event.
 await note.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const box=await copy.boundingBox();assert(box);
 const point={x:box.x+box.width/2,y:box.y+box.height/2};
 assert(point.x>0&&point.x<390&&point.y>0&&point.y<490);
 await page.mouse.click(point.x,point.y);
 assert.deepEqual(await writes(page),[]);
 assert.equal(await copied(page).count(),0);
 assert.equal((await main(page).innerText()).includes('__qa_invalid_base'),false);
 await snap('invalid-base-copy-disabled');
},'zh-TW',invalidOrigin);
