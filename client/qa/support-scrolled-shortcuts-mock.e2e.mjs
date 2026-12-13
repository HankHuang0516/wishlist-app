import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4548);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'support-scrolled-shortcuts');
const path='/support';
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
async function setupCase(name,width,locale="en-US") {
    const context=await browser.newContext({viewport:{width,height:570},locale});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'Wishlist.ai support and contact'));await shown(heading(page,'Quick links'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:45000},async()=>{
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
const title='Wishlist.ai support and contact';
const main=p=>p.getByRole('main');
const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,t)=>p.getByRole('link',{name:t,exact:true});
const start=async(p,query='')=>{
 await p.goto(origin+path+query);await shown(heading(main(p),title));
};

const routes=[
 ['Partnership inquiries (dedicated form)','/partners/inquiry',/partnership/i],
 ['Reset password','/forgot-password',/reset.*password|forgot.*password/i],
 ['Delete account and data','/account-deletion',/Delete your Weesh/i],
 ['Privacy policy','/privacy',/^Privacy Policy$/i],
];
async function scrollAndCheck(page,entry){
 await page.evaluate(()=>window.scrollTo(0,0));
 await entry.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const result=await entry.evaluate(el=>({
   y:scrollY,
   hit:[...el.getClientRects()].some(b=>el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))),
 }));
 assert(result.y>0,'the short viewport must scroll');
 assert(result.hit,'the control remains clickable after scroll');
 return result.y;
}
for(const [name,width,links] of [
 ['scrolled-support-partnership-and-recovery-return-to-same-query',390,routes.slice(0,2)],
 ['scrolled-support-deletion-and-privacy-return-to-same-query',980,routes.slice(2)],
]){
 qa(name,width,async({page,snap,record})=>{
   const query='?qa-shortcuts='+width;
   await start(page,query);
   record.navigations=[];
   for(const [label,target,expected] of links){
     const entry=link(main(page),label);
     const y=await scrollAndCheck(page,entry);
     assert.equal(await entry.getAttribute('href'),target);
     await entry.click();
     await page.waitForURL(origin+target);
     await page.goBack();
     await page.waitForURL(origin+path+query);
     await shown(heading(main(page),title));
     await page.goForward();
     await page.waitForURL(origin+target);
     await shown(main(page).getByRole('heading',{level:1,name:expected}));
     await snap(target.split('/').at(-1));
     await page.goBack();
     await page.waitForURL(origin+path+query);
     await shown(heading(main(page),title));
     record.navigations.push({label,target,scrollY:y,returnedTo:page.url()});
   }
 });
}
qa('scrolled-contact-opener-double-click-keeps-one-unsent-form',390,async({page,snap,record})=>{
 await start(page,'?qa-shortcuts=feedback');
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const bottom=await page.evaluate(()=>scrollY);
 assert(bottom>0);
 const opener=button(main(page),'Contact support');
 await opener.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const reached=await opener.evaluate(el=>{
   const b=el.getBoundingClientRect();return {y:scrollY,hit:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
 });
 assert(reached.y<bottom);
 assert(reached.hit);
 const startURL=page.url(), historyIndex=await page.evaluate(()=>history.state.idx);
 await opener.dblclick();
 const dlg=page.getByRole('dialog',{name:'Feedback',exact:true});
 await shown(dlg);
 assert.equal(await dlg.count(),1);
 assert.equal(await dlg.getByRole('textbox',{name:'Issue or feedback',exact:true}).inputValue(),'');
 assert.equal(await dlg.getByRole('textbox',{name:'Email (Required for reply)',exact:true}).inputValue(),'');
 assert.equal(await button(dlg,'Submit Feedback').isDisabled(),true);
 assert.equal(await dlg.getByText(/Receipt number:/).count(),0);
 assert.equal(page.url(),startURL);
 assert.equal(await page.evaluate(()=>history.state.idx),historyIndex);
 record.opener={startAt:bottom,scrolledTo:reached.y,visibleDialogs:1,historyUnchanged:true};
 await snap('single-empty-feedback-form');
 await page.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});
 assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
});
