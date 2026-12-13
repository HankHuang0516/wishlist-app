import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4274);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wish-share-preview');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishes';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/native-wishes/lists', detailPath=accountPath+'/1', sharePath='/api/native-wishes/items/4/share-link';
const isWishRead=p=>[accountPath,detailPath,sharePath].includes(p);
const list={id:1,title:'相機願望',description:null,isPublic:false,maxItems:100,_count:{items:2}};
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
    await context.addInitScript(({signedIn,origin,fixtureAuth,user,clipboardFails})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        window.qaShare={copied:[],opened:[]};
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
          window.qaShare.copied.push(text);
          if(clipboardFails)throw new DOMException('QA blocked clipboard','NotAllowedError');
        }}});
        Object.defineProperty(navigator,'share',{value:async payload=>{
          window.qaShare.opened.push(payload);
          throw new DOMException('QA simulated dismissal','AbortError');
        }});
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user,clipboardFails:!!responses.clipboardFails});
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
      if (isWishRead(path) && headerFixture(headers)) {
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
const statuses=r=>r.requests.filter(x=>isWishRead(x.path)).map(x=>x.status);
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
const suffix='/shared-wishes/QAfixtureShareLink1234';
const shareReply={status:200,body:{path:suffix},path:sharePath};
const shareTitle='分享這個願望';
const previewTitle='將分享的文字與連結';
const copyTitle='複製文字與連結';
const confirmText='收到的人不必登入就能打開連結，只會看到願望的名稱與預算；照片、備註與連結不會分享。';
const failText='暫時無法取得分享連結，願望仍保存在清單，請稍後再試。';
const expectedLines='我的願望是「合成鏡頭」\n我的預算：TWD 100\n如果你剛好看到，分享給我吧！\n— Wishlist.ai 願望市集';
const expected=expectedLines+'\n'+origin+suffix;
async function openPreview(page){
 await page.goto(origin+path);await button(page,'查看「相機願望」').click();
 const card=page.getByRole('article').filter({has:heading(page,w1.name)});
 await shown(heading(card,w1.name));
 await button(card,shareTitle).click();
 const dialog=page.getByRole('dialog',{name:shareTitle,exact:true});
 await shown(dialog);
 return dialog;
}
const preview=d=>d.getByRole('textbox',{name:previewTitle,exact:true});
qa('wish-preview-shows-only-shareable-fields',390,{account:[listReply,detail,shareReply]},async({page,snap})=>{
 const d=await openPreview(page);
 await shown(preview(d));await shown(plain(d,confirmText));
 assert.equal(await preview(d).inputValue(),expected);
 assert(await preview(d).evaluate(el=>el.readOnly));
 await preview(d).focus();
 assert.deepEqual(await preview(d).evaluate(el=>[el.selectionStart,el.selectionEnd]),[0,expected.length]);
 assert(!expected.includes(w1.notes));assert(!expected.includes('TWD 59'));
 await button(d,copyTitle).click();
 await shown(plain(d,'文字與連結已複製'));
 assert.deepEqual(await page.evaluate(()=>window.qaShare),{copied:[expected],opened:[]});
 await snap('preview');
});
qa('share-link-503-keeps-controls-hidden-until-retry',390,{
 account:[listReply,detail,{status:503,body:{},path:sharePath,wait:new Promise(resolve=>{ /* release once the loading UI is observed */ globalThis.releaseWishShareRead=resolve; })},shareReply]
},async({page,snap})=>{
 const d=await openPreview(page);
 try{
   await shown(d.getByRole('status').filter({hasText:'正在準備分享連結…'}));
   assert.equal(await preview(d).count(),0);assert.equal(await button(d,copyTitle).count(),0);
 }finally{globalThis.releaseWishShareRead();}
 await shown(d.getByRole('alert').filter({hasText:failText}));
 assert.equal(await preview(d).count(),0);
 await snap('unavailable');
 await button(d,'重試').click();
 await shown(preview(d));assert.equal(await preview(d).inputValue(),expected);
 assert.equal(await d.getByRole('alert').count(),0);
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
 await shown(heading(page,w1.name));
});
qa('mock-share-dismissal-and-clipboard-failure-keep-manual-preview',390,{account:[listReply,detail,shareReply],clipboardFails:true},async({page,snap})=>{
 const d=await openPreview(page);await shown(preview(d));
 await button(d,'開啟分享選單').click();
 assert.deepEqual(await page.evaluate(()=>window.qaShare),{copied:[],opened:[{title:w1.name,text:expectedLines,url:origin+suffix}]});
 assert.equal(await d.getByRole('alert').count(),0);assert.equal(await d.getByRole('status').count(),0);
 await button(d,copyTitle).click();
 await shown(d.getByRole('status').filter({hasText:'無法自動分享，請選取上方文字手動複製。'}));
 assert.equal(await preview(d).inputValue(),expected);
 await snap('manual-fallback');
});
qa('share-menu-label-has-readable-contrast',390,{account:[listReply,detail,shareReply]},async({page,snap,record})=>{
 const d=await openPreview(page);await shown(preview(d));
 const menu=button(d,'開啟分享選單');await shown(menu);
 record.shareMenuContrast=await menu.evaluate(el=>{
   const ctx=document.createElement('canvas').getContext('2d');
   const rgb=css=>{
     ctx.clearRect(0,0,1,1);ctx.fillStyle=css;ctx.fillRect(0,0,1,1);
     return [...ctx.getImageData(0,0,1,1).data];
   };
   const blend=(top,bottom)=>top.slice(0,3).map((v,i)=>v*top[3]/255+bottom[i]*(1-top[3]/255));
   const ancestors=[];for(let node=el;node;node=node.parentElement)ancestors.unshift(node);
   let background=[255,255,255];
   for(const node of ancestors)background=blend(rgb(getComputedStyle(node).backgroundColor),background);
   const style=getComputedStyle(el),text=blend(rgb(style.color),background);
   const lumi=color=>color.map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
      .reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
   const a=lumi(background),b=lumi(text);
   return {computedBackground:style.backgroundColor,computedText:style.color,background,text,ratio:(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05),minimum:4.5};
 });
 await snap('measured');
 const measurement=record.shareMenuContrast;
 assert(measurement.ratio>=measurement.minimum,
   '「開啟分享選單」文字對比不足：'+JSON.stringify(measurement));
});
