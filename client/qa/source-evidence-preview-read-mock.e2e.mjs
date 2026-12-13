import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4463);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-evidence-preview-read');
const path='/manage/source-evidence';
const accountPath='/api/source-manager/session';
const prefix='/api/source-manager';
const good={reads:[['/session',200,{evidenceRegistrationAllowed:false}]]};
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
      if (!u.search && pending[0] && path===prefix+pending[0][0]){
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
const statuses=r=>r.requests.map(x=>[x.path,x.status]);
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'私人來源實證登錄'));clean(record);assert.deepEqual(statuses(record),[[accountPath,200]]);record.result='PASS';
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
const batchFile=p=>p.getByLabel('批次登錄JSON檔',{exact:true});
const batchInput=p=>p.locator('main textarea').filter({visible:true});
const preview=p=>button(p,'準備登錄預覽');
const submit=p=>button(p,'登錄私人來源證據（不發布）');
const open=async(p,query='')=>{
  await p.goto(origin+path+query);
  await shown(heading(p,'私人來源實證登錄'));
};
const op='11111111-1111-4111-8111-111111111163';
const item='QA-EXAMPLE-163';
const recordId='22222222-2222-4222-8222-222222222163';
const receiptRaw='{"actualCheckedAt":"2026-10-12T14:41:39.334Z","items":[]}\n';
const manifest=JSON.stringify({entries:[{
  archiveItemId:item,
  facts:{title:'QA 合成熱水瓶',canonicalUrl:'https://example.invalid/source/163',
    checkedAt:'2026-10-12T14:41:39.334Z',
    evidence:{sourceCheckRef:'source:'+createHash('sha256').update(receiptRaw).digest('hex')}},
  sourceReceiptJson:receiptRaw,coordinateEvidence:null
}]});

qa('old-session-does-not-gain-preview-controls',390,good,async({page:p,snap})=>{
  await open(p);
  await shown(p.getByText(/登錄權限：未授權；舊登入不升權/));
  await shown(p.getByRole('alert').filter({hasText:'本頁不接收管理密碼'}));
  assert.equal(await p.locator('input[type=password]').count(),0);
  for(const field of [batchFile(p),batchInput(p),preview(p)]) assert(await field.isDisabled());
  assert.equal(await p.getByRole('link',{name:'安全登入',exact:true}).getAttribute('href'),'/manage/login');
  assert.equal(await p.getByRole('link',{name:'來源管理',exact:true}).getAttribute('href'),'/manage/source-items');
  await snap('old-session-no-entry');
});

qa('missing-single-record-is-not-substituted',980,{reads:[
  ['/session',200,permitted],['/records/'+recordId,404,{}]
]},async({page:p,snap})=>{
  await open(p,'?id='+recordId);
  await shown(text(p,'此ID尚未讀回，不能以其他商品替代。'));
  assert.equal(await heading(p,'單件原始材料').count(),0);
  assert.equal(await p.getByLabel('來源原始收據JSON檔',{exact:true}).count(),0);
  assert.equal(await submit(p).count(),0);
  assert(await batchInput(p).isVisible());
  await snap('missing-target-record');
});

qa('batch-file-preview-is-local-and-goes-stale-after-edit',390,{reads:[['/session',200,permitted]]},async({page:p,snap})=>{
  await open(p);
  await batchFile(p).setInputFiles({name:'qa.json',mimeType:'application/json',buffer:Buffer.from(manifest)});
  await p.waitForFunction(expected=>document.querySelector('textarea')?.value===expected,manifest);
  await preview(p).click();
  await shown(heading(p,'待登錄1件；尚未保存或發布'));
  await shown(text(p,'QA 合成熱水瓶'));
  await shown(text(p,'穩定ID：'+item));
  await shown(p.getByText(/實際來源查核：2026-10-12T14:41:39.334Z；庫存：UNKNOWN/));
  assert(await submit(p).isEnabled());
  await snap('local-preview-no-save');
  await batchInput(p).fill('{"entries":[]}');
  await submit(p).waitFor({state:'detached'});
  await preview(p).click();
  await shown(p.getByRole('alert').filter({hasText:/ONE_TO_20_SOURCE_EVIDENCE_REQUIRED|1至20|1 到 20|1～20|尚未確認/}));
  assert.equal(await heading(p,'待登錄1件；尚未保存或發布').count(),0);
  assert.equal(await submit(p).count(),0);
  await snap('old-preview-removed');
});

qa('uncertain-receipt-only-rechecks-original-operation',980,{reads:[
  ['/session',200,permitted],['/reference-evidence/operations/'+op,503,{}],
  ['/reference-evidence/operations/'+op,200,{state:'RECORDED',publicationActions:0,operationId:op,
    records:[{archiveItemId:item,recordId:null,receiptRef:'source:evidence/qa-163',verified:false,
    issues:['PUBLIC_COORDINATE_ADMINISTRATIVE_CONFLICT']}]}]
]},async({page:p,snap})=>{
  await open(p,'?operationId='+op);
  const recheck=button(p,'查核原登錄結果');
  for(const field of [batchFile(p),batchInput(p),preview(p)]) assert(await field.isDisabled());
  await recheck.click();
  await shown(text(p,'原操作尚未確認。保留操作編號，不重新登錄或另產生收據。'));
  assert.equal(new URL(p.url()).searchParams.get('operationId'),op);
  assert(await batchInput(p).isDisabled());
  await snap('original-still-unconfirmed');
  await recheck.click();
  const result=p.getByRole('region',{name:'登錄結果',exact:true});
  await shown(result.getByText('HOLD：證據仍有缺口',{exact:true}));
  await shown(result.getByText(/本次發布0件/));
  await shown(result.getByText(/行政區與公共點資料衝突/));
  assert.equal(new URL(p.url()).searchParams.has('operationId'),false);
  assert.equal(await result.getByRole('link',{name:'開啟同來源待審表單'}).getAttribute('href'),'/manage/source-items/new?archiveItemId='+item);
  await snap('read-back-hold-zero-publication');
});
