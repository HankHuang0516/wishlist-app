import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4217);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'privacy-unknown-navigation');
const path='/privacy';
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
async function setupCase(name,width,locale="zh-TW") {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
      }
    },locale);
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'隱私權政策'));await shown(heading(page,'1. 適用範圍'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale);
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
const plain=(p,t)=>p.getByText(t,{exact:true});
const zhSections=[
 '1. 適用範圍','2. 我們處理的資料','3. 使用目的與 AI 處理','4. 公開範圍與服務供應商',
 '5. 權限與安全','6. 保存、刪除與您的選擇','7. 聯絡與政策更新',
];
qa('privacy-disclosures-and-narrow-layout',320,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'隱私權政策'));
 const main=page.getByRole('main');
 for(const h of zhSections)await shown(heading(main,h));
 const data=heading(main,zhSections[1]).locator('..');
 for(const label of ['帳號與個人資料：','您建立的內容：','付款與權益：','位置：','技術與分析資料：'])await shown(plain(data,label));
 await shown(heading(main,zhSections[4]).locator('..').getByText(/拒絕定位後仍可手動選擇地區/));
 await shown(plain(data,'位置：您可手動設定地區，或選擇授予使用期間的定位權限來找附近商品。公開地圖上的商品位置採概略座標；面交地點僅提供相關對話參與者查看，不作為公開地圖標記。'));
 await shown(plain(main,'聊天補傳的商品照片依對話成員權限提供存取，不會因補傳照片而自動送交 AI 辨識；伺服器會重新編碼並移除 EXIF 中繼資料。照片畫面本身仍可能包含個人資訊，請在傳送前自行檢查。'));
 await shown(plain(main,'最後更新日期：2026-10-25'));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
 await snap('policy');
});
for(const [name,target,targetTitle] of [
 ['在網頁提出刪除帳號與相關資料的要求','/account-deletion','刪除 Weesh（Wishlist.ai）帳號與相關資料'],
 ['支援頁面','/support','Wishlist.ai 支援與聯絡']
]){
 qa('privacy-link-'+target.slice(1),390,async({page,snap})=>{
   const start=origin+path+'?qa-return=policy';
   await page.goto(start);
   const a=page.getByRole('main').getByRole('link',{name,exact:true});
   assert.equal(await a.getAttribute('href'),target);
   await a.click();await page.waitForURL(origin+target);await shown(heading(page,targetTitle));
   if(target==='/account-deletion')await snap('instructions-only');
   await page.goBack();await page.waitForURL(start);await shown(heading(page,'隱私權政策'));
 });
}
for(const [tag,width] of [['narrow',320],['wide',980]]){
 qa('unknown-path-guest-'+tag,width,async({page,snap,record})=>{
   await page.goto(origin+'/qa-no-such-page?example=1');
   const main=page.getByRole('main');
   await shown(heading(main,'404'));await shown(heading(main,'發生錯誤'));
   await shown(plain(main,'The page you are looking for does not exist or has been moved.'));
   const back=button(main,'返回');
   await shown(back);
   const fit=await back.evaluate(el=>{
     const r=el.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
     return r.height>=44&&r.width>=44&&hit!==null&&el.contains(hit);
   });
   assert.equal(fit,true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   assert.equal(new URL(page.url()).pathname,'/qa-no-such-page');
   if(tag==='narrow')await snap('not-found');
 });
}

qa('privacy-english-link-support',390,async({page})=>{
 const start=origin+path+'?qa-return=english';
 await page.goto(start);await shown(heading(page,'Privacy Policy'));
 const support=page.getByRole('main').getByRole('link',{name:'support page',exact:true});
 await shown(support);await support.click();await page.waitForURL(origin+'/support');
 await page.goBack();await page.waitForURL(start);await shown(heading(page,'Privacy Policy'));
},'en-US');
