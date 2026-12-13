import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4538);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'changelog-early-october-history');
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
    "name": "older-inquiry-and-approval-notes-stay-on-their-own-cards",
    "width": 390,
    "cards": [
      {
        "version": "v2.0.819",
        "date": "2026-10-25",
        "scope": "Fullstack",
        "title": "每週代問額度與分開的贊助方案",
        "notes": [
          "未訂閱者每週一台灣時間 00:00 重新取得 3 次免費代問；同筆重試與同輪更正不重複扣次，原詢問與回覆仍可查閱。",
          "贊助、尊榮訂閱與行銷加值使用獨立商品及驗單帳本，贊助不會開通尊榮；購買依各平台實際開放狀態顯示。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.745",
        "date": "2026-10-24",
        "scope": "Fullstack",
        "title": "代問身分核對與未送達進度",
        "notes": [
          "代問工具逐次核對指定專頁與原帖，保留歷史回執；未成功發布的代問顯示進度及原文連結，供買家自行詢問，不冒稱賣家已收到或同意價格。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.684",
        "date": "2026-10-09",
        "scope": "Backend",
        "title": "私人待審半自動匯入",
        "notes": [
          "管理者可分批匯入人工整理或獲准使用的 CSV／JSON，保留待審游標、查閱紀錄與成對匯出；未知授權及庫存維持待確認。",
          "母檔準備綁定雙版本與雜湊，拒絕讀取中變動；不自動公開商品、不新增操作畫面。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.683",
        "date": "2026-10-09",
        "scope": "Backend",
        "title": "三件既有來源的限定維護",
        "notes": [
          "依單次核准維護三件既有來源的查核與照片紀錄；保留原商品識別及時效門檻，在售與賣家授權仍待確認。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.681",
        "date": "2026-10-07",
        "scope": "Backend",
        "title": "來源同步工具與私人回執保護",
        "notes": [
          "部署需逐次核准的受限來源同步工具與私人回執驗證；核准工作清單維持空，不執行商品匯入或新增公開操作入口。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.669",
        "date": "2026-10-04",
        "scope": "Fullstack",
        "title": "全台合作招募與直接聯絡入口",
        "notes": [
          "合作頁與表單歡迎全台來源洽談，先雙北小量試點；提供 Wishlist.AI 的 Hank、EClaw 合作名片及 Email，保留逐件授權與原收件流程。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.662",
        "date": "2026-10-04",
        "scope": "Fullstack",
        "title": "帳號讀取與公開查詢限流隔離",
        "notes": [
          "公開查詢受限時仍可核對已登入帳號；帳號讀取須先確認身分並保留有限額度，前端分開等待，不重送操作或清除上次確認內容。"
        ],
        "screenshot": false
      }
    ]
  },
  {
    "name": "location-and-inquiry-receipts-keep-distinct-release-scopes",
    "width": 980,
    "cards": [
      {
        "version": "v2.0.642",
        "date": "2026-10-04",
        "scope": "Fullstack",
        "title": "買家搜尋、代售紀錄查詢與多輪詢問",
        "notes": [
          "明確非販售QA商品停止買家推薦與新交易；搜尋、篩選及列表模式可透過網址保留。",
          "只查本人已歸檔且同意代理詢問的代售來源，依商品ID引用原紀錄，自刊聊天排除；未知面交不猜測。",
          "已交付詢問可逐次同意追問，保留各輪回執與賣家回覆，不把晚回或重試當作新的送達。",
          "來源照片可查已收錄與實際載入狀態；無照片明確提示，不假稱未取得授權。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.641",
        "date": "2026-10-03",
        "scope": "Fullstack",
        "title": "商品地圖顯示操作恢復",
        "notes": [
          "手動地圖顯示與停止保留原操作結果；回覆中斷後重開先查核，不會重複續期。原期限與其他裝置後續狀態分開顯示，確認支援鍵盤及繁中／英文。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.639",
        "date": "2026-10-03",
        "scope": "Fullstack",
        "title": "iOS 社群安全與手動地圖顯示",
        "notes": [
          "登入前呈現 18 歲使用條款；聊天可檢舉不當內容並取得人工處理收件編號。",
          "商品刊登可拒絕地圖顯示，每次手動同意一小時後停止，不因重開或延長刊登自動續期。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.605",
        "date": "2026-10-03",
        "scope": "Fullstack",
        "title": "台北縣市示意與原生來源契約",
        "notes": [
          "原生來源識別概略位置，逐件保留照片、名稱與原帖標價；只知台北市時明示行政區未明示，不猜取貨點。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.597",
        "date": "2026-10-03",
        "scope": "Fullstack",
        "title": "來源線索的縣市概略位置",
        "notes": [
          "有原帖地區依據的來源可顯示縣市示意位置，明確標示非取貨點，不提供精確距離或導航；在售與交易仍待確認。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.593",
        "date": "2026-10-03",
        "scope": "Fullstack",
        "title": "來源聊天完整原操作恢復",
        "notes": [
          "完整加密保存原問題與同意內容，重新開啟先查核本人回執；可明確重試原操作或撤回，紀錄讀取失敗時先恢復再送出。來源聊天支援繁中與英文。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.589",
        "date": "2026-10-03",
        "scope": "Frontend",
        "title": "探索來源搜尋的明確重試",
        "notes": [
          "來源商品讀取失敗後停止自動更新，保留已讀內容與搜尋文字；等待結束後可按重新搜尋恢復，支援繁中與英文。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.584",
        "date": "2026-10-03",
        "scope": "Fullstack",
        "title": "來源商品沿用探索與聊聊",
        "notes": [
          "來源商品沿用原卡片、詳情及單次Agent收件；回覆綁定同商品與原收件，未核路由與照片權利時維持待確認。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.445",
        "date": "2026-10-02",
        "scope": "Fullstack",
        "title": "讀取詢問不建立空白收件",
        "notes": [
          "讀取改用唯讀 GET，沒有紀錄時明確提示；只有按保存問題才建立收件，保留既有詢問歷史。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.444",
        "date": "2026-10-02",
        "scope": "Frontend",
        "title": "來源詢問回執與帳號隔離",
        "notes": [
          "未知結果沿用原請求並讀回已存詢問，切換帳號清除私人狀態，刷新到期線索。"
        ],
        "screenshot": false
      }
    ]
  },
  {
    "name": "public-list-and-contact-receipts-appear-under-correct-releases",
    "width": 390,
    "cards": [
      {
        "version": "v2.0.442",
        "date": "2026-10-01",
        "scope": "Backend",
        "title": "公開願望清單隱私修補",
        "notes": [
          "公開清單排除隱藏商品，僅回傳公開欄位，件數依可見商品計算並避免快取。"
        ],
        "screenshot": true
      },
      {
        "version": "v2.0.441",
        "date": "2026-09-30",
        "scope": "Backend",
        "title": "收件通知回覆窗口",
        "notes": [
          "合作與匿名意見通知使用已驗證聯絡信箱作為 Reply-To，拒絕無效信箱與標頭注入。"
        ],
        "screenshot": false
      },
      {
        "version": "v2.0.440",
        "date": "2026-09-30",
        "scope": "Fullstack",
        "title": "合作與意見可靠收件",
        "notes": [
          "合作使用專用表單，匿名意見亦先保存並提供收件編號，AI 失敗不阻斷收件。",
          "記錄通知狀態並防止重複提交，供管理者查閱與聯絡回覆；合作說明支援多行。"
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

qa('traditional-changelog-mixed-script-is-observation-not-pass',390,async({page,snap,record})=>{
 await open(page);
 const card=await release(page,'來源線索地圖與可撤回詢問','v2.0.443','2026-10-02','Fullstack');
 const body=card.locator('.space-y-3.mb-6 > div > span');
 await shown(body);
 const text=await body.innerText();
 record.observation={source:'client/src/data/changelog.ts:74',version:'v2.0.443',expected:'來源',containsTraditional:text.includes('公共地點來源線索'),containsSimplified:text.includes('公共地點来源線索')};
 await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap('traditional-page-mixed-script');
});
