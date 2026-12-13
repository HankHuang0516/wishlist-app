import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4534);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-read-and-preview-history');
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg';
      await page.evaluate(async()=>{
        for(const a of document.querySelectorAll('a[href^="mailto:" i]')){
          a.textContent='Email redacted';for(const attr of ['href','title','aria-label'])a.removeAttribute(attr);
        }
        for(const field of document.querySelectorAll('input[type=email],#profile-email')){
          field.value='';field.removeAttribute('placeholder');
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.evaluate(()=>document.body.innerText.includes('@')||
        [...document.querySelectorAll('input,textarea')].some(n=>n.getClientRects().length&&((n.value||'')+(n.placeholder||'')).includes('@'))||
        Boolean(document.querySelector('a[href^="mailto:" i]'))),false,'no email in screenshot DOM');
      await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(locale=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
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
async function textFits(loc){
 await shown(loc);
 return loc.evaluate(el=>{
  const range=document.createRange();range.selectNodeContents(el);
  const boxes=[...range.getClientRects()];
  const card=el.closest('.overflow-hidden').getBoundingClientRect();
  return boxes.length>0&&boxes.every(b=>b.left>=Math.max(card.left,0)-.5&&b.right<=Math.min(card.right,innerWidth)+.5);
 });
}


const cases = [
  {
    "name": "loading-notes-keep-page-and-image-changes-in-their-own-versions",
    "width": 390,
    "cards": [
      {
        "version": "v2.0.851",
        "date": "2026-11-11",
        "scope": "Fullstack",
        "title": "探索與來源地圖第一次開啟的速度",
        "notes": [
          "第一次打開探索時，前幾張商品縮圖與「詢問中／喜歡」人數改為和頁面程式同時開始下載，不再等商品清單回來才開始。",
          "第一次打開來源線索地圖時，第一件的大圖與清單前幾張縮圖也同時開始下載。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.850",
        "date": "2026-11-10",
        "scope": "Fullstack",
        "title": "商品頁第一次開啟的速度",
        "notes": [
          "第一次打開商品頁時，第一張照片改為和頁面程式同時開始下載，不再等商品資料回來才開始。",
          "未登入打開舊版探索連結時，公開來源數量和頁面程式同時讀取。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.849",
        "date": "2026-11-10",
        "scope": "Frontend",
        "title": "第一次開啟的速度",
        "notes": [
          "第一次造訪時，頁面需要的程式與公開資料改為和主程式同時開始下載，不再一段接一段等待；首頁、探索、商品頁與來源線索地圖的開啟時間各少一到兩次往返。",
          "一般探索不再先下載地圖程式庫，開啟探索地圖或舊版分享連結時才載入。",
          "首頁四張功能介紹圖改用 WebP，下載量由約 2.4 MB 降到約 0.26 MB，畫面相同。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.848",
        "date": "2026-11-10",
        "scope": "Fullstack",
        "title": "首頁開啟速度",
        "notes": [
          "登入後首頁的願望配對改為一次讀取全部願望與各自的第一頁配對，不再逐一願望等待；配對結果與排序和原本相同。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.847",
        "date": "2026-11-10",
        "scope": "Fullstack",
        "title": "頁面開啟速度",
        "notes": [
          "探索、首頁與探索內的商品詳情改讀預先整理好的公開目錄，開啟時間由數秒降到一秒左右，顯示內容與原本相同。",
          "來源線索地圖先用一次讀取畫出所有位置與件數；清單改為捲到底或按「載入更多來源」再讀下一頁。",
          "切換頁面不再固定等待，開過的頁面會立即顯示。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.820",
        "date": "2026-10-26",
        "scope": "Fullstack",
        "title": "探索地圖與參考原價說明",
        "notes": [
          "探索列表與地圖共用搜尋及篩選；依分類排列已載入商品縮圖，選取後可辨認原公開概略位置，沒有有效公開位置的商品另外列出。",
          "商品以約參考原價幾折呈現比較，點擊可查看參考原價及來源；沒有足夠依據時不顯示折數。",
          "私人草稿的照片與未使用行銷圖可一併移除，保留已使用生成額度；地圖讀取失敗時明確提示並可手動重載。"
        ],
        "screenshot": true
      }
    ]
  },
  {
    "name": "public-source-and-preview-notes-retain-photo-and-location-boundaries",
    "width": 980,
    "cards": [
      {
        "version": "v2.0.738",
        "date": "2026-10-24",
        "scope": "Fullstack",
        "title": "公開來源數量",
        "notes": [
          "首頁與探索顯示目前實際公開可讀的來源筆數；數量為 0 或尚未確認時不顯示，並註明庫存待確認。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.737",
        "date": "2026-10-22",
        "scope": "Fullstack",
        "title": "未提供地區的外部來源可搜尋",
        "notes": [
          "探索搜尋新增「未提供地區的商品」清單：沒有地區的外部來源不放上地圖，但搜得到，並註明面交地點需聯絡賣家後才知道，寄送不受影響。",
          "只知道縣市的外部來源，各縣市都能以概略位置顯示，不再限於臺北市。",
          "資料庫來源商品可顯示原貼文照片：照片備份到 Flickr 後依商品逐張對應，詳情頁顯示照片與數量核對。",
          "資料庫來源商品不再因 48 小時或發文超過兩個月而自動下架，只在重查發現已售出或已刪文時撤下。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.729",
        "date": "2026-10-12",
        "scope": "Frontend",
        "title": "行銷示意圖清楚標示",
        "notes": [
          "商品分享頁與探索商品預覽在行銷圖下方顯示繁中／英文示意圖標示，保留原照片與圖片順序。",
          "探索商品詳情的圖片說明區分原照與行銷示意圖；圖片載入失敗時仍保留示意圖標示。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.726",
        "date": "2026-10-11",
        "scope": "Backend",
        "title": "商品分享預覽據實顯示照片",
        "notes": [
          "未提供商品照片時，分享預覽保留名稱、價格與連結，移除被誤標為商品照片的網站通用圖。",
          "分享預覽優先使用原商品照片；只有已選用的行銷圖時，圖片說明明確標示為行銷示意圖。"
        ],
        "screenshot": true
      }
    ]
  },
  {
    "name": "subscription-account-wishlist-and-meetup-notes-remain-separate",
    "width": 390,
    "cards": [
      {
        "version": "v2.0.723",
        "date": "2026-10-11",
        "scope": "Frontend",
        "title": "原付款平台訂閱管理說明",
        "notes": [
          "尊榮版訂閱區新增 Apple 與 Google Play 官方管理說明，依原付款平台與訂閱帳號查看步驟。",
          "說明連結不包含帳號資料；購買仍暫停，開啟說明不會變更訂閱或開通權益。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.720",
        "date": "2026-10-11",
        "scope": "Frontend",
        "title": "重新登入後返回原頁面",
        "notes": [
          "在登入頁遇到舊登入失效時，重新登入仍可返回原本的探索、聊天或商品管理頁。",
          "返回位置沿用安全檢查，無效頁面與外部網址仍回到願望清單首頁。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.717",
        "date": "2026-10-11",
        "scope": "Frontend",
        "title": "願望清單滿額提示",
        "notes": [
          "清單已滿時在新增前顯示容量提示，件數包含尚未載入的願望；仍可編輯現有資料，重新讀取核對最新容量。",
          "最後一個名額保存後立即更新滿額狀態；原待確認操作繼續查核，不會自動重送或丟棄。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.714",
        "date": "2026-10-11",
        "scope": "Frontend",
        "title": "面交預約摘要即時同步",
        "notes": [
          "面交詳情成功更新或查回原操作結果後，聊天室摘要同步顯示同一狀態，無須等待重新整理。",
          "較早的讀取回覆不覆寫最新結果；待確認操作與未送出訊息繼續保留，不會自動重送。"
        ],
        "screenshot": true
      }
    ]
  }
];

for (const {name,width,cards} of cases) qa(name,width,async({page,snap,record})=>{
 await open(page);
 const main=page.getByRole('main');
 record.checkedCards=[];
 let previous;
 for(const {version,date,scope,title,notes,screenshot} of cards){
   const card=await release(page,title,version,date,scope);
   assert(await textFits(heading(card,title)),title);
   if(previous){
     const prev=await previous.elementHandle();
     assert(await card.evaluate((current,before)=>Boolean(before.compareDocumentPosition(current)&Node.DOCUMENT_POSITION_FOLLOWING),prev));
     await prev.dispose();
   }
   const body=card.locator('.space-y-3.mb-6 > div > span');
   assert.deepEqual(await body.allTextContents(),notes,version);
   for(const note of notes){
     assert.equal(await plain(main,note).count(),1,'release note must appear in only one card');
     assert(await textFits(plain(card,note)),version+': '+note.slice(0,18));
   }
   if(screenshot){
     await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
     await snap(version.replaceAll('.','-'));
   }
   record.checkedCards.push({version,date,scope,title,notes});
   previous=card;
 }
});
