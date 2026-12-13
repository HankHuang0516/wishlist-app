import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4554);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'registration-short-navigation');
const path="/register";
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
    const context=await browser.newContext({viewport:{width,height:530},locale:'zh-TW',timezoneId:'Asia/Taipei'});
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
        const hint=document.querySelector('#password-hint');
        if(hint)hint.textContent=hint.textContent.replaceAll(String.fromCharCode(64),'＠');
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.evaluate(()=>document.body.innerText.includes('@')||
        [...document.querySelectorAll('input,textarea')].some(n=>n.getClientRects().length&&((n.value||'')+(n.placeholder||'')).includes('@'))||
        Boolean(document.querySelector('a[href^="mailto:" i]'))),false,'no email in screenshot DOM');
      await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('dialog', dialog=>{record.unexpected.push('unexpected native confirmation'); void dialog.dismiss();});
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      if(window===window.top){
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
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
const field=(p,name)=>p.getByLabel(name,{exact:true});
function assertReads(record) { assert.deepEqual(record.requests,[]); }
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,"建立帳號"));clean(record);assertReads(record);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width);
    try {
      await run({page,snap,record});
      assertReads(record);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const start=origin+path+'?qa-register=short';
const main=p=>p.getByRole('main');
const pas=p=>p.locator('main #password');
const confirm=p=>p.locator('main #confirmation');
const open=async page=>{await page.goto(start);await shown(heading(main(page),'建立帳號'));};
async function reach(entry){
 await shown(entry);
 const out=await entry.evaluate(el=>{
   const from=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   const hit=document.elementFromPoint(x,y);
   return {from,to:scrollY,x,y,hit:hit!==null&&el.contains(hit)};
 });
 assert(out.hit,'after scrolling the control is reachable');
 return out;
}
const blank=async p=>{
 for(const id of ['name','email','phoneNumber','password','confirmation','birthday'])assert.equal(await main(p).locator('#'+id).inputValue(),'');
};
qa('legal-links-from-registration-scroll-and-return-to-the-original-form',390,async({page,snap,record})=>{
 await open(page);
 record.visited=[];
 for(const [label,target,title] of [
   ['隱私權政策','/privacy','隱私權政策'],
   ['使用條款','/terms','使用者條款 (Terms of Use)'],
 ]){
   await page.evaluate(()=>window.scrollTo(0,0));
   const a=main(page).locator('a[href="'+target+'"]').getByText(label,{exact:true});
   const hit=await reach(a);assert(hit.to>hit.from);
   await a.click();await page.waitForURL(origin+target);
   await shown(heading(main(page),title));
   await page.goBack();await page.waitForURL(start);
   await shown(heading(main(page),'建立帳號'));
   await blank(page);
   record.visited.push({target,returnedTo:page.url()});
 }
 await reach(main(page).locator('a[href="/terms"]'));
 await snap('registration-policy-links');
});
qa('registration-sign-in-switch-scrolls-and-preserves-route-on-return',980,async({page,snap})=>{
 await open(page);
 const sign=main(page).getByRole('link',{name:'登入',exact:true});
 await page.evaluate(()=>window.scrollTo(0,0));
 const pos=await reach(sign);assert(pos.to>pos.from);
 assert.equal(await sign.getAttribute('href'),'/login');
 await sign.click();await page.waitForURL(origin+'/login');
 await shown(heading(main(page),'歡迎回來'));
 assert.equal(await pas(page).inputValue(),'');
 await snap('empty-sign-in');
 await page.goBack();await page.waitForURL(start);
 await shown(heading(main(page),'建立帳號'));await blank(page);
});
qa('password-toggle-after-scroll-hold-and-double-click-does-not-submit',390,async({page,snap,record})=>{
 await open(page);
 const p=pas(page), c=confirm(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const toggler=p.locator('..').getByRole('button');
 const pos=await reach(toggler);assert(pos.to<pos.from);
 assert.equal(await p.getAttribute('type'),'password');
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();
 try{
   await new Promise(r=>setTimeout(r,550));
   assert.equal(await p.getAttribute('type'),'password');
 }finally{await page.mouse.up();}
 await page.waitForFunction(()=>document.querySelector('#password')?.type==='text');
 assert.equal(await toggler.getAttribute('aria-pressed'),'true');
 assert.equal(await c.getAttribute('type'),'password');
 await toggler.click();
 assert.equal(await p.getAttribute('type'),'password');
 await toggler.dblclick();
 assert.equal(await p.getAttribute('type'),'password');
 assert.equal(await toggler.getAttribute('aria-pressed'),'false');
 assert.equal(await c.getAttribute('type'),'password');
 await blank(page);
 assert.deepEqual(record.requests,[]);
 await reach(toggler);await snap('still-masked-after-double-click');
});
