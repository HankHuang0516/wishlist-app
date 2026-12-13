import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4201);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'manual-listing-preview');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell/manual';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-media/unused';
const empty={status:200,body:{items:[],nextCursor:null}};
const good={account:[empty]};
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
      // Keep the real form and MapLibre, but give the map an entirely local, empty style.
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && u.search==='?purpose=MANUAL_PHOTO') && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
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
const statuses=r=>r.requests.filter(x=>x.path===accountPath).map(x=>x.status);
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
    await page.goto(origin+path,{timeout:90000});await ready(page);clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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

const text=(p,s)=>p.getByText(s,{exact:true});
const field=(p,s)=>p.getByLabel(s,{exact:true});
const tab=(p,s)=>p.getByRole('tab',{name:s,exact:true});
const next1='下一步：交易與地點',next2='下一步：確認刊登';
const ready=async p=>{
  await shown(heading(p,'先存草稿，準備好再刊登'));
  await button(p,next1).and(p.locator(':enabled')).waitFor({state:'visible'});
};
qa('empty-manual-preview-discloses-privacy-and-missing-data',390,good,async({page,snap})=>{
  await page.goto(origin+path);await ready(page);
  assert.equal(await page.getByRole('link',{name:'返回照片批次刊登',exact:true}).getAttribute('href'),'/sell');
  assert.equal(await page.getByRole('link',{name:'前往我的商品查看與管理',exact:true}).getAttribute('href'),'/my-listings');
  await shown(heading(page,'照片（草稿可不選，最多 8 張）'));
  await shown(button(page,'儲存商品草稿（不公開）'));
  assert.equal(await field(page,'品牌（選填）').inputValue(),'');
  assert.equal(await field(page,'商品說明（草稿可留白）').inputValue(),'');
  await button(page,next1).click();
  await shown(heading(page,'交付與地點（草稿可留白）'));
  assert.equal(await field(page,'失效日期（選填，台灣時間）').inputValue(),'');
  const consent=page.getByRole('checkbox',{name:/在地圖顯示商品的大約位置/});
  assert.equal(await consent.isChecked(),false);
  await button(page,next2).click();
  await shown(heading(page,'確認商品與交易方式'));
  for(const t of ['商品名稱未填','售價未填 · 二手 · 0張照片','地點尚未設定 · 尚未選位','這次不在地圖顯示；仍可刊登及分享。','確認內容後才會發布；草稿不會公開，目前不提供商品付款服務。'])await shown(text(page,t));
  await shown(button(page,'確認並公開刊登')); // Only inspect; never submit.
  await snap('empty-preview');
});
qa('gift-choice-clears-price-and-negotiation',980,good,async({page,snap})=>{
  await page.goto(origin+path);await ready(page);
  const paid='賣家售價（TWD，草稿可留白）';
  const condition=page.locator('label').filter({hasText:/^新舊狀態/}).locator('select');
  await field(page,'商品名稱').fill('合成收納籃');
  await field(page,paid).fill('123');
  await tab(page,'2 交易與地點').click();
  await field(page,'可議價').check();
  await field(page,'面交').check();await field(page,'寄送').check();
  await button(page,'上一步').click();
  await condition.selectOption('GIFT');
  const free=field(page,'賣家售價');
  assert.equal(await free.inputValue(),'免費贈送');
  assert.equal(await free.getAttribute('aria-readonly'),'true');
  await shown(text(page,'選了贈物就是免費送；要收錢請把新舊狀態改回二手或全新。'));
  await button(page,next1).click();assert.equal(await field(page,'可議價').count(),0);
  await button(page,next2).click();
  await shown(heading(page,'合成收納籃'));await shown(text(page,'免費贈送 · 二手 · 0張照片'));
  await shown(text(page,'可面交 可寄送'));await snap('gift-preview');
  await tab(page,'1 商品資料').click();await condition.selectOption('NEW');
  assert.equal(await field(page,paid).inputValue(),'');
  assert.equal(await field(page,'商品名稱').inputValue(),'合成收納籃');
  await tab(page,'2 交易與地點').click();
  assert.equal(await field(page,'可議價').isChecked(),false);
});
qa('photo-list-retry-keeps-the-form-usable',390,{account:[{status:503},empty]},async({page,snap,record})=>{
  await page.goto(origin+path);await ready(page);
  const msg=text(page,'私人照片暫時無法讀取；可重試。沒有照片仍可儲存文字草稿。');
  await shown(msg);
  await field(page,'商品名稱').fill('合成待填商品');
  await snap('photo-read-failed');
  await button(page,'重新讀取私人照片').click();
  await msg.waitFor({state:'hidden'});
  assert.equal(await field(page,'商品名稱').inputValue(),'合成待填商品');
  await shown(heading(page,'照片（草稿可不選，最多 8 張）'));
  assert.deepEqual(statuses(record),[503,200]);
});
