import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4461);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'legacy-wish-edit-guards');
const path='/wishlists/11';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/wishlists/11',aiPath='/api/ai/status';
const wish={id:4,wishlistId:11,name:'合成旅行鏡頭',price:'59',currency:'TWD',maxPrice:750.75,priceCurrency:'TWD',isPurchased:false,notes:'合成備註',link:'https://example.invalid/reference',imageUrl:'/uploads/qa-wish-thumbnail.svg'};
const list={id:11,title:'合成私用測試清單',description:'合成公開說明',user:{id:72,name:'合成許願者'},isPublic:true,items:[wish]};
const detail={status:200,body:{...list,userId:user.id,user:{id:user.id,name:user.name},isPublic:false}};
const good={account:[detail]};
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
    const pending=[...responses.account],ai=[...(responses.ai||[])];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if(path==='/uploads/qa-wish-thumbnail.svg'&&!u.search&&req.resourceType()==='image'){
        record.localImageReads=(record.localImageReads??0)+1;
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#97aeac"/><circle cx="60" cy="40" r="20" fill="#425859"/></svg>'});
      }
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path===accountPath && (signedIn?headerFixture(headers):!headers.authorization)) {
        const reply=pending.shift();
        if (!reply || u.search) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path===aiPath && headerFixture(headers)) {
        const reply=ai.shift();
        if(!reply){record.unexpected.push('unexpected AI status read');return route.abort();}
        entry.status=reply.status;
        if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body??{}});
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,true);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成私用測試清單'));await shown(button(page,'新增').and(page.locator(':enabled')));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async t=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      assert.deepEqual(record.requests.filter(r=>r.path===aiPath).map(r=>r.status),(responses.ai||[]).map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}







const text=(p,t)=>p.getByText(t,{exact:true});
const field=(p,n)=>p.getByRole('textbox',{name:n,exact:true});
const modal=(p,title)=>p.getByRole('dialog',{name:title,exact:true});
const original=p=>modal(p,wish.name);
const edit=p=>modal(p,'編輯願望 · '+wish.name);
const alerts=(d,t)=>d.getByRole('alert').getByText(t,{exact:true});
const name='願望名稱',price='原網站參考價格',currency='參考價格幣別',budget='最高預算',budgetCurrency='預算幣別',notes='備註',link='參考商品連結';
const title='查看願望 '+wish.name;
async function open(page){
 await page.goto(origin+path);await shown(heading(page,list.title));await button(page,title).click();await shown(original(page));
}
async function startEditing(page){
 await button(original(page),'編輯願望').click();await shown(edit(page));return edit(page);
}
const defaults={ [name]:wish.name,[price]:'59',[currency]:'TWD',[budget]:'750.75',[budgetCurrency]:'TWD',[notes]:wish.notes,[link]:wish.link };
async function checkDefaults(d){
 for(const [label,value] of Object.entries(defaults))assert.equal(await field(d,label).inputValue(),value);
}
qa('cancel-local-edits-reopens-with-confirmed-values',980,good,async({page,snap})=>{
 await open(page);let d=await startEditing(page);
 await checkDefaults(d);
 assert.equal(await field(d,name).getAttribute('maxlength'),'200');
 assert.equal(await field(d,notes).getAttribute('maxlength'),'1000');
 assert.equal(await field(d,currency).getAttribute('maxlength'),'3');
 assert.equal(await field(d,budgetCurrency).getAttribute('maxlength'),'3');
 await field(d,name).fill('QA 未保存的編輯');await field(d,notes).fill('QA 本機備註\n第二行');
 await field(d,budget).fill('123.45');await field(d,budgetCurrency).fill('JPY');
 await snap('local-edits');
 await button(d,'取消').click();await shown(original(page));
 await shown(text(original(page),wish.notes));
 await shown(text(original(page),'750.75 TWD'));
 assert.equal(await text(original(page),'123.45 JPY').count(),0);
 d=await startEditing(page);await checkDefaults(d);
 await snap('confirmed-values-restored');
});
qa('invalid-amount-currency-and-reference-never-send',390,good,async({page,snap})=>{
 await open(page);const d=await startEditing(page);
 const save=button(d,'儲存');
 const checks=[
  [price,'19.987','價格與預算須為非負金額，最多兩位小數。'],
  [budget,'-1','價格與預算須為非負金額，最多兩位小數。'],
  [budgetCurrency,'ZZZ','請使用支援的幣別，例如 TWD、USD、JPY。'],
  [link,'not-a-url.invalid','連結須為無帳密的 http(s) 網址。'],
 ];
 for(const [label,value,error] of checks){
  await field(d,label).fill(value);await save.click();await shown(alerts(d,error));
  await shown(d);assert.equal(await field(d,label).inputValue(),value);
  if(label===link){await alerts(d,error).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await snap('invalid-reference');}
  await field(d,label).fill(defaults[label]);
 }
 await button(d,'取消').click();await shown(original(page));
 await shown(text(original(page),'750.75 TWD'));
});
qa('local-photo-zoom-returns-to-same-wish-and-preserves-reference',390,good,async({page,snap,record})=>{
 await open(page);const d=original(page);
 const photo=button(d,'放大願望圖片');
 const picture=photo.getByRole('img',{name:wish.name,exact:true});
 await shown(picture);
 const url=d.getByRole('link',{name:link,exact:true});
 assert.equal(await url.getAttribute('href'),wish.link);
 assert.equal(await url.getAttribute('rel'),'noopener noreferrer');
 await photo.focus();await page.keyboard.press('Enter');
 const z=modal(page,'放大願望圖片 · '+wish.name);
 await shown(z);assert.equal(await d.count(),0);
 const img=z.getByRole('img',{name:wish.name,exact:true});await shown(img);
 await page.waitForFunction(name=>[...document.images].some(el=>el.alt===name&&el.complete&&el.naturalWidth===120),wish.name);
 await snap('zoom');
 await button(z,'關閉').click();await shown(d);
 await shown(text(d,'59 TWD'));await shown(text(d,'750.75 TWD'));
 assert.equal(await d.getByRole('link',{name:link,exact:true}).getAttribute('href'),wish.link);
 assert((record.localImageReads??0)>=1);
 await snap('same-wish');
});
