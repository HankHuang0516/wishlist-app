import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4223);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'guest-home-read');
const path='/';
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
async function setupCase(name,width,locale="zh-TW",summary={ status:200, count:1234 }) {
    const context=await browser.newContext({viewport:{width,height:820},locale});
    const page=await context.newPage();
    const record={name,width,locale,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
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
      if(path==='/api/source-leads/summary'&&!u.search){
        entry.status=summary.status;
        return route.fulfill({status:summary.status,json:summary.status===200?{enabled:true,count:summary.count}:{}});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'整理你的願望。'));await shown(page.getByText('公開來源：1,234 筆',{exact:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale,summary={status:200,count:1234}) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,locale,summary);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),[summary.status]);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const main=p=>p.getByRole('main');
const zhCards=[
 ['拍一下，願望就記住了 📱','AI 自動幫你找到商品名稱、價格和購買連結'],
 ['送禮不踩雷，朋友說讚 🎁','分享你的願望清單，讓朋友知道你想要什麼'],
 ['願望不再忘記 ✨','依照場合分類，生日、節日、犒賞自己都能輕鬆管理'],
 ['偷看清單，送進心坎 💕','另一半偷偷查看願望，買到心儀禮物超幸福'],
];
qa('guest-home-positive-count-and-feature-scroll',390,async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(main(page),'整理你的願望。'));
 await shown(plain(main(page),'AI 智慧許願清單，拍照就能記錄。分享給朋友，送禮不再煩惱。'));
 const count=main(page).getByRole('link',{name:'公開來源：1,234 筆',exact:true});
 await shown(count);assert.equal(await count.getAttribute('href'),'/explore');
 await shown(plain(main(page),'資料參考 · 庫存待確認'));
 await snap('count');
 await button(main(page),'了解更多').click();
 await page.waitForFunction(()=>Math.abs(document.querySelector('#features').getBoundingClientRect().top)<100);
 for(const [h,d] of zhCards){
   const card=heading(main(page),h).locator('../..');await shown(heading(card,h));await shown(plain(card,d));
   const img=card.getByRole('img',{name:h,exact:true});
   await shown(img);assert(await img.evaluate(el=>el.complete && el.naturalWidth>0));
 }
 await shown(heading(main(page),'AI 整合 · 公開 API'));await snap('features');
 assert.equal(await main(page).locator('a button').count(),0);
});
qa('guest-home-zero-count-english-api-entry',980,async({page})=>{
 const summary=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/source-leads/summary');
 await page.goto(origin+path);await summary;
 await shown(heading(main(page),'Organize your desires.'));
 await shown(heading(main(page),'Snap it, save it 📱'));
 assert.equal(await main(page).locator('[data-public-source-count]').count(),0);
 const api=main(page).getByRole('link',{name:/AI integration · Public API/});
 await shown(api);assert.equal(await api.getAttribute('href'),'/api-showcase');
 await api.click();await page.waitForURL(origin+'/api-showcase');
 assert.equal(await main(page).getByRole('heading',{level:1}).count(),1);
},'en-US',{status:200,count:0});
qa('guest-home-503-no-misleading-count-login-still-works',390,async({page})=>{
 const summary=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/source-leads/summary'&&r.status()===503);
 await page.goto(origin+path);await summary;
 await shown(heading(main(page),'整理你的願望。'));
 assert.equal(await main(page).locator('[data-public-source-count]').count(),0);
 const start=main(page).getByRole('link',{name:'開始使用',exact:true});await shown(start);
 await start.click();await page.waitForURL(origin+'/login');
},'zh-TW',{status:503});
