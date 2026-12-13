import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4490);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-historical-notes');
const path='/changelog';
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'進版日誌 (Changelog)'));await shown(heading(page,'探索地圖放上所有有公開位置的商品'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const open=async page=>{
 await page.goto(origin+path);
 await shown(heading(page.getByRole('main'),'進版日誌 (Changelog)'));
};
const release=async(page,title,tag,date,type)=>{
 const card=heading(page.getByRole('main'),title).locator('../..');
 for(const value of [tag,date,type])await shown(plain(card,value));
 return card;
};
const fragment=(p,s)=>p.getByText(s,{exact:false});
async function textFits(loc){
 await shown(loc);
 return loc.evaluate(el=>{
  const range=document.createRange();range.selectNodeContents(el);
  const boxes=[...range.getClientRects()];
  const card=el.closest('.overflow-hidden').getBoundingClientRect();
  return boxes.length>0&&boxes.every(b=>b.left>=Math.max(card.left,0)-.5&&b.right<=Math.min(card.right,innerWidth)+.5);
 });
}

async function notes(card, fragments) {
 for(const value of fragments) {
  const line=fragment(card,value);
  assert.equal(await line.count(),1);
  assert(await textFits(line),value);
 }
}
async function beforeRelease(earlier,later) {
 assert(await earlier.evaluate((el,other)=>Boolean(el.compareDocumentPosition(other)&Node.DOCUMENT_POSITION_FOLLOWING),await later.elementHandle()));
}
qa('ai-capacity-and-queue-notes-keep-separate-versions',390,async({page,snap})=>{
 await open(page);
 const capacity=await release(page,'AI 額度用完時，按下去之前就會看到滿載說明','v2.0.875','2026-12-04','Fullstack');
 const queue=await release(page,'AI 排隊會顯示前面幾件和大約多久','v2.0.873','2026-12-04','Fullstack');
 await notes(capacity,['按鈕旁會先寫「滿載」和從幾點開始','照片會留在排隊等恢復，不再直接判失敗']);
 await notes(queue,['會顯示前面還有幾件、大約多久完成','一天內沒有恢復才停止，不扣次數','辨識 3 次都沒有成功的照片不再顯示「重新辨識」']);
 assert.equal(await fragment(capacity,'一天內沒有恢復才停止').count(),0);
 await beforeRelease(capacity,queue);
 await capacity.scrollIntoViewIfNeeded();await snap('capacity');
 await queue.scrollIntoViewIfNeeded();await snap('queue');
});
qa('giveaway-historical-quota-is-not-shown-as-the-new-rule',980,async({page,snap})=>{
 await open(page);
 const next=await release(page,'贈物代問不限次數','v2.0.864','2026-11-30','Fullstack');
 const old=await release(page,'新贈物自動代問與抽籤','v2.0.863','2026-11-30','Fullstack');
 await notes(next,['不再有每天件數上限，也不用代問額度','贈物通知設定拿掉「每天最多自動代問」']);
 await notes(old,['每天最多 1 到 3 件，每次用掉 1 次代問額度','贈送者答應給之後抽籤選出一位','贈物通知改成在視窗裡設定']);
 assert.equal(await fragment(next,'每天最多 1 到 3 件').count(),0);
 await beforeRelease(next,old);
 await next.scrollIntoViewIfNeeded();await snap('later-rule');
 await old.scrollIntoViewIfNeeded();await snap('historical-rule');
});
qa('share-release-notes-separate-public-reads-from-private-details',390,async({page,snap})=>{
 await open(page);
 const expiry=await release(page,'登入過期時仍可查看分享的商品','v2.0.859','2026-11-29','Frontend');
 const share=await release(page,'商品可加入願望清單與分享；願望分享附上連結','v2.0.856','2026-11-19','Fullstack');
 await notes(expiry,['不再被帶到登入頁，會直接顯示分享內容','需要帳號的頁面維持先登入、登入後回到原頁']);
 await notes(share,['公開來源與合作來源商品也有自己的商品頁','照片、備註與參考連結不會分享','商品與願望的分享文字在網頁與 APP 相同','登入後會回到那份清單']);
 await beforeRelease(expiry,share);
 await share.scrollIntoViewIfNeeded();await snap('wish-sharing-scope');
});
