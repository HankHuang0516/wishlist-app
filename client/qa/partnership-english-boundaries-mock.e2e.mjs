import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4445);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partnership-english-boundaries');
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
    const snap=async (tag,options={})=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled',...options});record.screens.push(file); };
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
      record.result='PASS';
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
qa('english-partnership-states-permission-is-not-import-or-seller-status',390,async({page,snap})=>{
 await start(page);
 await exactLines(main(page),[
  'Taiwan-wide second-hand partnerships, starting with a small Taipei and New Taipei pilot',
  'This is a partnership invitation. It does not mean a source has granted permission, items have been imported, or Wishlist.ai sells items from other sites.'
 ]);
 await snap('invitation');
 const region=main(page).getByRole('region',{name:'Partnership principles',exact:true});
 await shown(heading(region,'Connect wishes with available items'));
 await shown(heading(region,'The source sets the transaction method'));
 await shown(heading(region,'Permission and withdrawal come first'));
 await exactLines(region,[
  'The pilot explores matching wishes with item information. It does not guarantee traffic, sales or a particular ranking.',
  'External items show their source and link to the original page. Sellers can also list directly on Wishlist.ai. An auction starting bid is never presented as a fixed sale price.',
  'Agree on permitted use of items, photos and text first. Stop displaying sold, expired or withdrawn items, and do not republish private information without permission.'
 ]);
 await region.scrollIntoViewIfNeeded();await snap('permission-principles');
});
qa('english-pilot-requirements-keep-auctions-and-fixed-price-separate',980,async({page,snap})=>{
 await start(page);
 await link(main(page),'Explore the process').click();
 await page.waitForURL(origin+path+'#cooperation');
 const d=page.locator('#cooperation');
 await shown(heading(d,'Start small before deciding to expand'));
 await shown(heading(d,'What information does each item need?'));
 const steps=d.locator('ol > li');
 assert.deepEqual((await steps.allTextContents()).map(s=>s.replace(/\s+/g,' ').trim()),[
  '01 Agree on rights and presentation. Review the permitted item text, images, source attribution and scope of AI processing together.',
  '02 Supply a few items currently for sale. Test individual verifiable items and their update signals without copying an entire site.',
  '03 Complete private checks and review. Check prices, districts, freshness and withdrawal methods before discussing public display.'
 ]);
 await exactLines(d,[
  'A traceable item ID and original item link',
  'Item name, actual transaction method and stated price',
  'Displayable original images or thumbnails and permission to use them',
  'Actual county or city, district and shop, last verified availability and expiry',
  'How sold, removed or withdrawn items are updated',
  'For auctions, also provide the starting bid, current bid, closing time and status. We first review whether an external auction presentation is appropriate, rather than using an ordinary fixed-price listing.'
 ]);
 await d.scrollIntoViewIfNeeded();await snap('auction-and-provenance');
});
qa('english-inquiry-preserves-local-route-and-does-not-authorize-or-submit',390,async({page,snap,record})=>{
 const back=origin+path+'?qa-english-return=1';
 await start(page,back);
 const contact=link(main(page),'Contact Wishlist.ai');
 assert.equal(await contact.getAttribute('href'),'/partners/inquiry');
 await contact.click();await page.waitForURL(origin+'/partners/inquiry');
 await shown(named(page,'Submit a partnership inquiry'));
 await exactLines(main(page),['We welcome second-hand sources across Taiwan, starting with a small pilot of 3–10 items currently for sale in Taipei or New Taipei. This inquiry does not authorize item, image, text or AI processing. Each item needs permission before private checks and review.']);
 assert.equal(await plain(main(page),'Partnership inquiry saved').count(),0);
 // Crop to the heading and explanation: contact details are not QA evidence.
 await snap('not-an-authorization',{clip:{x:0,y:0,width:390,height:375}});
 await page.goBack();await page.waitForURL(back);
 await shown(named(page,hero));
 await page.waitForFunction(()=>document.title==='Supply partnerships | Wishlist.ai');
 assert.deepEqual(record.requests,[]);
});
