import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4429);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishes-input-boundaries');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishes';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/native-wishes/lists', detailPath=accountPath+'/1';
const list={id:1,title:'相機願望',description:'合成清單說明',isPublic:false,maxItems:100,_count:{items:2}};
const list2={...list,id:2,title:'書本願望',isPublic:true,_count:{items:0}};
const w1={id:4,wishlistId:1,name:'合成鏡頭',notes:'合成詳細說明',link:null,imageUrl:null,aiStatus:'COMPLETED',price:'59',currency:'TWD',aiLink:null,maxPrice:100,priceCurrency:'TWD',isHidden:false,isPurchased:false};
const w2={...w1,id:5,name:'合成書籤',notes:null,aiStatus:'SKIPPED',price:null,maxPrice:null,isHidden:true,isPurchased:true};
const listReply={status:200,body:{items:[list,list2],nextCursor:null},path:accountPath};
const detail={status:200,body:{list,items:[w1,w2],nextCursor:null},path:detailPath};
const empty={status:200,body:{items:[],nextCursor:null},path:accountPath};
const good={account:[listReply]};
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
async function setupCase(name,width,responses=good,signedIn=true) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath||path===detailPath) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search || reply.path!==path) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const headerFixture=headers=>headers.authorization==='Bearer '+fixtureAuth;
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.filter(x=>x.path===accountPath||x.path===detailPath).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'我的願望'));await shown(page.getByText('相機願望',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}




const plain=(page,text)=>page.getByText(text,{exact:true});
const textbox=(p,name)=>p.getByRole('textbox',{name,exact:true});
const dialog=(p,name)=>p.getByRole('dialog',{name,exact:true});
const selected='私人清單：只有自己可查看 · 2/100';
async function openList(p){
 await p.goto(origin+path);
 await button(p,'查看「相機願望」').click();
 await shown(plain(p,selected));
}
const later='稍後處理（保留待確認操作）';
async function checkLimit(page,field,max,textValue,overflow) {
 assert.equal(await field.getAttribute('maxlength'),String(max));
 assert.equal(textValue.length,max);
 await field.fill('');
 await field.focus();
 await page.keyboard.insertText(textValue);
 assert.equal(await field.inputValue(),textValue);
 await page.keyboard.insertText(overflow);
 assert.equal(await field.inputValue(),textValue);
}
async function cancel(page,opener,d){
 await button(d,later).click();await d.waitFor({state:'hidden'});
 assert.equal(await opener.evaluate(el=>document.activeElement===el),true);
}
qa('list-name-and-description-enforce-separate-length-limits',390,{account:[listReply,detail]},async({page,snap})=>{
 await openList(page);
 const opener=button(page,'編輯清單與公開設定');
 await opener.click();
 const d=dialog(page,'願望清單');await shown(d);
 const title=textbox(d,'清單名稱'),notes=textbox(d,'清單說明（選填）');
 await checkLimit(page,title,200,'相機'.repeat(100),'多一字');
 await checkLimit(page,notes,1000,'甲乙丙丁戊'.repeat(200),'超出');
 await title.scrollIntoViewIfNeeded();await snap('list-limits');
 await cancel(page,opener,d);
 await opener.click();await shown(d);
 assert.equal(await title.inputValue(),list.title);
 assert.equal(await notes.inputValue(),list.description);
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
});
qa('unsaved-item-name-and-notes-enforce-limits-without-changing-existing-wish',980,{account:[listReply,detail]},async({page,snap,record})=>{
 await openList(page);
 const card=page.getByRole('article').filter({has:heading(page,w1.name)});
 const opener=button(card,'編輯願望');
 await opener.click();
 const d=dialog(page,'編輯願望');await shown(d);
 const title=textbox(d,'願望名稱（必填）'),notes=textbox(d,'備註（公開清單會顯示）');
 await checkLimit(page,title,200,'望'.repeat(200),'多一字');
 await checkLimit(page,notes,1000,'備'.repeat(1000),'多一字');
 await checkLimit(page,textbox(d,'預算幣別'),3,'USD','Z');
 await notes.scrollIntoViewIfNeeded();await snap('item-limits');
 await page.keyboard.press('Escape');await d.waitFor({state:'hidden'});
 assert.equal(await opener.evaluate(el=>document.activeElement===el),true);
 await shown(heading(card,w1.name));
 await shown(plain(card,'最高預算 TWD 100'));
 await opener.click();await shown(d);
 assert.equal(await title.inputValue(),w1.name);
 assert.equal(await notes.inputValue(),w1.notes);
 assert.equal(await textbox(d,'預算幣別').inputValue(),'TWD');
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
 assert.deepEqual(record.requests.filter(r=>r.path===detailPath).map(r=>r.status),[200]);
});
qa('local-draft-keeps-spaces-and-emoji-until-discarded',390,{account:[listReply,detail]},async({page,snap})=>{
 await openList(page);
 const listOpener=button(page,'編輯清單與公開設定');
 await listOpener.click();
 const listDialog=dialog(page,'願望清單');await shown(listDialog);
 const listName=textbox(listDialog,'清單名稱');
 const listNotes=textbox(listDialog,'清單說明（選填）');
 await listName.fill('  相機 📷  ');
 await listNotes.fill('  清單說明 ✨  ');
 assert.equal(await listName.inputValue(),'  相機 📷  ');
 assert.equal(await listNotes.inputValue(),'  清單說明 ✨  ');
 await snap('list-text-before-discard');
 await cancel(page,listOpener,listDialog);
 const opener=button(page,'新增願望 · 拍照／上傳／手動');
 await opener.click();
 const d=dialog(page,'新增願望');await shown(d);
 const wishName=textbox(d,'願望名稱（有照片可留空）');
 const wishNotes=textbox(d,'備註（公開清單會顯示）');
 await wishName.fill('  合成唱片 🎵  ');
 await wishNotes.fill('  備註 🌱  ');
 assert.equal(await wishName.inputValue(),'  合成唱片 🎵  ');
 assert.equal(await wishNotes.inputValue(),'  備註 🌱  ');
 await wishNotes.scrollIntoViewIfNeeded();await snap('wish-text-before-discard');
 await cancel(page,opener,d);
 await opener.click();await shown(d);
 assert.equal(await wishName.inputValue(),'');
 assert.equal(await wishNotes.inputValue(),'');
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
});
