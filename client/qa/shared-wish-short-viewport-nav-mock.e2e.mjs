import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4551);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'shared-wish-short-viewport-nav');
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
  test(name,{timeout:45000},async()=>{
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

const text=(p,t)=>p.getByText(t,{exact:true});
const missing='這個願望已不存在，或連結無效';
const unavailable='暫時無法載入願望';
const reload='重新載入';
const link=(p,t)=>p.getByRole('link',{name:t,exact:true});
async function scrollAndHit(entry){
 await shown(entry);
 const pos=await entry.evaluate(el=>{
   const before=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
   return {before,after:scrollY,hit:hit!==null&&el.contains(hit)};
 });
 assert(pos.hit);
 return pos;
}
const invalid='/shared-wishes/invalid?qa-case=missing';
qa('english-invalid-link-scroll-to-explore-and-return-without-share-read',390,{account:[]},async({page,snap,record})=>{
 await page.goto(origin+invalid);
 const invalidTitle='This wish no longer exists, or the link is invalid';
 await shown(heading(page,invalidTitle));
 await shown(text(page,'Its owner may have deleted it.'));
 const explore=link(page,'See items in Explore');
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const hit=await scrollAndHit(explore);assert(hit.after!==hit.before);
 assert.equal(await explore.getAttribute('href'),'/explore');
 await explore.click();
 await page.waitForURL(origin+'/explore');
 await shown(page.getByRole('textbox',{name:'Search products or brands'}));
 await page.goBack();await page.waitForURL(origin+invalid);
 await shown(heading(page,invalidTitle));
 assert.equal(record.requests.some(r=>r.path.startsWith('/api/shared-wishes/')),false);
 await scrollAndHit(explore);await snap('invalid-link-returned');
},false,'en-US');

const long={...valid,name:'合成桌燈 & ' + '可折疊長款'.repeat(24)};
qa('long-wish-scroll-to-matching-items-and-register-then-return',390,{account:[
 {status:200,body:long},{status:200,body:long},{status:200,body:long},
]},async({page,snap,record})=>{
 const start=origin+path+'?qa-case=long';
 await page.goto(start);
 const query=long.name.slice(0,80);
 for(const [label,target] of [
   ['找找符合的商品','/explore?'+new URLSearchParams({q:query})],
   ['我也要許願','/register'],
 ]){
   await shown(heading(page,long.name));
   await page.evaluate(()=>window.scrollTo(0,0));
   const entry=link(page,label);
   const hit=await scrollAndHit(entry);assert(hit.after>hit.before);
   assert.equal(await entry.getAttribute('href'),target);
   await entry.click();await page.waitForURL(origin+target);
   if(label==='找找符合的商品'){
     const field=page.getByRole('textbox',{name:'搜尋商品或品牌'});
     await shown(field);assert.equal(await field.inputValue(),query);
     await page.waitForFunction(q=>new URL(location.href).searchParams.get('q')===q,query);
   }else assert.equal(await page.locator('main input[type=password]').first().inputValue(),'');
   await page.goBack();await page.waitForURL(start);
   await shown(heading(page,long.name));
 }
 await scrollAndHit(link(page,'我也要許願'));await snap('long-shared-wish-restored');
 assert(record.requests.some(r=>r.path==='/api/discovery'&&r.query.q===query));
});
let release;
const wait=new Promise(r=>{release=r;});
qa('scrolled-404-reload-hides-control-while-reading',980,{account:[
 {status:404},{status:200,wait,body:valid},
]},async({page,snap,record})=>{
 try{
   await page.goto(origin+path);
   await shown(heading(page,missing));
   const retry=button(page,reload);
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   const hit=await scrollAndHit(retry);assert(hit.after!==hit.before);
   const box=await retry.boundingBox();assert(box);
   await retry.click();
   const loading=page.getByRole('status').getByText('正在載入願望…',{exact:true});
   await shown(loading);
   assert.equal(await retry.count(),0);
   await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
   assert.deepEqual(statuses(record),[404,200]);
   await snap('loading-hides-old-reload');
   release();
   await shown(heading(page,valid.name));
   await shown(text(page,'預算：TWD 1,200'));
   await snap('reloaded-wish');
 }finally{release();}
});
