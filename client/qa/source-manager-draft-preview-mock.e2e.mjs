import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4465);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-manager-draft-preview');
const path='/manage/source-items';
const accountPath='/api/source-manager/session';
const prefix='/api/source-manager';
const session=['/session',200,{autoReferenceDisplayAllowed:false,expiresAt:'2027-01-10T00:00:00Z',publishAllowed:false}];
const good={reads:[session,['/records',200,{items:[],nextCursor:null}]]};
const permitted={evidenceRegistrationAllowed:true,expiresAt:'2027-01-10T00:00:00Z',publishAllowed:false};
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
async function setupCase(name,width,responses=good) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',reducedMotion:'reduce'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) localStorage.setItem('user-locale','zh-TW');
    });
    const pending=[...responses.reads];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie||headers['x-admin-key']||headers['x-csrf-token']) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (pending[0] && path+u.search===prefix+pending[0][0]){
        const [,status,json]=pending.shift();
        entry.status=status;return route.fulfill({status,json});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.map(x=>[x.path+(Object.keys(x.query).length?'?'+new URLSearchParams(x.query):''),x.status]);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await Promise.all([page.waitForResponse(r=>r.url()===origin+prefix+'/records'&&r.status()===200),page.goto(origin+path,{timeout:90000})]);await shown(page.getByText('本頁沒有資料。',{exact:true}));clean(record);assert.deepEqual(statuses(record),[[accountPath,200],[prefix+'/records',200]]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.reads.map(([p,status])=>[prefix+p,status]));
      clean(record);
      record.result=record.languageObservations?.some(x=>x.result==='FINDING')?'FINDING':'PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const text=(p,t)=>p.getByText(t,{exact:true});
const itemId=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const row=(n,title,status,pendingHash=null)=>({id:itemId(n),archiveItemId:'QA-SOURCE-'+n,recordRevision:2,status,pendingHash,title});
const draftTitle='QA 私人修訂';
const published=row(2,'QA 公開快照', 'PUBLISHED','qa-pending');
const doc={...published,canonicalUrl:'https://example.invalid/source/2',summary:'QA 公開摘要',
  pendingFacts:{title:draftTitle,canonicalUrl:'https://example.invalid/source/2',summary:'QA 私人摘要',evidence:{}}};
const link=(p,name)=>p.getByRole('link',{name,exact:true});
const open=async(p,suffix='')=>{
  await p.goto(origin+path+suffix);
  await shown(heading(p,'來源商品管理'));
};
const titleInput=p=>p.getByLabel('名稱',{exact:true});
const compareValue=async(p,selector,value)=>p.waitForFunction(
  ({selector,value})=>[...document.querySelectorAll(selector)].some(el=>el.value===value),
  {selector,value}
);
const newDoc='/new?archiveItemId=QA-SOURCE-165';
const field=(p,name)=>p.getByLabel(name,{exact:true});
const select=(p,caption)=>p.locator("label").filter({hasText:new RegExp("^"+caption)}).locator("select");
const advance=p=>p.getByText('進階：位置、日期與證據（可稍後補齊）',{exact:true});
qa('new-draft-leaves-date-location-and-state-unknown',390,{reads:[session]},async({page:p,snap})=>{
  await open(p,newDoc);
  await shown(heading(p,'新增私人草稿'));
  await shown(button(p,'保存私人待審'));
  await advance(p).click();
  const county=select(p,'縣市'), district=select(p,'行政區');
  assert.equal(await county.inputValue(),'');
  assert.equal(await district.inputValue(),'');
  assert.equal(await district.locator('option:checked').innerText(),'待核實');
  assert.equal(await field(p,'實際來源查核 UTC（不自動填今天）').inputValue(),'');
  assert.equal(await p.locator('label').filter({hasText:/^原始發文標示與時區說明/}).locator('input').inputValue(),'');
  assert.equal(await select(p,'來源狀態').inputValue(),'UNKNOWN');
  assert.equal(await field(p,'狀態證據引用（非未知狀態必填）').inputValue(),'');
  await county.selectOption({label:'新北市'});
  await district.selectOption({label:'板橋區'});
  assert.equal(await district.inputValue(),'板橋區');
  await county.selectOption({label:'臺北市'});
  assert.equal(await district.inputValue(),'');
  assert.equal(await district.locator('option').filter({hasText:'板橋區'}).count(),0);
  assert.equal(await field(p,'真實公共點緯度').inputValue(),'');
  assert.equal(await field(p,'真實公共點經度').inputValue(),'');
  await snap('region-reset-unverified-dates');
});

qa('saved-snapshot-preview-does-not-include-local-draft-edits',980,{reads:[
  session,['/records/'+doc.id,200,doc]
]},async({page:p,snap})=>{
  await open(p,'/'+doc.id);
  await shown(heading(p,'修改來源資料'));
  await titleInput(p).fill('QA 這個名稱只在本機');
  await field(p,'自寫摘要').fill('QA 本機摘要');
  await p.getByText('目前公開快照（不是待審內容）',{exact:true}).click();
  const pre=p.locator('pre');
  await shown(pre);
  const snapshot=JSON.parse(await pre.innerText());
  assert.equal(snapshot.title,doc.title);
  assert.equal(snapshot.summary,doc.summary);
  assert.equal(snapshot.canonicalUrl,doc.canonicalUrl);
  assert.equal(snapshot.status,'PUBLISHED');
  await shown(p.getByText(/原查核時間；保存草稿不延長期限。$/));
  assert.equal(await titleInput(p).inputValue(),'QA 這個名稱只在本機');
  assert.equal(await field(p,'自寫摘要').inputValue(),'QA 本機摘要');
  await snap('public-snapshot-and-local-changes');
});

qa('registered-evidence-is-read-then-applied-only-to-local-form',980,{reads:[
  session,['/reference-evidence?archiveItemId=QA-SOURCE-165',200,{items:[
    {receiptRef:'qa-ref-incomplete',verified:false,issues:['QA 證據未補齊'],
      facts:{title:'QA 材料標題',canonicalUrl:'https://example.invalid/source/165',summary:'QA 材料摘要',sourceClaimState:'UNKNOWN',evidence:{publicFacts:{priceText:'合成資料：售價待核對',currencyStatus:'未知'}}}},
    {receiptRef:'qa-ref-complete',verified:true,issues:[],facts:{title:'QA 另一份材料'}}
  ]}]
]},async({page:p,snap})=>{
  await open(p,newDoc);
  await shown(heading(p,'新增私人草稿'));
  await button(p,'讀取此件已登記實證').click();
  const option=p.getByText('實證仍有缺口：QA 證據未補齊',{exact:true});
  await shown(option);
  await shown(p.getByText('實證檢查完整：',{exact:true}));
  assert.equal(await titleInput(p).inputValue(),'');
  await option.locator('..').getByRole('button',{name:'帶入這份實證與原事實',exact:true}).click();
  assert.equal(await titleInput(p).inputValue(),'QA 材料標題');
  assert.equal(await field(p,'來源實證引用').inputValue(),'qa-ref-incomplete');
  assert.equal(await field(p,'來源標示價格（不推定成交總額）').inputValue(),'合成資料：售價待核對');
  assert.equal(await field(p,'幣別證據／未知').inputValue(),'未知');
  await shown(option);
  await shown(button(p,'保存私人待審'));
  await snap('read-evidence-local-only');
});

// Check language independently of the working draft functionality. Chinese text
// with a known simplified-character match is evidence of a finding, not PASS.
qa('traditional-chinese-management-copy-observations',980,{reads:[
  session,['/records',200,{items:[row(1,'QA 未修改快照','PUBLISHED')],nextCursor:null}],
  session,['/records/'+doc.id,200,doc]
]},async({page:p,snap,record})=>{
  const simplified=/[对开与决门槛验]/gu;
  const observations=[];
  const observe=async(locator,line,tag)=>{
    await shown(locator);
    const value=await locator.innerText(), matches=[...new Set(value.match(simplified)??[])];
    observations.push({line,text:value,simplified:matches,result:matches.length?'FINDING':'NO_FINDING'});
    await locator.scrollIntoViewIfNeeded();
    await snap(tag);
  };
  await open(p);
  await observe(p.getByText(/^公開快照（.*有效期限）$/),40,'snapshot-list-copy');
  await open(p,'/'+doc.id);
  await shown(heading(p,'修改來源資料'));
  await p.getByText('目前公開快照（不是待審內容）',{exact:true}).click();
  await observe(p.getByText(/原查核時間；保存草稿不延長期限。$/),43,'snapshot-deadline-copy');
  await observe(p.getByText(/^引用必須已由既有.*通道登記/),44,'registered-evidence-copy');
  record.languageObservations=observations;
});
