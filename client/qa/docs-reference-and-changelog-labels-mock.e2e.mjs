import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4561);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'docs-reference-and-changelog-labels');
const path="/api-docs";
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
before(async () => {
  await mkdir(output, {recursive:true});
  // Development render only: no env values or hooks from a user's shell are propagated.
  const env = {PATH:process.env.PATH, HOME:process.env.HOME, VITE_API_URL:origin+"/__qa_invalid_base"};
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
async function setupCase(name,width,locale="en-US") {
    const context=await browser.newContext({viewport:{width,height:490},locale});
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'API docs'));await shown(heading(page,'Base URL'));clean(record);assert.deepEqual(statuses(record),[]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,run,locale) {
  test(name,{timeout:85000},async()=>{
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
const main=p=>p.getByRole('main');
const exact=(p,t)=>p.getByText(t,{exact:true});
const docsTitle='API 文件';
const baseWarning='API 網址目前無法使用。';
const invalidBase=origin+'/__qa_invalid_base/api';

qa('zh-api-reference-keeps-permission-and-body-in-their-own-rows',980,async({page,snap})=>{
 await page.goto(origin+path);
 const m=main(page);await shown(heading(m,docsTitle));
 const wishlist=heading(m,'📋 願望清單').locator('../..');
 const item=heading(m,'🎁 項目').locator('../..');
 const social=heading(m,'👥 社交').locator('../..');
 const row=(section,path,method)=>section.locator('div.border.rounded-lg').filter({
   has:section.page().locator('code').filter({hasText:new RegExp('^'+path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})
 }).filter({has:exact(page,method)});
 const check=async(section,path,method,summary,body)=>{
   await shown(section.getByRole('heading'));
   const endpoint=row(section,path,method);assert.equal(await endpoint.count(),1);
   await shown(exact(endpoint,summary));await shown(exact(endpoint,'🔒 需認證'));
   if(body)await shown(exact(endpoint,body));
   return endpoint;
 };
 const own=await check(wishlist,'/wishlists/:id','GET','依擁有者與公開權限讀取清單。');
 await check(wishlist,'/wishlists/:id','DELETE','刪除自己的清單。');
 assert.equal(await exact(own,'DELETE').count(),0);
 const extract=await check(item,'/wishlists/:id/items/url','POST','從商品網址擷取資料。','{ url }');
 await check(item,'/wishlists/:id/items','POST','新增項目；照片選填。','multipart/form-data: name, price?, notes?, image?');
 const delivery=await check(social,'/users/:id/delivery-info','GET','須互相追蹤，且各寄送欄位允許公開。');
 await check(social,'/users/following','GET','讀取我的追蹤名單。');
 await extract.scrollIntoViewIfNeeded();await snap('item-url-example');
 await delivery.scrollIntoViewIfNeeded();await snap('delivery-visibility');
 assert.equal(await m.locator('form').count(),0);
},'zh-TW');

qa('invalid-base-is-not-shown-and-docs-back-activates-on-release',390,async({page,snap})=>{
 const m=main(page),start=origin+'/api-showcase?qa-docs=invalid';
 await page.goto(start);
 const link=m.getByRole('link',{name:'查看完整 API 文件',exact:true});
 const open=async()=>{await link.click();await page.waitForURL(origin+path);await shown(heading(m,docsTitle));};
 await open();
 const base=heading(m,'Base URL').locator('..');
 await shown(exact(base,baseWarning));
 assert.equal((await m.innerText()).includes(invalidBase),false);
 assert.equal((await m.innerText()).includes('__qa_invalid_base'),false);
 await base.scrollIntoViewIfNeeded();await snap('unavailable-base');
 const back=button(m,'返回');
 await page.evaluate(()=>window.scrollTo(0,0));await shown(back);
 const b=await back.boundingBox();
 const x=b.x+b.width/2,y=b.y+b.height/2;
 assert.equal(await back.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),{x,y}),true);
 const index=await page.evaluate(()=>history.state.idx);
 await page.mouse.move(x,y);await page.mouse.down();
 try{
   await new Promise(r=>setTimeout(r,550));
   assert.equal(page.url(),origin+path);
   assert.equal(await page.evaluate(()=>history.state.idx),index);
 }finally{await page.mouse.up();}
 await page.waitForURL(start);await shown(link);
 await open();await back.click();await page.waitForURL(start);await shown(link);
 assert.equal(await page.evaluate(()=>history.state.idx),index-1);
},'zh-TW');

qa('changelog-keeps-text-badges-and-item-icons-on-their-own-releases',390,async({page,snap})=>{
 await page.goto(origin+'/changelog');
 const m=main(page),title=heading(m,'進版日誌 (Changelog)');
 await shown(title);
 assert.equal(await m.getByRole('heading',{level:1}).count(),1);
 const cards=m.locator('div.rounded-xl.shadow-sm.border');
 const top=cards.first();
 await shown(heading(top,'探索地圖放上所有有公開位置的商品'));
 const checked=[
   ['2.0.877','探索地圖放上所有有公開位置的商品','Fullstack','bg-indigo-100','lightbulb','探索地圖不再只放已載入'],
   ['2.0.876','刊登好物可以直接選「贈物」','Frontend','bg-blue-100','sparkles','刊登好物的新舊狀態'],
   ['2.0.872','拍照刊登的 AI 建議恢復正常','Backend','bg-purple-100','bug','剛上傳的照片'],
   ['2.0.442','公開願望清單隱私修補','Backend','bg-purple-100','shield','公開清單排除隱藏商品'],
 ];
 for(const [version,name,type,badge,icon,prefix] of checked){
   const card=cards.filter({has:heading(page,name)});
   assert.equal(await card.count(),1);
   await shown(exact(card,'v'+version));
   const tag=exact(card,type);await shown(tag);
   assert((await tag.getAttribute('class')).split(/\s+/).includes(badge));
   const explanation=card.getByText(prefix,{exact:false});
   await shown(explanation);
   assert.equal(await explanation.locator('..').locator('svg.lucide-'+icon).count(),1);
   if(version==='2.0.876'||version==='2.0.442'){
     await heading(card,name).scrollIntoViewIfNeeded();await snap('release-'+version);
   }
 }
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
},'zh-TW');
