import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4216);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'partners-navigation');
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'讓好物，遇見正在尋找它的人。'));await shown(heading(page,'先小量驗證，再決定是否擴大'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const hero='讓好物，遇見正在尋找它的人。';
const requirements=[
 '可追蹤的商品 ID 與原始商品連結',
 '商品名稱、實際交易方式與明示價格',
 '可展示的原圖／縮圖及其使用授權',
 '商品實際所在縣市／行政區／門市、最後確認在售時間與失效時間',
 '售出、下架或撤回時的更新方式',
];
const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,name)=>p.getByRole('link',{name,exact:true});
qa('partners-principles-and-cooperation-anchor',390,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,hero));
 assert.equal(await page.title(),'供給合作｜Wishlist.ai');
 const main=page.getByRole('main');
 await shown(plain(main,'全台二手商品合作招募，先雙北小量試點'));
 const principles=main.getByRole('region',{name:'合作原則'});
 for(const h of ['讓需求找到供給','交易方式由來源決定','授權與撤回優先'])await shown(heading(principles,h));
 await shown(plain(principles,'讓願望與商品資訊有機會相互比對；試點不保證流量、成交或特定排名。'));
 await shown(plain(principles,'先確認商品、照片與文字的使用範圍；售出、失效或撤回時停止展示，不擅自轉載私人資訊。'));
 await snap('intro');
 const jump=link(main,'查看合作方式');
 await jump.click();await page.waitForURL(origin+path+'#cooperation');
 const details=page.locator('#cooperation');
 await shown(heading(details,'先小量驗證，再決定是否擴大'));
 await shown(heading(details,'一件商品需要哪些資料？'));
 const y=await details.evaluate(el=>el.getBoundingClientRect().top);
 assert(y>=-5 && y<300,'點擊章節連結應捲到合作流程，而不是只改網址');
 for(const label of ['01 確認權利與展示方式。','02 提供少量在售樣本。','03 私人預檢與審核。'])await shown(plain(details,label));
 for(const value of requirements)await shown(details.getByRole('listitem').filter({hasText:value}));
 await snap('cooperation');
});
for(const [label,width,n] of [['聯絡 Wishlist.ai',390,'top'],['提出合作意向',980,'bottom']]){
 qa('partners-'+n+'-inquiry-and-browser-back',width,async({page,snap})=>{
   const start=origin+path+'?qa-return='+n;
   await page.goto(start);await shown(heading(page,hero));
   const action=link(page,label);
   assert.equal(await action.getAttribute('href'),'/partners/inquiry');
   await action.click();await page.waitForURL(origin+'/partners/inquiry');
   await shown(heading(page,'提出合作意向'));
   await shown(plain(page,'歡迎全台二手商品來源洽談，先從雙北 3–10 件在售商品小量試點。提交本表不構成商品、圖文或 AI 處理授權；取得逐件許可後才私人預檢與審核。'));
   if(n==='top')await snap('inquiry');
   await page.goBack();await page.waitForURL(start);await shown(heading(page,hero));
   assert.equal(await page.title(),'供給合作｜Wishlist.ai');
 });
}
