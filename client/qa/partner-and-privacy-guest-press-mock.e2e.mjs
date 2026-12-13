import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4565);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partner-and-privacy-guest-press');
const path="/partners";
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
async function setupCase(name,width,locale="zh-TW") {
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
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale',locale);
      }
    },locale);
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'讓好物，遇見正在尋找它的人。'));await shown(heading(page,'先小量驗證，再決定是否擴大'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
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
const main=p=>p.getByRole('main');
const link=(p,label)=>main(p).getByRole('link',{name:label,exact:true});
const headingAt=(p,text)=>main(p).getByRole('heading',{name:text,exact:true});
const hero='讓好物，遇見正在尋找它的人。';
const deletion='刪除 Weesh（Wishlist.ai）帳號與相關資料';
async function position(el){
 await shown(el);
 const pt=await el.evaluate(e=>{
   e.scrollIntoView({block:'center',behavior:'instant'});
   const points=[...e.getClientRects()].filter(r=>r.width>0&&r.height>0)
     .map(r=>({x:r.x+r.width/2,y:r.y+r.height/2}));
   return points.find(({x,y})=>e.contains(document.elementFromPoint(x,y)))||null;
 });
 assert(pt,'pointer hits a visible part of the link');
 return pt;
}
async function heldPress(page,entry,start){
 const pt=await position(entry);
 const before=await page.evaluate(()=>({length:history.length,scroll:scrollY}));
 await page.mouse.move(pt.x,pt.y);await page.mouse.down();
 try{
   await new Promise(r=>setTimeout(r,550));
   assert.equal(page.url(),start,'URL does not change until release');
   assert.equal(await page.evaluate(()=>history.length),before.length);
 }finally{await page.mouse.up();}
 return before.scroll;
}
async function routeCycle(page,entry,start,dest,ready,startReady,takePhoto){
 await heldPress(page,entry,start);
 await page.waitForURL(dest);await shown(ready);
 await takePhoto?.();
 await page.goBack();await page.waitForURL(start);await shown(startReady);
 await position(entry);await entry.click();await page.waitForURL(dest);
 await page.goBack();await page.waitForURL(start);await shown(startReady);
}
qa('partner-anchor-and-inquiry-links-activate-on-release',390,async({page,snap})=>{
 const start=origin+'/partners?qa=press';
 await page.goto(start);await shown(headingAt(page,hero));
 const anchor=link(page,'查看合作方式'), hash=start+'#cooperation';
 const coop=headingAt(page,'先小量驗證，再決定是否擴大');
 assert.equal(await anchor.getAttribute('href'),'#cooperation');
 const from=await heldPress(page,anchor,start);
 await page.waitForURL(hash);await shown(coop);
 await page.waitForFunction(n=>scrollY>n,from);
 assert.equal(await coop.locator('section').count(),0);
 assert.equal(await coop.evaluate(e=>e.closest('section')?.id),'cooperation');
 await coop.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap('same-page-cooperation');
 await page.goBack();await page.waitForURL(start);await shown(headingAt(page,hero));
 await anchor.click();await page.waitForURL(hash);
 await page.goBack();await page.waitForURL(start);
 for(const label of ['聯絡 Wishlist.ai','提出合作意向']){
   const entry=link(page,label);
   await routeCycle(page,entry,start,origin+'/partners/inquiry',
     headingAt(page,'提出合作意向'),headingAt(page,hero),async()=>{
       const form=main(page).locator('form');
       await shown(form.locator('input[name=organization]'));
       assert.equal(await form.locator('input[name=organization]').inputValue(),'');
       assert.equal(await page.getByText('合作意向已保存',{exact:true}).count(),0);
       if(label==='提出合作意向')await snap('inquiry-not-submitted');
     });
 }
});
qa('guest-deletion-next-steps-activate-on-release',390,async({page,snap})=>{
 const start=origin+'/account-deletion?qa=guest-press';
 await page.goto(start);
 const title=headingAt(page,deletion);await shown(title);
 const login=link(page,'登入後繼續'), reset=link(page,'重設密碼'), policy=link(page,'隱私權政策');
 await routeCycle(page,policy,start,origin+'/privacy',headingAt(page,'隱私權政策'),title);
 await routeCycle(page,login,start,origin+'/login?next=%2Faccount-deletion',
   main(page).locator('input[type=password]').first(),title,async()=>{
     assert.equal(new URL(page.url()).searchParams.get('next'),'/account-deletion');
     assert.equal(await main(page).locator('input[type=password]').first().inputValue(),'');
   });
 await routeCycle(page,reset,start,origin+'/forgot-password',
   main(page).locator('#recovery-email'),title,async()=>{
     assert.equal(await main(page).locator('#recovery-email').inputValue(),'');
   });
 assert.equal(await main(page).locator('input[type=password]').count(),0);
 await position(login);await snap('guest-choices-no-deletion');
});
qa('traditional-privacy-links-distinguish-deletion-and-support',980,async({page,snap})=>{
 const start=origin+'/privacy?qa=zh-press';
 await page.goto(start);
 const title=headingAt(page,'隱私權政策');await shown(title);
 const remove=link(page,'在網頁提出刪除帳號與相關資料的要求');
 const support=link(page,'支援頁面');
 await position(remove);await snap('traditional-privacy-links');
 await routeCycle(page,remove,start,origin+'/account-deletion',headingAt(page,deletion),title,async()=>{
   assert.equal(await main(page).locator('input[type=password]').count(),0);
   assert.equal(await page.getByRole('dialog').count(),0);
 });
 await routeCycle(page,support,start,origin+'/support',headingAt(page,'Wishlist.ai 支援與聯絡'),title);
});
