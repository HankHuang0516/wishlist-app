import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4492);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-manager-location-isolation');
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
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const select=(p,label)=>p.locator('label').filter({hasText:new RegExp('^'+label)}).locator('select');
const advanced=p=>p.getByText('進階：位置、日期與證據（可稍後補齊）',{exact:true});
const options=d=>d.locator('option').evaluateAll(items=>items.map(o=>o.value));
const id='11111111-1111-4111-8111-000000000192';
const initial={id,archiveItemId:'QA-192',recordRevision:4,status:'PUBLISHED',title:'QA 合成公開資料',
 canonicalUrl:'https://example.invalid/public-record',county:'澎湖縣',district:'白沙鄉',latitude:null,longitude:null,
 pendingFacts:{title:'QA 合成私人修改',canonicalUrl:'https://example.invalid/public-record',county:'宜蘭縣',district:'員山鄉',latitude:null,longitude:null,evidence:{}}};
const yilan=['宜蘭市','頭城鎮','礁溪鄉','壯圍鄉','員山鄉','羅東鎮','三星鄉','大同鄉','五結鄉','冬山鄉','蘇澳鎮','南澳鄉'];
const penghu=['馬公市','西嶼鄉','望安鄉','七美鄉','白沙鄉','湖西鄉'];
const taoyuan=['中壢區','平鎮區','龍潭區','楊梅區','新屋區','觀音區','桃園區','龜山區','八德區','大溪區','復興區','大園區','蘆竹區'];
const keelong=['仁愛區','信義區','中正區','中山區','安樂區','暖暖區','七堵區'];
const recordPath='/records/'+id;
async function open(p,suffix,caption='修改來源資料'){
 await p.goto(origin+path+suffix);
 await shown(heading(p,caption));
}
async function advancedOpen(p){
 if(!await select(p,'縣市').isVisible())await advanced(p).click();
 await shown(select(p,'縣市'));
}
async function location(p,county,district,expected){
 const city=select(p,'縣市'),area=select(p,'行政區');
 assert.equal(await city.inputValue(),county);
 assert.equal(await area.inputValue(),district);
 assert.deepEqual(await options(area),['',...expected]);
}
qa('pending-location-never-overwrites-public-snapshot',980,{reads:[session,[recordPath,200,initial]]},async({page:p,snap})=>{
 await open(p,'/'+id);
 await advancedOpen(p);
 await location(p,'宜蘭縣','員山鄉',yilan);
 await select(p,'縣市').selectOption('澎湖縣');
 await location(p,'澎湖縣','',penghu);
 await select(p,'行政區').selectOption('西嶼鄉');
 await location(p,'澎湖縣','西嶼鄉',penghu);
 await p.getByText('目前公開快照（不是待審內容）',{exact:true}).click();
 const frozen=JSON.parse(await p.locator('pre').innerText());
 assert.equal(frozen.county,'澎湖縣');
 assert.equal(frozen.district,'白沙鄉');
 assert.equal(await select(p,'行政區').inputValue(),'西嶼鄉');
 await p.locator('pre').scrollIntoViewIfNeeded();
 await snap('public-snapshot-not-edited');
});
const cleanDraft={...initial,status:'DRAFT',pendingFacts:null,county:'桃園市',district:'大溪區'};
qa('reload-restores-recorded-area-instead-of-unsaved-dropdown',980,{reads:[
 session,[recordPath,200,cleanDraft],session,[recordPath,200,cleanDraft]
]},async({page:p,snap})=>{
 await open(p,'/'+id);
 await advancedOpen(p);
 await location(p,'桃園市','大溪區',taoyuan);
 await select(p,'縣市').selectOption('基隆市');
 await location(p,'基隆市','',keelong);
 await select(p,'行政區').selectOption('暖暖區');
 await location(p,'基隆市','暖暖區',keelong);
 await snap('unsaved-area');
 await p.reload();await shown(heading(p,'修改來源資料'));
 await advancedOpen(p);
 await location(p,'桃園市','大溪區',taoyuan);
 await snap('original-area-after-reload');
});
const op='22222222-2222-4222-8222-000000000192';
qa('unconfirmed-save-pauses-location-change',390,{reads:[session,[recordPath,200,cleanDraft],['/records/operations/'+op,503,{}]]},async({page:p,snap})=>{
 await open(p,'/'+id+'?operationId='+op);
 await advancedOpen(p);
 await location(p,'桃園市','大溪區',taoyuan);
 await shown(p.getByText('原操作結果尚未確認。先查核收據，不重複提交。',{exact:true}));
 const save=button(p,'保存私人待審');
 for(const f of [select(p,'縣市'),select(p,'行政區'),save])assert(await f.isDisabled());
 await button(p,'查核原保存結果').click();
 await shown(p.getByRole('alert').filter({hasText:'服務暫時無法確認結果。'}));
 assert.equal(new URL(p.url()).searchParams.get('operationId'),op);
 await location(p,'桃園市','大溪區',taoyuan);
 for(const f of [select(p,'縣市'),select(p,'行政區'),save])assert(await f.isDisabled());
 await select(p,'縣市').scrollIntoViewIfNeeded();
 await snap('failed-receipt-location-stays-frozen');
});
