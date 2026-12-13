import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4464);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-manager-readback');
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
qa('snapshot-and-draft-statuses-stay-distinct-on-next-page',390,{reads:[
  session,['/records',200,{items:[row(1,'QA 未修改快照','PUBLISHED'),published,row(3,'QA 私人待審','DRAFT')],nextCursor:'qa-page2'}],
  ['/records?cursor=qa-page2',503,{}],
  ['/records?cursor=qa-page2',200,{items:[row(2,'QA 重複列不可覆蓋', 'PUBLISHED'),row(4,'QA 已撤回','WITHDRAWN')],nextCursor:null}]
]},async({page:p,snap})=>{
  await open(p);
  const item=name=>p.getByRole('listitem').filter({has:link(p,name)});
  await shown(item('QA 未修改快照').getByText(/^公開快照（.*有效期限）$/));
  await shown(item('QA 公開快照').getByText('公開快照＋私人待審修改',{exact:true}));
  await shown(item('QA 私人待審').getByText('私人待審',{exact:true}));
  const next=button(p,'讀取下一頁');
  await next.click();
  await shown(text(p,'服務暫時無法確認結果。'));
  assert.equal(await p.getByRole('listitem').filter({has:link(p,/^QA/)}).count(),3);
  assert(await next.isEnabled());
  await snap('next-read-failed-first-page-kept');
  await next.click();
  await shown(item('QA 已撤回').getByText('已撤回',{exact:true}));
  assert.equal(await link(p,'QA 公開快照').count(),1);
  assert.equal(await link(p,'QA 重複列不可覆蓋').count(),0);
  assert.equal(await next.count(),0);
  await snap('snapshot-and-review-statuses');
});

qa('local-edit-discard-needs-confirmation-before-rereading-same-id',980,{reads:[
  session,['/records/'+doc.id,200,doc],['/records/'+doc.id,200,{...doc,recordRevision:3,pendingFacts:{...doc.pendingFacts,title:'QA 伺服器新版'}}]
]},async({page:p,snap,record})=>{
  await open(p,'/'+doc.id);
  await shown(heading(p,'修改來源資料'));
  assert.equal(await titleInput(p).inputValue(),draftTitle);
  await shown(button(p,'保存待審修改（保留公開快照）'));
  await titleInput(p).fill('QA 尚未保存的名稱');
  const reread=button(p,'重新讀回最新資料');
  let message;
  p.once('dialog',async d=>{message=d.message();await d.dismiss();});await reread.click();
  assert.equal(message,'重新讀回將放棄未保存修改，繼續？');
  assert.equal(record.requests.length,2);
  assert.equal(await titleInput(p).inputValue(),'QA 尚未保存的名稱');
  p.once('dialog',d=>d.accept());await reread.click();
  await compareValue(p,'input','QA 伺服器新版');
  assert.equal(await titleInput(p).inputValue(),'QA 伺服器新版');
  await shown(text(p,'資料 ID：'+doc.id+'／版本 3'));
  await snap('same-record-new-revision');
});

qa('data-and-evidence-gaps-separate-from-save-or-publish',980,{reads:[
  session,['/records/'+doc.id,200,doc],
  ['/records/'+doc.id+'/validation',200,{dataReady:true,autoReferenceReady:false,autoReferenceIssue:'QA 待補原始查核',publicSnapshotCurrentlyValid:true}],
  ['/records/'+doc.id+'/validation',200,{dataReady:false,autoReferenceReady:false,issue:'QA 待補位置',publicSnapshotCurrentlyValid:false}],
  ['/records/'+doc.id+'/history',200,{entries:[{revision:2,action:'QA 已保存私人修改'}]}]
]},async({page:p,snap})=>{
  await open(p,'/'+doc.id);
  const check=button(p,'查核資料缺口（不是發布批准）');
  await check.click();
  await shown(text(p,'資料結構完整，受信實證仍有缺口：QA 待補原始查核 公開快照目前仍符合資料條件。'));
  await snap('structure-ready-evidence-incomplete');
  await check.click();
  await shown(text(p,'資料仍有缺口：QA 待補位置 公開快照目前不符合資料條件或已到期。'));
  assert.equal(await p.getByText(/受信實證檢查通過，可由受限保存流程自動展示/).count(),0);
  await button(p,'讀取操作歷史').click();
  await shown(p.locator('pre').filter({hasText:'QA 已保存私人修改'}));
  assert.equal(await titleInput(p).inputValue(),draftTitle);
  await snap('data-gap-and-separate-history');
});
