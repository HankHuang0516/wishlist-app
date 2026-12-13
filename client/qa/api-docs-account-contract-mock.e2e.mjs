import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4469);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'api-docs-account-contract');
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
      record.result=record.routeReadability?.finding?'FINDING':'PASS';
    } catch (e) {record.result='FAIL';record.error=e.message;await snap('failure').catch(()=>{});throw e;}
    finally {evidence.push(record);await context.close();}
  });
}
const sh=l=>l.waitFor({state:'visible'});
const h=(p,name)=>p.getByRole('heading',{name,exact:true});
const l=(p,name)=>p.getByRole('link',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});

const exact=(p,value)=>p.getByText(value,{exact:true});
const route='/api-docs';
const pathBlock=(p,path,method)=>p.locator('code').filter({hasText:path})
  .and(exact(p,path)).locator('../..').filter({has:exact(p,method)});
const one=async(p,path,method,description,body)=>{
  const entry=pathBlock(p,path,method);
  await sh(entry.getByText(description,{exact:true}));
  await sh(entry.getByText('🔒 Authentication required',{exact:true}));
  assert.equal(await entry.getByRole('link').count(),0);
  assert.equal(await entry.getByRole('button').count(),0);
  if(body)await sh(entry.getByText(body,{exact:true}));
  else assert.equal(await entry.getByText(/^Body:/).count(),0);
  return entry;
};
qa('english-profile-and-transaction-docs-state-data-boundaries',980,async({page:p,snap,record})=>{
  await p.goto(origin+route);
  await sh(h(p,'API docs'));
  const account=h(p,'👤 Account and AI integration');
  await sh(account);
  await one(p,'/users/me','GET','Read my profile without keys or passwords.');
  await one(p,'/users/me','PUT','Update profile fields. Email can only be added when unset.',
    '{ name?, nicknames?, realName?, birthday?, address?, email?, isAvatarVisible?, isRealNameVisible?, isBirthdayVisible?, isAddressVisible?, isPhoneVisible?, isEmailVisible? }');
  const transfers=await one(p,'/users/me/transaction-history','GET','Read account transactions with original amounts, currencies and statuses.');
  await one(p,'/users/me/purchases','GET','Read currently claimed items. Not proof of payment or delivery.');
  await account.scrollIntoViewIfNeeded();await snap('account-profile-contract');
  await transfers.scrollIntoViewIfNeeded();await snap('purchase-versus-transaction');
  assert.deepEqual(record.requests,[]);
},'en-US');

qa('english-integration-docs-distinguish-read-from-rotation-and-creation',390,async({page:p,snap,record})=>{
  await p.goto(origin+route);
  await sh(h(p,'API docs'));
  await sh(h(p,'🔑 Authentication'));
  await sh(exact(p,'The authenticated endpoints listed below accept a valid JWT or personal API key. Ownership, visibility and mutual-follow permissions still apply. Authentication section endpoints do not require login.'));
  await sh(exact(p,'AI instructions in Settings contain your personal key. Share only with a trusted tool. Password changes, session revocation and account deletion also require the current password. Email diagnostics require a JWT for a server-admitted administrator.'));
  await sh(exact(p,'Authorization: Bearer <JWT_TOKEN>'));
  await sh(exact(p,'x-api-key: <API_KEY>'));
  await h(p,'🔑 Authentication').scrollIntoViewIfNeeded();
  await snap('conditions-and-placeholder-credentials');
  await one(p,'/users/me/apikey','POST','Explicitly rotate the key. The previous key becomes invalid.');
  const key=await one(p,'/users/me/apikey','GET','Read the current key, or null when absent.');
  await one(p,'/users/me/ai-prompt','POST','Get instructions with the current key; create only if absent. Returns prompt, apiKey and userName.');
  await one(p,'/users/me/ai-prompt','GET','Read current instructions only; returns { available: false } when no key exists. Not an original request receipt.');
  await key.scrollIntoViewIfNeeded();await snap('read-create-and-rotation-are-distinct');
  assert.deepEqual(await p.evaluate(()=>window.qaClipboard.writes),[]);
  assert.deepEqual(record.requests,[]);
},'en-US');

qa('english-ai-docs-render-example-bodies-without-invoking-api',980,async({page:p,snap,record})=>{
  await p.goto(origin+route);
  await sh(h(p,'API docs'));
  const base=h(p,'Base URL').locator('..');
  await sh(base.getByText(origin+'/api',{exact:true}));
  await sh(base.getByText('Append the relative paths below, for example Base URL + /auth/login. Do not add /api again.',{exact:true}));
  await sh(p.getByRole('note').getByText('Platform payment and automatic delivery are unavailable. Payment and subscription purchase endpoints currently return 503 PAYMENT_VERIFICATION_REQUIRED. Claiming an item does not mean it was paid for.',{exact:true}));
  const ai=h(p,'🤖 AI features');
  await one(p,'/ai/analyze-image','POST','Analyze an image up to 5 MB. Service availability and quota still apply.','multipart/form-data: image');
  await one(p,'/ai/validate-image','POST','Check an image URL.','{ url }');
  await ai.scrollIntoViewIfNeeded();await snap('static-ai-examples');
  assert.equal(await p.locator('main input[type=file],main form').count(),0);
  assert.deepEqual(record.requests,[]);
},'en-US');

qa('mobile-auth-label-can-compress-endpoint-into-short-fragments',390,async({page:p,snap,record})=>{
  await p.goto(origin+route);
  await p.evaluate(()=>document.fonts.ready);
  const measures=[];
  for(const [path,method] of [['/users/me/apikey','GET'],['/users/me/ai-prompt','POST']]){
    const row=pathBlock(p,path,method);
    await sh(row.getByText('🔒 Authentication required',{exact:true}));
    const pathCode=row.locator('code').and(exact(p,path));
    await pathCode.scrollIntoViewIfNeeded();
    const size=await pathCode.evaluate(el=>{
      const lines=new Map(),walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        for(let i=0;i<node.length;i++){
          const r=new Range();r.setStart(node,i);r.setEnd(node,i+1);
          const rect=r.getBoundingClientRect();
          const line=Math.round(rect.top);
          lines.set(line,(lines.get(line)||'')+node.data[i]);
        }
      }
      const label=el.parentElement.lastElementChild;
      return {viewport:innerWidth,pathWidth:el.getBoundingClientRect().width,labelWidth:label.getBoundingClientRect().width,
        rowWidth:el.parentElement.getBoundingClientRect().width,
        lines:[...lines.values()]};
    });
    assert.equal(size.viewport,390);
    assert.equal(size.lines.join(''),path);
    assert(size.labelWidth>0 && size.pathWidth>0);
    measures.push({path,method,...size,lineCount:size.lines.length,longestFragment:Math.max(...size.lines.map(x=>x.length))});
    await snap(method.toLowerCase()+'-path-and-auth-label');
  }
  // Readability observation only. Never count the current wrapping as a success.
  const finding=measures.some(x=>x.lineCount>=4 && x.longestFragment<=4);
  record.routeReadability={finding,source:'client/src/pages/ApiDocsPage.tsx:71',measures};
  console.log('API path readability:',JSON.stringify(record.routeReadability));
  assert.deepEqual(record.requests,[]);
},'en-US');
