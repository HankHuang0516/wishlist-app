import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4471);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-evidence-single-record');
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

const doc={id:recordId,archiveItemId:item,recordRevision:4,title:'QA 既有記錄名稱',
  canonicalUrl:'https://example.invalid/qa/source/171',latitude:23,longitude:121,evidence:{}};
const sourceRaw=JSON.stringify({
  source:{canonicalUrl:doc.canonicalUrl},actualCheckedAt:'2026-10-12T14:41:39.334Z',
  items:[{sourceKey:item,name:'QA 合成原件名稱',summary:'僅本機測試'}]
})+'\n';
const xml='<node id="1000000000000" version="2" lat="20.01" lon="118.01"/>\n';
const coordinates='https://example.invalid/qa/coordinate/171';
const locationRaw=JSON.stringify({coordinateEvidence:{sourceUrl:coordinates,nodeXml:xml}});
const hash=s=>createHash('sha256').update(s).digest('hex');
const reads={reads:[['/session',200,permitted],['/records/'+recordId,200,doc]]};
const blob=(name,raw)=>({name,mimeType:'application/json',buffer:Buffer.from(raw)});
const files=p=>({
 source:p.getByLabel('來源原始收據JSON檔',{exact:true}),coordinate:p.getByLabel('座標觀測收據JSON檔',{exact:true}),
 sourceHash:p.getByLabel('來源原件SHA-256（有既有雜湊時請填）',{exact:true}),
 coordinateHash:p.getByLabel('原始XML SHA-256（有既有雜湊時請填）',{exact:true}),
 readRef:p.getByLabel('實際座標觀測收據引用',{exact:true})
});
const details=async p=>{
 await open(p,'?id='+doc.id);
 await shown(heading(p,'單件原始材料'));
 assert.equal(await p.getByRole('heading',{name:'私人來源實證登錄'}).count(),1);
};
const readyHeading=p=>heading(p,'待登錄1件；尚未保存或發布');
qa('matching-single-files-keep-source-time-and-request-url',980,reads,async({page:p,snap})=>{
  await details(p);
  await shown(text(p,`資料ID：${doc.id}；穩定來源ID：${item}`));
  await shown(text(p,'QA 既有記錄名稱；目前版本4，不使用舊收據的revision覆蓋資料。'));
  const f=files(p);
  await f.source.setInputFiles(blob('synthetic-source.json',sourceRaw));
  await f.coordinate.setInputFiles(blob('synthetic-location.json',locationRaw));
  await f.sourceHash.fill(hash(sourceRaw));
  await f.coordinateHash.fill(hash(xml));
  await f.readRef.fill('source:library/qa-coordinate-read');
  await preview(p).click();
  await shown(readyHeading(p));
  await shown(text(p,'QA 合成原件名稱'));
  await shown(text(p,'來源：'+doc.canonicalUrl));
  await shown(text(p,'座標實際讀取URL：'+coordinates));
  await shown(text(p,'原件引用：source:'+hash(sourceRaw)));
  await shown(text(p,'實際來源查核：2026-10-12T14:41:39.334Z；庫存：UNKNOWN'));
  await shown(p.getByText(/不是OSM簽發的收據。讀取座標不刷新原商品查核時間。/));
  await readyHeading(p).scrollIntoViewIfNeeded();await snap('exact-source-and-coordinate-preview');
});
qa('wrong-source-digest-and-different-item-never-preview',390,reads,async({page:p,snap})=>{
  await details(p);
  const f=files(p);
  await f.source.setInputFiles(blob('synthetic-source.json',sourceRaw));
  await f.sourceHash.fill('0'.repeat(64));
  await preview(p).click();
  await shown(p.getByRole('alert').filter({hasText:'來源原件SHA-256不一致'}));
  assert.equal(await submit(p).count(),0);
  await snap('source-hash-refused');
  const wrong=sourceRaw.replace(item,'QA-DIFFERENT-ITEM');
  await f.source.setInputFiles(blob('different-source.json',wrong));
  await f.sourceHash.fill(hash(wrong));
  await preview(p).click();
  await shown(p.getByRole('alert').filter({hasText:'原件的來源或商品ID與目前資料不一致。'}));
  assert.equal(await submit(p).count(),0);
  await snap('different-item-refused');
});
qa('coordinate-receipt-and-digest-required-before-local-preview',980,reads,async({page:p,snap})=>{
  await details(p);
  const f=files(p);
  await f.source.setInputFiles(blob('synthetic-source.json',sourceRaw));
  await f.coordinate.setInputFiles(blob('synthetic-location.json',locationRaw));
  await f.coordinateHash.fill('0'.repeat(64));
  await preview(p).click();
  await shown(p.getByRole('alert').filter({hasText:'座標XML原件SHA-256不一致'}));
  assert.equal(await submit(p).count(),0);
  await f.coordinateHash.fill(hash(xml));
  await preview(p).click();
  await shown(p.getByRole('alert').filter({hasText:'請提供實際座標觀測收據引用'}));
  assert.equal(await submit(p).count(),0);
  await snap('missing-reference-refused');
  await f.readRef.fill('source:library/qa-coordinate-read');
  await preview(p).click();
  await shown(readyHeading(p));
  assert.equal(await p.getByRole('alert').count(),0);
  await snap('corrected-coordinate-preview');
});
