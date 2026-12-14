import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4569);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'shared-wish-press-and-pending');
const ts = '2026-12-12T00:00:00.000Z';
const path='/shared-wishes/'+'qa'.repeat(11), otherPath='/shared-wishes/'+'qb'.repeat(11);
const user={id:71,phoneNumber:'account:71',name:'合成讀者'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api'+path;
const otherAccountPath='/api'+otherPath;
const valid={name:'合成分享桌燈',maxPrice:1200,priceCurrency:'TWD'};
const good={account:[{status:200,body:valid}]};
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
async function setupCase(name,width,responses=good,signedIn=false,locale='zh-TW') {
    const context=await browser.newContext({viewport:{width,height:300},locale});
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
    await context.addInitScript(({signedIn,origin,fixtureAuth,user,locale})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale',locale);
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user,locale}));
      }
    },{signedIn,origin,fixtureAuth,user,locale});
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
      if ((path===accountPath || path===otherAccountPath) && !u.search && !headers.authorization) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected wish read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (path==='/api/discovery' && !headers.authorization) {
        entry.status=200;return route.fulfill({json:{items:[],categories:[],nextCursor:null,snapshot:'qa-empty',
          total:0,counts:{listing:0,source:0,external:0},counties:[],complete:true,generatedAt:ts,unknownPriceExcluded:false}});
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
const statuses=r=>r.requests.filter(x=>x.path===accountPath||x.path===otherAccountPath).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,false);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,valid.name));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=false,locale='zh-TW') {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn,locale);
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

const txt=(p,v)=>p.getByText(v,{exact:true});
const main=p=>p.getByRole('main');
const link=(p,n)=>main(p).getByRole('link',{name:n,exact:true});
const reload='重新載入', missing='這個願望已不存在，或連結無效', failed='暫時無法載入願望';
const loading='正在載入願望…';
function gate(status,body){
 let release;
 const wait=new Promise(r=>{release=r;});
 return {reply:{status,body,wait},release};
}
async function point(el){
 await shown(el);
 const pos=await el.evaluate(e=>{
   const from=scrollY;e.scrollIntoView({block:'center',behavior:'instant'});
   const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   return {from,to:scrollY,x,y,hit:e.contains(document.elementFromPoint(x,y))};
 });
 assert(pos.hit,'the pointer hits the target');
 return pos;
}
async function heldClick(page,entry,check){
 const pos=await point(entry);
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();
 try{await new Promise(r=>setTimeout(r,550));await check();}
 finally{await page.mouse.up();}
 return pos;
}
async function reads(record,n){
 const end=Date.now()+9000;
 while(statuses(record).length<n&&Date.now()<end)await new Promise(r=>setTimeout(r,25));
 assert.equal(statuses(record).length,n);
}
for(const [name,width,status,error] of [
 ['withdrawn-share-reload-on-release',390,404,missing],
 ['temporary-share-reload-on-release',980,503,failed],
]){
 const first=gate(status), next=gate(200,valid);
 qa(name,width,{account:[{status},first.reply,next.reply]},async({page,snap,record})=>{
   const start=origin+path+'?qa=press';
   const btn=button(main(page),reload);
   try{
     await page.goto(start);await shown(heading(main(page),error));
     await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
     const pos=await point(btn);
     if(status===503)assert(pos.from>0&&pos.to<pos.from,'scroll up from footer to error reload');
     const old=await heldClick(page,btn,async()=>assert.deepEqual(statuses(record),[status]));
     await shown(txt(main(page).getByRole('status'),loading));await reads(record,2);
     assert.equal(await btn.count(),0);
     await page.mouse.click(old.x,old.y);await reads(record,2);
     await shown(txt(main(page).getByRole('status'),loading));
     first.release();await shown(heading(main(page),error));
     const at=await point(btn);
     await page.mouse.dblclick(at.x,at.y,{delay:70});
     await shown(txt(main(page).getByRole('status'),loading));await reads(record,3);
     await snap('one-retry-in-progress-after-double-click');
     next.release();await shown(heading(main(page),valid.name));
     await shown(txt(main(page),'預算：TWD 1,200'));
     assert.equal(page.url(),start);
   }finally{first.release();next.release();}
 });
}
const old=gate(200,{...valid,name:'合成舊回應不可出現'});
qa('back-during-temporary-retry-does-not-show-late-wish',390,{account:[{status:503},old.reply]},async({page,snap,record})=>{
 const invalid='/shared-wishes/not-a-valid-link?qa=previous';
 try{
   await page.goto(origin+invalid);await shown(heading(main(page),missing));
   await page.goto(origin+path);await shown(heading(main(page),failed));
   await button(main(page),reload).click();
   await shown(txt(main(page).getByRole('status'),loading));await reads(record,2);
   await page.goBack();await page.waitForURL(origin+invalid);
   await shown(heading(main(page),missing));
   old.release();
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.equal(await heading(main(page),'合成舊回應不可出現').count(),0);
   assert.equal(await button(main(page),reload).count(),0);
   assert.equal(await main(page).getByRole('status').count(),0);
   await snap('back-to-invalid-link');
 }finally{old.release();}
});
qa('invalid-share-explore-navigates-only-on-release',390,{account:[]},async({page,record})=>{
 const start=origin+'/shared-wishes/invalid?qa=explore';
 await page.goto(start);await shown(heading(main(page),missing));
 const entry=link(page,'到探索看看商品');
 await heldClick(page,entry,async()=>{
   assert.equal(page.url(),start);assert.equal(record.requests.length,0);
 });
 await page.waitForURL(origin+'/explore');
 await shown(page.getByRole('textbox',{name:'搜尋商品或品牌'}));
 await page.goBack();await page.waitForURL(start);await shown(heading(main(page),missing));
 await entry.click();await page.waitForURL(origin+'/explore');
 await shown(page.getByRole('textbox',{name:'搜尋商品或品牌'}));
 assert.deepEqual(statuses(record),[]);
});
qa('ready-share-search-and-register-wait-for-pointer-release',390,{account:[...good.account,...good.account,...good.account,...good.account]},async({page,snap,record})=>{
 const start=origin+path+'?qa=ready';
 await page.goto(start);await shown(heading(main(page),valid.name));
 for(const [label,dest] of [
   ['找找符合的商品','/explore?'+new URLSearchParams({q:valid.name})],
   ['我也要許願','/register'],
 ]){
   const entry=link(page,label);
   await heldClick(page,entry,async()=>assert.equal(page.url(),start));
   await page.waitForURL(origin+dest);
   if(dest.includes('/explore')){
     const search=page.getByRole('textbox',{name:'搜尋商品或品牌'});
     await shown(search);assert.equal(await search.inputValue(),valid.name);
   }else{
     const password=main(page).locator('input[type=password]').first();
     await shown(password);assert.equal(await password.inputValue(),'');
   }
   await page.goBack();await page.waitForURL(start);await shown(heading(main(page),valid.name));
   await point(entry);await snap(dest.includes('/explore')?'sharing-search-entry':'sharing-register-entry');
   // A short click takes the same path as the hold and release.
   await entry.click();await page.waitForURL(origin+dest);
   if(dest==='/register')await shown(main(page).locator('input[type=password]').first());
   else await shown(page.getByRole('textbox',{name:'搜尋商品或品牌'}));
   if(label==='找找符合的商品'){
     await page.goBack();await page.waitForURL(start);await shown(heading(main(page),valid.name));
   }
 }
 assert.equal(statuses(record).length,4);
});
