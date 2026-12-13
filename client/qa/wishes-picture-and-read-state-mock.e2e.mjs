import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4422);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishes-picture-and-read-state');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishes';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const pictures = ['77777777-7777-4777-8777-777777777771','77777777-7777-4777-8777-777777777772'].map(id=>'/api/listing-media/'+id+'/image');
const accountPath='/api/native-wishes/lists', detailPath=accountPath+'/1';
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
      if (!u.search && pictures.includes(path) && !headers.authorization && !headers.referer) {
        entry.status=path===pictures[0]?503:200;
        return entry.status===503?route.fulfill({status:503,json:{}}):route.fulfill({contentType:'image/png',body:pixel});
      }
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




const plain=(p,t)=>p.getByText(t,{exact:true});
const named=(p,t)=>p.getByRole('article').filter({has:heading(p,t)});
const fixture=(rows)=>({account:[listReply,{...detail,body:{...detail.body,list:{...list,_count:{items:rows.length}},items:rows}}]});
const pageOrder=p=>p.getByRole('article').getByRole('heading').allTextContents();
const make=(id,name,other)=>({...w1,id,name,notes:null,price:null,currency:null,maxPrice:null,priceCurrency:null,...other});
async function openWishList(page,first){
  await page.goto(origin+path);
  await button(page,'查看「相機願望」').click();
  await shown(heading(page,first));
}
const noNotes=make(9,'QA 沒有圖片',{aiStatus:'SKIPPED'});
const withBadImage=make(4,'QA 暫時讀不到圖片',{imageUrl:origin+pictures[0],aiStatus:'SKIPPED'});
const withImage=make(4,'QA 暫時讀不到圖片',{imageUrl:origin+pictures[1],aiStatus:'SKIPPED'});
qa('image-error-is-distinct-from-no-image-and-clears-on-new-read',390,{account:[
 listReply,fixture([withBadImage,noNotes]).account[1],fixture([withImage,noNotes]).account[1]
]},async({page,snap,record})=>{
 await openWishList(page,withBadImage.name);
 const bad=named(page,withBadImage.name),emptyCard=named(page,noNotes.name);
 const fail=bad.getByRole('img',{name:withBadImage.name+' 圖片載入失敗',exact:true});
 const absent=emptyCard.getByRole('img',{name:noNotes.name+' 尚未提供圖片',exact:true});
 await shown(fail);await shown(absent);
 await shown(plain(bad,'圖片未載入'));await shown(plain(emptyCard,'尚無圖片'));
 await snap('failure-and-no-image');
 await button(page,'重新讀取願望').click();
 const healthy=bad.getByRole('img',{name:withImage.name+' 商品圖片',exact:true});
 await shown(healthy);
 assert.equal(await healthy.evaluate(async el=>{await el.decode();return el.naturalWidth;}),1);
 await fail.waitFor({state:'hidden'});await shown(absent);
 await snap('replacement-image');
 assert.deepEqual(record.requests.filter(r=>pictures.includes(r.path)).map(r=>r.status),[503,200]);
});
qa('notes-expand-locally-and-navigation-links-keep-their-own-target',980,fixture([
 make(4,'QA 有備註',{notes:'第一行內容\n第二行內容',aiStatus:'SKIPPED',maxPrice:700,priceCurrency:'TWD'}),noNotes
]),async({page,snap,record})=>{
 await openWishList(page,'QA 有備註');
 const card=named(page,'QA 有備註'),other=named(page,noNotes.name);
 const notes=card.locator('details').filter({hasText:'詳細資訊與備註'});
 const summary=notes.locator('summary'), copy=notes.locator('p');
 assert.equal(await copy.isVisible(),false);
 assert.equal(await other.locator('details').count(),0);
 await summary.focus();await page.keyboard.press('Enter');
 await shown(copy);
 assert.equal(await copy.innerText(),'第一行內容\n第二行內容');
 assert.equal(await copy.evaluate(el=>getComputedStyle(el).whiteSpace),'pre-wrap');
 const explore=card.getByRole('link',{name:'查附近符合商品',exact:true});
 const oldList=page.getByRole('link',{name:'分享／送禮與願望詳情',exact:true});
 await shown(explore);assert.equal(await explore.getAttribute('href'),'/explore?wish=4');
 await shown(oldList);assert.equal(await oldList.getAttribute('href'),'/wishlists/1');
 await summary.scrollIntoViewIfNeeded();await snap('private-notes');
 await summary.focus();await page.keyboard.press('Space');
 assert.equal(await copy.isVisible(),false);
 assert.deepEqual(statuses(record),[200,200]);
});
qa('hidden-and-finished-wishes-get-distinct-actions-without-writes',390,fixture([
 make(4,'QA 一般願望',{aiStatus:'SKIPPED'}),
 make(5,'QA 隱藏願望',{aiStatus:'SKIPPED',isHidden:true}),
 make(6,'QA 完成願望',{aiStatus:'SKIPPED',isPurchased:true})
]),async({page,snap})=>{
 await openWishList(page,'QA 一般願望');
 const cases=[
  ['QA 一般願望',false,false],['QA 隱藏願望',true,false],['QA 完成願望',false,true],
 ];
 for(const [title,hidden,finished] of cases){
  const card=named(page,title);
  await shown(plain(card,'未設定預算'+(hidden?' · 已隱藏':'')+(finished?' · 已完成':'')));
  await shown(button(card,hidden?'取消隱藏':'隱藏願望'));
  await shown(button(card,finished?'取消完成':'標記完成'));
  assert.equal(await card.getByRole('link',{name:'查附近符合商品',exact:true}).count(),!hidden&&!finished?1:0);
 }
 const active=named(page,'QA 一般願望');
 assert.equal(await active.getByRole('link',{name:'查附近符合商品',exact:true}).getAttribute('href'),'/explore?wish=4');
 await named(page,'QA 隱藏願望').scrollIntoViewIfNeeded();await snap('hidden-and-complete');
});
