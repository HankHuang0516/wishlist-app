import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4558);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-wishlist-local-controls');
const ts = '2026-12-12T00:00:00.000Z';
const path='/users/72/wishlists';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/users/72/wishlists', ownerPath='/api/users/72';
const a={id:11,title:'A 相機清單',description:'合成公開說明',isPublic:true,_count:{items:2}};
const b={id:12,title:'B 書本清單',description:null,isPublic:true,_count:{items:0}};
const listings={status:200,body:[a,b]};
const good={account:[listings]};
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
    const context=await browser.newContext({viewport:{width,height:500},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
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
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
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
      if (path===accountPath && !headers.authorization) {
        const reply=pending.shift();
        if (!reply || u.search) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path===ownerPath && !headers.authorization) {
        entry.status=200;return route.fulfill({json:{name:'合成清單主人'}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if(!u.search && !headers.authorization && (path==='/api/wishlists/11'||path==='/api/wishlists/12')){
        const selected=path.endsWith('/11')?a:b;
        entry.status=200;return route.fulfill({json:{id:selected.id,title:selected.title,description:selected.description,user:{id:72,name:'合成清單主人'},isPublic:true,items:[]}});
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,false);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成清單主人 的公開清單'));await shown(page.getByText('2 個願望',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=false) {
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
const owner='合成清單主人 的公開清單';
const emptyMsg='此用戶尚未建立任何公開清單。';
const errorMsg='清單讀取失敗，不代表沒有願望。請重新讀取；上次資料若仍顯示，尚未確認為最新。';
const link=(p,label)=>p.getByRole('link',{name:label,exact:true});
const cards=p=>p.locator('a[href^="/wishlists/"]');
const lots=[a,b,{...b,id:13,title:'D 模型清單'},{...b,id:14,title:'C 郵票清單'},{...b,id:15,title:'E 公開收藏'},{...b,id:16,title:'F 公開收藏'}];
const listReply={status:200,body:lots};
const start=origin+path+'?qa-list=short';
const sort=p=>p.getByRole('combobox',{name:'清單排序',exact:true});
const searchBox=p=>p.getByRole('textbox',{name:'搜尋清單',exact:true});
async function reach(entry){
 await shown(entry);
 const r=await entry.evaluate(el=>{
   const from=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   const hit=document.elementFromPoint(x,y);
   return {from,to:scrollY,x,y,hit:hit!==null&&el.contains(hit)};
 });
 assert(r.hit,'control is reachable after scrolling');
 return r;
}
qa('public-list-sort-after-scroll-repeated-choice-is-local',390,{account:[listReply]},async({page,snap,record})=>{
 await page.goto(start);await shown(link(page,a.title));
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const s=sort(page),r=await reach(s);assert(r.to<r.from);
 assert.deepEqual(await cards(page).allTextContents(),[...lots].reverse().map(x=>x.title));
 await s.selectOption('oldest');
 assert.deepEqual(await cards(page).allTextContents(),lots.map(x=>x.title));
 await s.selectOption('name');
 await s.selectOption('name');
 assert.deepEqual(await cards(page).allTextContents(),[a.title,b.title,'C 郵票清單','D 模型清單','E 公開收藏','F 公開收藏']);
 assert.equal(page.url(),start);
 assert.deepEqual(statuses(record),[200]);
 await snap('local-name-order');
});
qa('short-public-list-clear-search-long-and-rapid-click',390,{account:[listReply]},async({page,snap,record})=>{
 await page.goto(start);await shown(link(page,a.title));
 const field=searchBox(page),clear=button(page,'清除清單搜尋');
 await field.fill('公開');
 assert.deepEqual(await cards(page).allTextContents(),['F 公開收藏','E 公開收藏']);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const r=await reach(clear);assert(r.to<r.from);
 await page.mouse.move(r.x,r.y);await page.mouse.down();
 try{
   await new Promise(resolve=>setTimeout(resolve,550));
   assert.equal(await field.inputValue(),'公開');
 }finally{await page.mouse.up();}
 assert.equal(await field.inputValue(),'');
 assert.equal(await cards(page).count(),6);
 await field.fill('郵票');await shown(link(page,'C 郵票清單'));
 await clear.dblclick();
 assert.equal(await field.inputValue(),'');
 assert.equal(await clear.count(),0);
 assert.equal(await cards(page).count(),6);
 assert.equal(page.url(),start);
 assert.deepEqual(statuses(record),[200]);
 await snap('cleared-with-no-refetch');
});
qa('scrolled-title-and-card-open-their-own-detail-and-return',390,{account:[listReply,listReply,listReply]},async({page,snap,record})=>{
 await page.goto(start);
 await shown(link(page,a.title));
 await page.evaluate(()=>window.scrollTo(0,0));
 const aLink=link(page,a.title),pos=await reach(aLink);assert(pos.to>pos.from);
 await aLink.click();
 await page.waitForURL(origin+'/wishlists/11');
 await shown(page.getByRole('heading',{level:1,name:a.title,exact:true}));
 await page.goBack();await page.waitForURL(start);await shown(heading(page,owner));
 const bCard=link(page,b.title).locator('../../..');
 const description=plain(bCard,'無描述');await shown(description);
 await reach(description);await description.click();
 await page.waitForURL(origin+'/wishlists/12');await shown(page.getByRole('heading',{level:1,name:b.title,exact:true}));
 await snap('matching-card-opens-second-detail');
 await page.goBack();await page.waitForURL(start);await shown(link(page,b.title));
 assert.deepEqual(record.requests.filter(x=>/^\/api\/wishlists\//.test(x.path)).map(x=>x.path),['/api/wishlists/11','/api/wishlists/12']);
});
