import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4533);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-policy-history');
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
    "name": "gift-history-keeps-notifications-and-lottery-apart",
    "width": 390,
    "cards": [
      {
        "version": "v2.0.869",
        "date": "2026-12-03",
        "scope": "Fullstack",
        "title": "已關注贈物就不再顯示介紹卡",
        "notes": [
          "已關注贈物類型的人，進贈物專區不再看到「關注贈物通知」介紹卡，商品直接在最上面；面交安全提醒移到頁尾。",
          "尊榮版的代問額度說明不再寫「每週一重置」。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.868",
        "date": "2026-12-03",
        "scope": "Backend",
        "title": "贈物抽籤只算真正的使用者",
        "notes": [
          "贈物自動代問的留言人數與抽籤不再算入我們自己的測試帳號，留言寫的人數就是真正想索取的使用者人數。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.867",
        "date": "2026-12-01",
        "scope": "Fullstack",
        "title": "贈物通知信的商品連結",
        "notes": [
          "贈物通知 Email 的商品連結改成直接開那件商品的頁面；之前寄出的信裡的舊連結也會自動轉到商品頁，不再顯示「探索連結參數不正確」。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.862",
        "date": "2026-11-30",
        "scope": "Fullstack",
        "title": "贈物專區與贈物通知",
        "notes": [
          "新增「贈物專區」分類：免費贈送的商品集中在這裡，再依家具、3C、親子等類型細分，在探索的分類選單就能選到。",
          "可以關注想要的贈物類型，有新的贈物上架就用 App 推播通知你，也可以另外寄 Email；到「設定 › 通知」或贈物專區設定。",
          "0 元的商品在列表、商品頁與地圖都顯示「免費贈送」。"
        ],
        "screenshot": true
      }
    ]
  },
  {
    "name": "source-inquiry-history-keeps-platform-rules-apart",
    "width": 980,
    "cards": [
      {
        "version": "v2.0.866",
        "date": "2026-11-30",
        "scope": "Fullstack",
        "title": "Threads 的二手商品也能代問",
        "notes": [
          "收錄 Threads 上公開的二手出售與贈送串文；這些商品也能用 Wishlist AI 代問：由我們的 Threads 帳號在原串文底下公開回覆，附上你寫的問題原文、不含你的帳號資料，賣家在同一串回覆後轉給你。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.865",
        "date": "2026-11-30",
        "scope": "Frontend",
        "title": "贈物代問畫面說明更正",
        "notes": [
          "贈物的代問對話改說明「由 Wishlist 用統一的文字向贈送者表示想索取，不附你寫的文字」，不再寫成附上你寫的問題原文；也不再顯示本週代問次數，改為「贈物代問不限次數，也不用代問額度」。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.861",
        "date": "2026-11-30",
        "scope": "Fullstack",
        "title": "露天、Dcard、旋轉拍賣、蝦皮的商品也能代問",
        "notes": [
          "來自露天、Dcard、旋轉拍賣與蝦皮的商品也能用 Wishlist AI 代問：露天在商品問與答提問，Dcard 在原文留言，旋轉拍賣與蝦皮用平台聊聊私訊賣家，一樣附上你寫的問題原文、不含你的帳號資料。",
          "聊聊開頭的說明改成依商品來源平台說明代問方式；賣家隔幾天才回覆也能轉回給你。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.860",
        "date": "2026-11-30",
        "scope": "Fullstack",
        "title": "代問留言附上買家原文",
        "notes": [
          "代問改由 Wishlist.AI 粉絲專頁在原貼文留言，附上買家寫的問題原文，賣家能直接回答；Wishlist.AI 無法留言的貼文改由合作專頁代問。",
          "問題含電話、Email、LINE 或連結時不會公開原文，只詢問是否仍在售、售價及取貨方式。聊聊開頭的說明已加註留言會公開。"
        ],
        "screenshot": true
      }
    ]
  },
  {
    "name": "sharing-sign-in-and-discovery-history-remain-independently-readable",
    "width": 390,
    "cards": [
      {
        "version": "v2.0.858",
        "date": "2026-11-27",
        "scope": "Frontend",
        "title": "舊版探索商品詳情可直接分享",
        "notes": [
          "從舊版探索地圖開啟商品詳情後，可直接分享商品與公開連結。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.857",
        "date": "2026-11-27",
        "scope": "Frontend",
        "title": "修正分享連結的瀏覽器相容性",
        "notes": [
          "從通訊軟體或較舊的瀏覽器開啟公開商品或願望分享連結時，可以直接查看分享內容。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.855",
        "date": "2026-11-13",
        "scope": "Frontend",
        "title": "登入與帳號頁面重新整理",
        "notes": [
          "登入頁只留下標題、帳號、密碼、忘記密碼、登入按鈕與註冊入口，手機上不用捲動就能按登入；隱私權政策與使用條款收成頁面下方一行小字。",
          "「Weesh → Wishlist.ai：帳號與資料說明」移到登入與註冊表單下方，預設收合成一行，點開可閱讀並記住；內容與記住的方式不變。",
          "重新寄送驗證信只在登入被告知 Email 尚未驗證時出現；「我已有驗證連結」「我已有重設連結」移到重寄驗證信與忘記密碼頁。註冊、忘記密碼、重設密碼、Email 驗證改用同一套版面，每頁只列出下一步會用到的連結。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.854",
        "date": "2026-11-12",
        "scope": "Fullstack",
        "title": "探索自動載入與高CP分類件數",
        "notes": [
          "探索商品列表滑到接近底部時自動載入下一批商品；讀取失敗或需要稍候時改由「探索更多商品」按鈕手動重試，地圖模式維持按鈕。",
          "篩選頁選擇「高CP激推」時，主分類、子分類選項與「套用條件」按鈕會顯示該分類目前的高CP商品件數；高CP激推的分類選單件數也改為計算激推商品本身。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.853",
        "date": "2026-11-12",
        "scope": "Fullstack",
        "title": "探索排序新增原價折數與省最多",
        "notes": [
          "探索頁的排序新增「原價折數低至高」「原價折數高至低」「比原價省最多」，三個動態（你會想要、最新上架、高CP激推）都能用；依商品卡上「約參考原價 N 折」的同一組數字排序。",
          "排序在伺服器端完成，往下載入更多時順序連續、不重複不漏；還沒有參考原價的商品一律排在最後，並在清單上方說明。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.852",
        "date": "2026-11-11",
        "scope": "Fullstack",
        "title": "首頁自動比對所有願望",
        "notes": [
          "登入後的首頁一打開就把每個願望和所有商品（站內刊登與公開來源）比對好，每個願望直接顯示最吻合的商品，不必再一個一個選願望去探索搜尋。",
          "點商品直接在首頁看詳情；移除「今天想找什麼？」願望選單、「不套用願望，瀏覽商品地圖」與首頁地圖預覽。"
        ],
        "screenshot": false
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
