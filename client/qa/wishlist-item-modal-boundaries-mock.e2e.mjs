import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4539);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishlist-item-modal-boundaries');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishlists/11';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/wishlists/11';
const wish={id:4,wishlistId:11,name:'合成旅行鏡頭',price:'59',currency:'TWD',maxPrice:750.75,priceCurrency:'TWD',isPurchased:false,notes:'合成備註',link:'https://example.invalid/reference',imageUrl:null};
const list={id:11,title:'合成私用測試清單',description:'合成公開說明',user:{id:72,name:'合成許願者'},isPublic:true,items:[wish]};
const detail={status:200,body:list};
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
      if (path==='/__mock-wish.svg' && !u.search) return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="#377c63"/><circle cx="240" cy="150" r="85" fill="#f5d996"/></svg>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path===accountPath && (signedIn ? headerFixture(headers) : !headers.authorization)) {
        const reply=pending.shift();
        if (!reply || u.search) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good,false);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成私用測試清單'));await shown(page.getByText('喜歡這份清單？',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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
const specimen={...wish,imageUrl:origin+'/__mock-wish.svg',originalUser:{id:73,name:'QA 原許願者'},uploadStatus:'COMPLETED',aiStatus:'SKIPPED'};
const owner={account:[{status:200,body:{...list,userId:user.id,user,isPublic:false,items:[specimen]}}]};
const visitor={account:[{status:200,body:{...list,items:[specimen]}}]};
const dialog=p=>p.getByRole('dialog',{name:wish.name,exact:true});
const edit=p=>p.getByRole('dialog',{name:'編輯願望 · '+wish.name,exact:true});
const notes=p=>p.locator('textarea');
const clickTwice=loc=>loc.evaluate(el=>{el.click();el.click();});
async function showWish(page){
 await page.goto(origin+path);
 await shown(heading(page,list.title));
 await button(page,'查看願望 '+wish.name).click();
 await shown(dialog(page));
}
qa('guest-zoom-double-activation-and-escape-return-to-the-same-wish',390,visitor,async({page,snap,record})=>{
 await showWish(page);
 const d=dialog(page),access=button(d,'放大願望圖片');
 const profile=d.getByRole('link',{name:'查看許願者個人頁',exact:true});
 await shown(profile);
 assert.equal(await profile.getAttribute('href'),'/users/73/profile');
 const search=d.getByRole('link',{name:'搜尋商品',exact:true});
 await shown(search);const target=new URL(await search.getAttribute('href'));
 assert.equal(target.origin,'https://www.google.com');assert.equal(target.searchParams.get('q'),wish.name);
 assert.equal(await search.getAttribute('rel'),'noopener noreferrer');
 await shown(plain(d,'最初許願者: QA 原許願者'));
 await clickTwice(access);
 const zoom=page.getByRole('dialog',{name:'放大願望圖片 · '+wish.name,exact:true});
 await shown(zoom);
 assert.equal(await page.getByRole('dialog').count(),1);
 const picture=zoom.getByRole('img',{name:wish.name,exact:true});
 assert.equal(await picture.getAttribute('src'),specimen.imageUrl);
 assert.equal(await picture.evaluate(async el=>{await el.decode();return el.naturalWidth;}),480);
 await snap('single-zoom-dialog');
 await page.keyboard.press('Escape');
 await shown(d);
 assert.equal(await zoom.count(),0);
 assert.equal(new URL(page.url()).pathname,path);
 assert.deepEqual(statuses(record),[200]);
});
qa('local-note-edits-and-validation-do-not-overwrite-confirmed-wish',980,owner,async({page,snap,record})=>{
 await showWish(page);
 const opener=button(dialog(page),'編輯願望');
 await shown(opener);
 await clickTwice(opener);
 const form=edit(page),field=notes(form);
 assert.equal(await form.locator('label').filter({hasText:'備註'}).locator('textarea').count(),1);
 await shown(field);
 assert.equal(await page.getByRole('dialog').count(),1);
 assert.equal(await field.inputValue(),wish.notes);
 await field.fill('   ');
 assert.equal(await field.inputValue(),'   ');
 await field.fill('QA，&！\n第二行');
 assert.equal(await field.inputValue(),'QA，&！\n第二行');
 await form.locator('label').filter({hasText:'願望名稱'}).locator('input').fill('   ');
 await button(form,'儲存').click();
 await shown(form.getByRole('alert').filter({hasText:'名稱需1–200字，備註最多1000字。'}));
 assert.equal(await field.inputValue(),'QA，&！\n第二行');
 await snap('validation-keeps-unsaved-note');
 await button(form,'取消').click();
 await shown(plain(dialog(page),wish.notes));
 assert.equal(await field.count(),0);
 await button(dialog(page),'編輯願望').click();
 await shown(field);
 assert.equal(await field.inputValue(),wish.notes);
 assert.equal(await form.getByRole('alert').count(),0);
 assert.deepEqual(statuses(record),[200]);
},true);
qa('delete-opens-wish-specific-warning-and-cancel-keeps-the-item',390,owner,async({page,snap,record})=>{
 await showWish(page);
 await clickTwice(button(dialog(page),'刪除願望'));
 const warning=page.getByRole('dialog',{name:'刪除願望 · '+wish.name,exact:true});
 await shown(warning);
 assert.equal(await page.getByRole('dialog').count(),1);
 await shown(plain(warning,'此操作無法復原，請核對願望／清單名稱。'));
 assert.equal(await dialog(page).count(),0);
 await snap('wish-only-confirmation');
 await button(warning,'取消').click();
 await warning.waitFor({state:'hidden'});
 await shown(button(page,'查看願望 '+wish.name));
 assert.deepEqual(statuses(record),[200]);
},true);
