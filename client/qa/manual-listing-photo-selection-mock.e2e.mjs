import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4418);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'manual-listing-photo-selection');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell/manual';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const rowId=n=>'66666666-6666-4666-8666-'+String(n).padStart(12,'0');
const photoPath=n=>'/api/listing-media/'+rowId(n)+'/thumbnail';
const photoPaths=new Map(Array.from({length:9},(_,i)=>[photoPath(i+1),i+1]));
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
    let firstThumbnailCalls=0;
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
      if (photoPaths.has(path) && !u.search && headerFixture(headers)) {
        const transient=responses.brokenFirst && photoPaths.get(path)===1 && ++firstThumbnailCalls===1;
        entry.status=transient?503:200;
        return transient?route.fulfill({status:503,json:{}}):route.fulfill({contentType:'image/png',body:pixel});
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
const photos=p=>p.getByRole('region',{name:'商品照片',exact:true});
const choose=(p,n)=>photos(p).getByRole('checkbox',{name:new RegExp('選用照片 '+n+'$')});
const thumb=(p,n)=>photos(p).getByRole('img',{name:'私人商品照片 '+n,exact:true});
const items=n=>({status:200,body:{items:Array.from({length:n},(_,i)=>({
 id:rowId(i+1),imageUrl:origin+'/api/listing-media/'+rowId(i+1)+'/image',thumbnailUrl:origin+photoPath(i+1),
 width:1,height:1,byteSize:pixel.length,createdAt:ts
})),nextCursor:null}});
async function verifyThumb(p,n){
 const img=thumb(p,n);await shown(img);
 assert.equal(await img.evaluate(async el=>{await el.decode();return el.naturalWidth;}),1);
}
qa('eight-selected-locks-ninth-and-unchecking-reopens-it',390,{account:[items(9)]},async({page,snap})=>{
 await page.goto(origin+path);await ready(page);
 await shown(heading(photos(page),'照片（草稿可不選，最多 8 張）'));
 await shown(text(photos(page),'上傳後先核對結果，再加入此件商品。取消勾選只移出本次選擇，照片仍保留。'));
 assert.equal(await field(photos(page),'新增私人照片').getAttribute('type'),'file');
 for(let n=1;n<=8;n++)await choose(page,n).check();
 assert.equal(await photos(page).getByRole('checkbox',{checked:true}).count(),8);
 assert.equal(await choose(page,9).isDisabled(),true);
 assert.equal(await choose(page,3).isEnabled(),true);
 await choose(page,9).scrollIntoViewIfNeeded();await snap('ninth-disabled');
 await choose(page,3).uncheck();
 assert.equal(await photos(page).getByRole('checkbox').count(),9);
 assert.equal(await choose(page,9).isEnabled(),true);await choose(page,9).check();
 assert.equal(await photos(page).getByRole('checkbox',{checked:true}).count(),8);
 assert.equal(await choose(page,3).isDisabled(),true);
});
qa('photo-selection-count-follows-tabs-and-unchecking-not-deletion',980,{account:[items(3),items(3)]},async({page,snap,record})=>{
 await page.goto(origin+path);await ready(page);
 await verifyThumb(page,1);await verifyThumb(page,3);
 await field(page,'商品名稱').fill('QA 相片預覽');
 await choose(page,1).check();await choose(page,3).check();
 await Promise.all([page.waitForResponse(res=>new URL(res.url()).pathname===accountPath),
  button(photos(page),'重新讀取私人照片').click()]);
 assert.equal(await choose(page,1).isChecked(),true);assert.equal(await choose(page,3).isChecked(),true);
 await tab(page,'3 確認刊登').click();
 await shown(heading(page,'QA 相片預覽'));await shown(text(page,'售價未填 · 二手 · 2張照片'));
 await snap('two-photo-preview');
 await tab(page,'1 商品資料').click();
 await choose(page,3).uncheck();assert.equal(await photos(page).getByRole('checkbox').count(),3);
 await shown(thumb(page,3));
 await tab(page,'3 確認刊登').click();
 await shown(text(page,'售價未填 · 二手 · 1張照片'));
 await shown(button(page,'確認並公開刊登'));await snap('one-photo-preview');
 assert.equal(record.requests.some(r=>r.path.endsWith('/image')),false);
});
qa('temporary-thumbnail-error-does-not-remove-other-photos',390,{account:[items(2)],brokenFirst:true},async({page,snap,record})=>{
 await page.goto(origin+path);await ready(page);
 const missing=photos(page).getByRole('img',{name:/私人商品照片 1.*照片暫時無法載入/});
 await shown(missing);await verifyThumb(page,2);
 await choose(page,2).check();assert.equal(await choose(page,1).isChecked(),false);
 await snap('thumbnail-fallback');
 await tab(page,'3 確認刊登').click();
 await shown(text(page,'售價未填 · 二手 · 1張照片'));
 await tab(page,'1 商品資料').click();
 await verifyThumb(page,1);assert.equal(await choose(page,2).isChecked(),true);
 assert.deepEqual(record.requests.filter(r=>r.path===photoPath(1)).map(r=>r.status),[503,200]);
 await missing.waitFor({state:'hidden'});
 await snap('thumbnail-restored');
});
