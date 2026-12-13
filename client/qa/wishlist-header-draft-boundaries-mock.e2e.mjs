import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4540);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishlist-header-draft-boundaries');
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
const confirmed={...list,userId:user.id,user,isPublic:false};
const owner={account:[{status:200,body:confirmed}]};
const d=p=>p.getByRole('dialog',{name:'編輯清單',exact:true});
const edit=p=>button(p,'編輯清單');
const visibility=p=>p.getByRole('checkbox',{name:'公開清單',exact:true});
const draftTitle=p=>p.locator('label').filter({hasText:'清單名稱'}).locator('input');
const draftDescription=p=>p.locator('label').filter({hasText:'清單說明'}).locator('input');
const pressTwice=loc=>loc.evaluate(e=>{e.click();e.click();});
const ready=async page=>{await page.goto(origin+path);await shown(heading(page,list.title));};
qa('privacy-draft-double-toggle-and-escape-do-not-publish',390,owner,async({page,snap,record})=>{
 await ready(page);
 const open=edit(page);
 await shown(open);
 await open.click({trial:true});
 await pressTwice(open);
 const form=d(page),check=visibility(form);
 await shown(form);
 assert.equal(await page.getByRole('dialog').count(),1);
 assert.equal(await check.isChecked(),false);
 // Drive the native checkbox by keyboard, never the save control.
 await check.press('Space');assert.equal(await check.isChecked(),true);
 await check.press('Space');assert.equal(await check.isChecked(),false);
 await check.press('Space');assert.equal(await check.isChecked(),true);
 await draftTitle(form).fill('QA 未保存名稱');
 await draftDescription(form).fill('QA 未保存說明');
 await snap('local-visibility-edit-only');
 await page.keyboard.press('Escape');
 await form.waitFor({state:'hidden'});
 await shown(heading(page,list.title));
 await edit(page).click();
 await shown(form);
 assert.equal(await check.isChecked(),false);
 assert.equal(await draftTitle(form).inputValue(),list.title);
 assert.equal(await draftDescription(form).inputValue(),list.description);
 assert.deepEqual(statuses(record),[200]);
 await snap('reopen-restores-confirmed-private-list');
},true);
qa('blank-name-double-save-is-rejected-locally',980,owner,async({page,snap,record})=>{
 await ready(page);
 await edit(page).click();
 const form=d(page);
 await shown(form);
 const save=button(form,'儲存');
 await shown(save);
 await draftTitle(form).fill('    ');
 await draftDescription(form).fill(' QA 說明符號 &！ ');
 assert(await save.isEnabled());
 await pressTwice(save);
 const feedback=page.getByRole('status').filter({hasText:'名稱需1–200字，說明最多1000字。'});
 await shown(feedback);
 record.feedbackObservation=await feedback.evaluate(el=>{
   const r=el.getBoundingClientRect();
   const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
   return {inDialog:!!el.closest('[role=dialog]'),topElementIsFeedback:!!hit&&el.contains(hit)};
 });
 await shown(form);
 assert.equal(await draftTitle(form).inputValue(),'    ');
 assert.equal(await draftDescription(form).inputValue(),' QA 說明符號 &！ ');
 assert.equal(await visibility(form).isChecked(),false);
 assert.deepEqual(statuses(record),[200]);
 await snap('rejected-blank-name-no-write');
},true);
qa('delete-list-double-activation-opens-one-warning-and-cancel-preserves-data',390,owner,async({page,snap,record})=>{
 await ready(page);
 const open=button(page,'刪除清單');
 await open.click({trial:true});
 await pressTwice(open);
 const warning=page.getByRole('dialog',{name:'刪除清單 · '+list.title,exact:true});
 await shown(warning);
 assert.equal(await page.getByRole('dialog').count(),1);
 await shown(plain(warning,'此操作無法復原，請核對願望／清單名稱。'));
 await snap('named-list-delete-warning');
 await button(warning,'取消').click();
 await warning.waitFor({state:'hidden'});
 await shown(heading(page,list.title));
 await shown(button(page,'查看願望 '+wish.name));
 assert.deepEqual(statuses(record),[200]);
},true);
