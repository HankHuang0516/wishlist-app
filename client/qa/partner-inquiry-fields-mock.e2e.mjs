import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4467);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'partner-inquiry-fields');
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
async function setupCase(name,width,locale='zh-TW',storageFailure=false) {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:70,animations:'disabled',mask:[page.locator('a[href^="mailto:"]')]});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({locale,storageFailure})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top){
        localStorage.setItem('user-locale',locale);
        if(storageFailure){
          const open=IDBFactory.prototype.open;
          window.qaPendingReads=0;
          IDBFactory.prototype.open=function(name,...args){
            if(name==='wishlist-private-pending-v1'&&++window.qaPendingReads===1)
              throw new DOMException('Synthetic storage read failure','InvalidStateError');
            return open.call(this,name,...args);
          };
        }
      }
    },{locale,storageFailure});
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
      await page.goto(origin+'/partners/inquiry',{timeout:warmupTimeout});
      await h(page,'提出合作意向').waitFor({state:'visible'});
      await page.waitForFunction(()=>!document.querySelector('input[name="organization"]')?.disabled);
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
function qa(name,width,scenario,locale='zh-TW',storageFailure=false) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale,storageFailure);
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

const path='/partners/inquiry';
const field=(p,name)=>p.locator('form [name="'+name+'"]');
const bodyText=(p,str)=>p.locator('main').getByText(str,{exact:true});
const noSubmission=p=>p.evaluate(()=>document.querySelector('form')?.checkValidity()); // Does not submit.
const goto=async(p,name='提出合作意向')=>{await p.goto(origin+path);await sh(h(p,name));};
const ready=p=>p.waitForFunction(()=>document.querySelector('form input[name=organization]')?.disabled===false);

qa('contact-and-count-boundaries-use-native-validation-without-send',390,async({page:p,snap})=>{
  await goto(p);await ready(p);
  assert.equal(await noSubmission(p),false);
  const org=field(p,'organization'), contact=field(p,'contactName'), email=field(p,'contactEmail');
  const count=field(p,'estimatedActiveItems');
  assert.equal(await org.evaluate(el=>el.maxLength),120);
  assert.equal(await contact.evaluate(el=>el.maxLength),80);
  assert.equal(await email.evaluate(el=>el.maxLength),254);
  assert(await org.evaluate(el=>el.validity.valueMissing));
  assert(await contact.evaluate(el=>el.validity.valueMissing));
  await org.fill('QA 合成店家');await contact.fill('QA 合成人員');await email.fill('invalid-address');
  assert(await email.evaluate(el=>el.validity.typeMismatch));
  await email.fill('qa@example.invalid');
  assert.equal(await count.inputValue(),'');
  for(const [value,reason] of [['-1','rangeUnderflow'],['1000001','rangeOverflow'],['1.5','stepMismatch']]){
    await count.fill(value);assert(await count.evaluate((el,key)=>el.validity[key],reason));
  }
  await count.fill('0');assert(await count.evaluate(el=>el.validity.valid));
  assert.equal(await count.inputValue(),'0');
  const consent=field(p,'contactConsent');
  assert(await consent.evaluate(el=>el.validity.valueMissing));
  await consent.check();
  assert.equal(await noSubmission(p),true);
  await count.scrollIntoViewIfNeeded();await snap('zero-is-valid-before-submit');
});

qa('english-form-separates-optional-links-from-contact-consent',980,async({page:p,snap})=>{
  await goto(p,'Submit a partnership inquiry');await ready(p);
  await sh(bodyText(p,'We welcome second-hand sources across Taiwan, starting with a small pilot of 3–10 items currently for sale in Taipei or New Taipei. This inquiry does not authorize item, image, text or AI processing. Each item needs permission before private checks and review.'));
  const web=field(p,'websiteUrl'), sample=field(p,'sampleUrls'), note=field(p,'message');
  assert.equal(await web.evaluate(el=>el.required),false);
  await sh(p.getByText('Official website (Optional HTTPS)',{exact:true}));
  assert(await web.evaluate(el=>el.validity.valid));
  await web.fill('not-a-url');assert(await web.evaluate(el=>el.validity.typeMismatch));await web.clear();
  await sh(p.getByText('Sample item HTTPS links (Optional, up to 3, separated by whitespace)',{exact:true}));
  assert.equal(await sample.evaluate(el=>el.maxLength),1500);
  await sample.fill('https://example.invalid/photo-a\nhttps://example.invalid/photo-b');
  assert.equal(await sample.inputValue(),'https://example.invalid/photo-a\nhttps://example.invalid/photo-b');
  await sh(p.getByText('Partnership details, actual district, shop, pickup and update method',{exact:true}));
  assert.equal(await note.evaluate(el=>el.maxLength),1000);
  await note.fill('QA draft: pickup and updates to be confirmed');
  await field(p,'category').selectOption({label:'Books'});
  await field(p,'updateMethod').selectOption({label:'CSV file'});
  assert.equal(await field(p,'category').locator('option:checked').innerText(),'Books');
  assert.equal(await field(p,'updateMethod').inputValue(),'CSV');
  await sh(p.getByText('I consent to Wishlist.ai saving this inquiry and contacting me by email for this partnership request. No password is needed.',{exact:true}));
  assert.equal(await field(p,'contactConsent').isChecked(),false);
  assert.equal(await p.locator('form input[type=password]').count(),0);
  await sample.scrollIntoViewIfNeeded();await snap('local-english-draft');
},'en-US');

qa('storage-read-failure-locks-form-until-explicit-reread',390,async({page:p,snap})=>{
  await goto(p);
  await sh(p.getByRole('alert').filter({hasText:'尚未安全讀取恢復資料，暫停送出；請重試讀取。'}));
  const submit=button(p,'送出合作意向'), retry=button(p,'重試安全讀取');
  assert(await submit.isDisabled());
  assert(await field(p,'organization').evaluate(el=>el.readOnly));
  assert(await field(p,'category').isDisabled());
  assert(await field(p,'updateMethod').isDisabled());
  assert(await field(p,'contactConsent').isDisabled());
  assert.equal(await p.evaluate(()=>window.qaPendingReads),1);
  await snap('storage-read-pauses-form');
  await retry.click();
  await retry.waitFor({state:'detached'});
  await ready(p);
  assert.equal(await p.evaluate(()=>window.qaPendingReads),2);
  assert(await submit.isEnabled());
  assert.equal(await field(p,'organization').evaluate(el=>el.readOnly),false);
  assert.equal(await field(p,'contactConsent').isChecked(),false);
  assert.equal(await h(p,'合作意向已保存').count(),0);
  await snap('explicit-reread-fresh-form');
},'zh-TW',true);
