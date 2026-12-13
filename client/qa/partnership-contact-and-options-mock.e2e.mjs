import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4500);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partnership-contact-and-options');
const path='/partners';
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'en-US'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{
      // Redact actual DOM content, not rectangles calculated from a scrolling page.
      const redaction=await page.evaluate(async()=>{
        const links=[...document.querySelectorAll('a[href^="mailto:" i]')];
        const fields=[...document.querySelectorAll('input[type="email" i]')];
        for(const link of links){
          link.textContent='Email redacted';
          for(const attr of ['href','title','aria-label','aria-describedby','download','target'])link.removeAttribute(attr);
        }
        for(const field of fields){
          field.value='';
          for(const attr of ['value','title','aria-description'])field.removeAttribute(attr);
          field.placeholder='Email redacted';
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const texts=[document.body.innerText,...[...document.querySelectorAll('input,textarea,[contenteditable]')]
          .filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility==='visible')
          .flatMap(el=>[el.value??'',el.getAttribute('placeholder')??''])];
        return {links:links.length,fields:fields.length,visibleAt:texts.some(t=>t.includes('@')),
          mailtoRemaining:document.querySelectorAll('a[href^="mailto:" i]').length};
      });
      record.redactions??=[];
      record.redactions.push({tag,...redaction});
      assert.equal(redaction.visibleAt,false,'Email separator still present in rendered text; do not take a screenshot');
      assert.equal(redaction.mailtoRemaining,0,'A mailto link remained before capture');
      const file=name+'-'+tag+'.jpg';
      await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});
      record.screens.push(file);
    };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','en-US');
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'Help good things find the people looking for them.'));await shown(heading(page,'Start small before deciding to expand'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),[]);
      clean(record);
      record.result=record.languageChecks?.some(v=>v.result==='FINDING')?'FINDING':'PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const hero='Help good things find the people looking for them.';
const main=p=>p.getByRole('main');
const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,t)=>p.getByRole('link',{name:t,exact:true});
const named=(p,n)=>heading(main(p),n);
const exactLines=async(scope,lines)=>{for(const line of lines)await shown(plain(scope,line));};
const start=async(page,url=origin+path)=>{
 await page.goto(url);await shown(named(page,hero));
 await page.waitForFunction(()=>document.title==='Supply partnerships | Wishlist.ai');
};
const inquiry=async p=>{
 await p.goto(origin+'/partners/inquiry');
 await shown(named(p,'Submit a partnership inquiry'));
};
async function contactCheck(page,snap,record,tag,line){
 const contact=link(main(page),'EClaw partnership contact card');
 await shown(contact);
 const name=contact.locator('../..').locator('p');
 await shown(name);
 const value=(await name.innerText()).trim();
 assert(value.includes('Hank'),'contact identity was not visible');
 const file=tag==='landing'?'PartnerPage.tsx':'PartnerInquiryPage.tsx';
 record.languageChecks.push({locale:'en-US',route:new URL(page.url()).pathname,file,line,text:value,
   result:/\p{Script=Han}/u.test(value)?'FINDING':'NO_FINDING'});
 await name.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap(tag+'-english-contact');
}
qa('english-contact-caption-has-no-untranslated-label',390,async({page,snap,record})=>{
 record.languageChecks=[];
 await start(page);await contactCheck(page,snap,record,'landing',78);
 await inquiry(page);await contactCheck(page,snap,record,'inquiry',51);
});
const form=p=>main(p).locator('form');
const select=(p,name)=>form(p).locator('select[name="'+name+'"]');
const values=L=>L.locator('option').evaluateAll(options=>options.map(o=>[o.value,o.textContent.trim()]));
qa('english-category-options-match-their-local-draft-values',980,async({page,snap})=>{
 await inquiry(page);
 const category=select(page,'category');
 await shown(category);
 assert.deepEqual(await values(category),[
  ['FURNITURE','Furniture'],['BOOKS','Books'],['ELECTRONICS','Electronics'],['CAMERA','Cameras'],
  ['MUSIC','Musical instruments'],['TOYS','Toys'],['FASHION','Fashion'],['OTHER','Other']
 ]);
 assert.equal(await category.inputValue(),'FURNITURE');
 await category.selectOption('CAMERA');
 assert.equal(await category.locator('option:checked').innerText(),'Cameras');
 assert.equal(await select(page,'updateMethod').inputValue(),'MANUAL');
 assert.equal(await form(page).locator('input[name=contactConsent]').isChecked(),false);
 await category.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap('camera-selection');
});
qa('english-update-options-never-grant-contact-consent',390,async({page,snap})=>{
 await inquiry(page);
 const update=select(page,'updateMethod');
 await shown(update);
 assert.deepEqual(await values(update),[['MANUAL','Manual updates'],['CSV','CSV file'],['API','API integration'],['OTHER','Other']]);
 for(const [v,label] of [['CSV','CSV file'],['API','API integration'],['OTHER','Other']]){
  await update.selectOption(v);
  assert.equal(await update.locator('option:checked').innerText(),label);
  assert.equal(await form(page).locator('input[name=contactConsent]').isChecked(),false);
 }
 assert.equal(await form(page).locator('input[name=estimatedActiveItems]').inputValue(),'');
 assert.equal(await select(page,'category').inputValue(),'FURNITURE');
 await update.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap('other-update-without-consent');
});
