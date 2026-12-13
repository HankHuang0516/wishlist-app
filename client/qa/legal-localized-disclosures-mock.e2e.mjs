import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4421);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'legal-localized-disclosures');
const path='/terms';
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'使用者條款 (Terms of Use)'));await shown(heading(page,'1. 同意條款'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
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
const privacy='/privacy';
const main=p=>p.getByRole('main');
qa('privacy-zh-data-and-permission-disclosures',390,async({page,snap,record})=>{
 await page.goto(origin+privacy);
 const body=main(page);
 await shown(heading(body,'隱私權政策'));
 await shown(button(body,'返回'));
 await shown(plain(body,'本政策說明 Wishlist.ai 網頁與 iOS、Android App 如何處理您使用願望清單、商品刊登、探索地圖及買賣聊天時的資料。您可以選擇不提供非必要資訊；部分功能需要帳號或您主動提供的內容才能運作。'));
 await shown(body.getByRole('listitem').filter({hasText:'註冊及使用服務所需的手機號碼、密碼，以及您選填的姓名、電子郵件、地址、生日、頭像與個人資料可見性設定。密碼以雜湊方式儲存，不以明文保存。'}));
 await shown(body.getByRole('listitem').filter({hasText:'願望、商品名稱與價格、描述、連結、上傳或拍攝的照片、刊登地點、聊天訊息、面交安排，以及檢舉或客服內容。您主動操作的喜歡與賣家追蹤也會連結至帳號保存。'}));
 await shown(plain(body,'相機、照片選取和定位由您在使用相關功能時選擇授權；拒絕定位後仍可手動選擇地區。我們採取合理的安全措施，但網路傳輸及電子儲存無法保證絕對安全。'));
 await shown(body.getByText(/不需重新安裝 App/));
 await shown(body.getByText(/若對資料處理、存取、更正或刪除有疑問，請透過.*政策更新會公布於本頁，請定期查看。/));
 const note=body.getByText(/若打開「新贈物自動代問」/);
 await shown(note);
 record.observation={locale:'zh-TW',autoAskCopy:(await note.innerText()).match(/不限次數，也不使用代問額度/)?.[0]??null};
 await note.scrollIntoViewIfNeeded();await snap('zh-auto-ask-copy');
});
qa('privacy-en-support-and-deletion-stay-local',980,async({page,snap,record})=>{
 const start=origin+privacy+'?qa-return=english';
 await page.goto(start);
 const body=main(page);await shown(heading(body,'Privacy Policy'));
 assert.equal(await heading(body,'隱私權政策').count(),0);
 const deletion=body.getByRole('link',{name:'Request deletion of your account and related data on the web',exact:true});
 const support=body.getByRole('link',{name:'support page',exact:true});
 await shown(deletion);assert.equal(await deletion.getAttribute('href'),'/account-deletion');
 await shown(support);assert.equal(await support.getAttribute('href'),'/support');
 const note=body.getByText(/With auto-ask on/);
 await shown(note);
 record.observation={locale:'en-US',autoAskCopy:(await note.innerText()).match(/using one inquiry each time/)?.[0]??null};
 await note.scrollIntoViewIfNeeded();await snap('en-auto-ask-copy');
 await support.click();await page.waitForURL(origin+'/support');
 await shown(heading(body,'Wishlist.ai support and contact'));
 await page.goBack();await page.waitForURL(start);
 await shown(heading(body,'Privacy Policy'));
},'en-US');
qa('terms-zh-prohibited-use-list-and-contact',390,async({page,snap})=>{
 await page.goto(origin+path);
 const body=main(page);
 const conduct=heading(body,'4. 使用者規範').locator('..');
 await shown(plain(conduct,'使用本服務時，您承諾絕不從事以下行為：'));
 assert.deepEqual(await conduct.getByRole('listitem').allTextContents(),[
  '上傳、張貼或傳輸任何非法、有害、威脅、辱罵、騷擾、侵害他人隱私或智慧財產權的內容。',
  '干擾或破壞本服務的運作、伺服器或網路。',
  '試圖未經授權存取本服務的任何部分。',
  '使用本服務進行任何違反法律法規的活動。',
 ]);
 const contact=heading(body,'8. 聯絡我們').locator('..');
 await shown(plain(contact,'如果您對本條款有任何疑問，請透過本服務內的「意見回饋」功能或相關聯絡方式與我們聯繫。'));
 await conduct.getByRole('listitem').first().scrollIntoViewIfNeeded();await snap('conduct-list');
});
