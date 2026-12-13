import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4480);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-release-boundaries');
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

qa('latest-map-and-gift-notes-retain-rollout-boundaries',390,async({page,snap})=>{
 await open(page);
 const map=await release(page,'探索地圖放上所有有公開位置的商品','v2.0.877','2026-12-10','Fullstack');
 const gift=await release(page,'刊登好物可以直接選「贈物」','v2.0.876','2026-12-05','Frontend');
 const mapText=fragment(map,'沒有公開位置的商品不放上地圖，地圖上方會寫出件數，可以點去商品列表看。');
 await shown(mapText);
 await shown(fragment(map,'點開一堆後每次載入 60 件'));
 const giftText=fragment(gift,'App 會在下一版一起更新。');
 await shown(giftText);
 await shown(fragment(gift,'選了售價就是免費贈送、不用自己填 0'));
 assert(await textFits(mapText));assert(await textFits(giftText));
 assert(await map.evaluate((el,gift)=>el.compareDocumentPosition(gift)&Node.DOCUMENT_POSITION_FOLLOWING,await gift.elementHandle()));
 await gift.scrollIntoViewIfNeeded();await snap('gift-web-versus-next-app-release');
});

qa('december-inquiry-time-and-back-navigation-notes-do-not-merge',980,async({page,snap})=>{
 await open(page);
 const back=await release(page,'返回回到上一步','v2.0.871','2026-12-03','Fullstack');
 const inquiry=await release(page,'代問清單顯示時間、由新到舊','v2.0.870','2026-12-03','Fullstack');
 await shown(fragment(back,'App 的部分隨下一版 App 更新。'));
 assert.equal(await fragment(inquiry,'App 的部分隨下一版 App 更新。').count(),0);
 await shown(fragment(inquiry,'最近有動態（送出問題、賣家回覆）的排最上面'));
 await shown(fragment(inquiry,'App 聊天清單的時間在昨天以前會加上日期'));
 await inquiry.scrollIntoViewIfNeeded();await snap('distinct-december-releases');
});

qa('historical-notes-distinguish-map-consent-and-partial-read-evidence',390,async({page,snap})=>{
 await open(page);
 const paging=await release(page,'探索公開商品與來源分頁修正','v2.0.739','2026-10-24','Frontend');
 await shown(fragment(paging,'未在地圖顯示的商品不再被誤隱藏；地圖仍遵守原顯示同意與期限。'));
 const pagination=fragment(paging,'超過500筆也保留已讀結果並可繼續載入');
 assert(await textFits(pagination));
 await paging.scrollIntoViewIfNeeded();await snap('archive-map-consent');
 const evidence=await release(page,'探索查詢證據','v2.0.733','2026-10-12','Frontend');
 await shown(fragment(evidence,'唯讀檢視與匯出分頁、公開識別、終頁及去重證據，不新增請求。'));
 const partial=fragment(evidence,'未開放、404、失敗或未完成明確區分，不當成功零件');
 assert(await textFits(partial));
 await evidence.scrollIntoViewIfNeeded();await snap('archive-partial-read');
});
