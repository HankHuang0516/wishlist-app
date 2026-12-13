import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4479);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'support-guest-draft');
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
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,locale,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled',mask:[page.locator('a[href^="mailto:"]'),page.locator('#feedback-email')]});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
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

qa('english-support-explains-guest-and-private-data-boundaries',390,async({page,snap})=>{
 await start(page);
 await shown(plain(main(page),'Help with wishes, second-hand listings, account access and privacy.'));
 await shown(heading(main(page),'Need help?'));
 await shown(plain(main(page),'Use the form below to describe the issue and leave an email for a reply. You can submit without signing in. Never include passwords or full payment details.'));
 const opener=button(main(page),'Contact support');
 await opener.scrollIntoViewIfNeeded();
 const hit=await opener.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return r.width>=44&&r.height>=44&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
 });
 assert.equal(hit,true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 await snap('guest-instructions');
});

qa('english-quick-links-are-distinct-and-reset-opens-without-submitting',980,async({page,snap})=>{
 const query='?qa-support-return=1';await start(page,query);
 await shown(heading(main(page),'Quick links'));
 const labels={'Partnership inquiries (dedicated form)':'/partners/inquiry','Reset password':'/forgot-password','Delete account and data':'/account-deletion','Privacy policy':'/privacy'};
 for(const [name,href] of Object.entries(labels)){
  const entry=link(main(page),name);await shown(entry);assert.equal(await entry.getAttribute('href'),href);
 }
 const reset=link(main(page),'Reset password');
 await reset.scrollIntoViewIfNeeded();await snap('separate-destinations');
 await reset.focus();await reset.press('Enter');
 await page.waitForURL(origin+'/forgot-password');
 const email=page.locator('#recovery-email');
 await shown(email);assert.equal(await email.inputValue(),'');assert.equal(await email.getAttribute('type'),'email');
 await page.goBack();await page.waitForURL(origin+path+query);
 await shown(heading(main(page),title));
});

qa('english-support-keeps-unsent-draft-on-close-but-never-shows-receipt',390,async({page,snap})=>{
 await start(page);
 const opener=button(main(page),'Contact support');
 const dlg=page.getByRole('dialog',{name:'Feedback',exact:true});
 const email=dlg.getByRole('textbox',{name:'Email (Required for reply)',exact:true});
 const message=dlg.getByRole('textbox',{name:'Issue or feedback',exact:true});
 const send=button(dlg,'Submit Feedback');
 const ready=()=>page.waitForFunction(()=>document.querySelector('#feedback-email')?.disabled===false);
 await opener.click();await shown(dlg);await ready();
 await shown(message);
 assert.equal(await message.getAttribute('maxlength'),'5000');
 const fakeText='QA unsent local note';
 await message.fill(fakeText);
 assert.equal(await send.isDisabled(),true);
 await email.fill('support-qa@example.invalid');
 assert.equal(await send.isEnabled(),true);
 await page.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});
 assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
 await opener.press('Enter');await shown(dlg);await ready();
 assert.equal(await message.inputValue(),fakeText);
 assert.equal(await email.inputValue(),'support-qa@example.invalid');
 assert.equal(await dlg.getByText(/Receipt number:/).count(),0);
 await snap('unsent-draft-restored');
 await button(dlg,'Close').first().click();await dlg.waitFor({state:'hidden'});
});
