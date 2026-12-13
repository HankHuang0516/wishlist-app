import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4491);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-manager-region-options');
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
async function open(p){
 await p.goto(origin+path+'/new?archiveItemId=QA-REGION-191');
 await shown(heading(p,'新增私人草稿'));
 await p.getByText('進階：位置、日期與證據（可稍後補齊）',{exact:true}).click();
}
async function region(p, countyName, expected, selected) {
 const county=select(p,'縣市'), district=select(p,'行政區');
 await county.selectOption(countyName);
 assert.equal(await county.inputValue(),countyName);
 assert.equal(await district.inputValue(),'');
 assert.deepEqual(await district.locator('option').evaluateAll(options=>options.map(o=>o.value)),['',...expected]);
 assert.equal(await district.locator('option:checked').innerText(),'待核實');
 await district.selectOption(selected);
 assert.equal(await district.inputValue(),selected);
 for(const label of ['已核對公共地標','公共地址（不是私人住址）','真實公共點緯度','真實公共點經度']){
  assert.equal(await p.getByLabel(label,{exact:true}).inputValue(),'');
 }
}
qa('hsinchu-city-and-county-never-share-district-options',980,{reads:[session]},async({page:p,snap})=>{
 await open(p);
 await region(p,'新竹市',['北區','東區','香山區'],'香山區');
 await region(p,'新竹縣',['竹北市','湖口鄉','新豐鄉','新埔鎮','關西鎮','芎林鄉','寶山鄉','竹東鎮','五峰鄉','橫山鄉','尖石鄉','北埔鄉','峨眉鄉'],'五峰鄉');
 await snap('county-not-city');
});
qa('island-counties-have-their-own-districts',390,{reads:[session]},async({page:p,snap})=>{
 await open(p);
 await region(p,'連江縣',['南竿鄉','北竿鄉','莒光鄉','東引鄉'],'東引鄉');
 await region(p,'金門縣',['金沙鎮','金湖鎮','金寧鄉','金城鎮','烈嶼鄉','烏坵鄉'],'烏坵鄉');
 await snap('kinmen-not-lienchiang');
});
qa('clearing-chiayi-county-restores-unknown-without-saving',980,{reads:[session]},async({page:p,snap})=>{
 await open(p);
 await region(p,'嘉義市',['西區','東區'],'東區');
 await region(p,'嘉義縣',['番路鄉','梅山鄉','竹崎鄉','阿里山鄉','中埔鄉','大埔鄉','水上鄉','鹿草鄉','太保市','朴子市','東石鄉','六腳鄉','新港鄉','民雄鄉','大林鎮','溪口鄉','義竹鄉','布袋鎮'],'阿里山鄉');
 await snap('county-district-without-coordinates');
 await select(p,'縣市').selectOption('');
 const district=select(p,'行政區');
 assert.equal(await district.inputValue(),'');
 assert.deepEqual(await district.locator('option').allTextContents(),['待核實']);
 await snap('unknown-restored');
});
