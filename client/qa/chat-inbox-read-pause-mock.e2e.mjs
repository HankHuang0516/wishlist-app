import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4520);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'chat-inbox-read-pause');
const path='/chat';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const inbox='/api/chat/conversations', sources='/api/source-leads/inquiries/mine';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const basic={id:id(1),listingId:id(2),buyerUserId:71,sellerUserId:72,archived:false,lastMessageSequence:2,lastReadSequence:1,unreadCount:1,
 blocked:false,blockedByMe:false,blockedByOther:false,listingAvailable:true,lastMessageAt:'2026-10-01T00:00:00.000Z',lastMessageText:'合成訊息摘要',
 buyer:{id:71,name:'合成買家'},seller:{id:72,name:'合成賣家'},
 listing:{id:id(2),title:'合成新對話',status:'ACTIVE',expiresAt:null,price:59,currency:'TWD',thumbnailUrl:null}};
const archived={...basic,id:id(3),archived:true,listingAvailable:false,listingId:null,listing:null,lastReadSequence:2,unreadCount:0,lastMessageText:null};
const ok=(items=[],nextCursor=null,query)=>({status:200,body:{items,nextCursor},query});
const defaults={ [inbox]:[ok()],[sources]:[ok()] };
const reads={ '/api/users/me':user, '/api/chat/unread':{unreadCount:0} };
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
async function setupCase(name,width,responses=defaults) {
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
    await context.addInitScript(({origin,fixtureAuth,user})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale','zh-TW');
        if(localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{origin,fixtureAuth,user});
    const queues=Object.fromEntries(Object.entries(responses).map(([k,v])=>[k,[...v]]));
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && headers.authorization!=='Bearer '+fixtureAuth)||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      const next=queues[path]?.[0];
      const q=next?.query??(path===inbox?'?limit=25':'');
      const reply=u.search===q&&headerFixture(headers)&&queues[path]?.shift();
      if(reply){
        entry.status=reply.status;if(reply.gate)await reply.gate;
        return route.fulfill({status:reply.status,json:reply.body});
      }
      if (!u.search && headerFixture(headers) && Object.hasOwn(reads,path)) {
        entry.status=200;return route.fulfill({json:reads[path]});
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
function assertReads(record,responses) {
 for(const [path,list] of Object.entries(responses))assert.deepEqual(record.requests.filter(r=>r.path===path).map(r=>r.status),list.map(r=>r.status));
 for(const path of Object.keys(reads))assert(record.requests.some(r=>r.path===path));
}
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===429||x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'聊天與面交'));await shown(page.getByText(/其他商品尚無聊天/));clean(record);assertReads(record,defaults);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses);
    try {
      await run({page,snap,record});
      assertReads(record,responses);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const t=(area,message)=>area.getByText(message,{exact:true});
const first=page=>page.getByRole('button',{name:/合成新對話，與合成賣家聊天/});
const reload=page=>button(page,'重新載入收件匣');
const more=page=>button(page,'載入較早的聊天');
const notice=page=>page.getByRole('status').filter({hasText:'自動讀取已暫停；請使用本頁更新按鈕重新核對，成功後才會恢復。登入失效時請先重新登入原帳號。'});
const rateLimit='請求暫時受限，已暫停自動讀取；請稍後再試，原內容與待確認操作會保留。';
const staleLogin='登入已失效；請重新登入原帳號，待確認操作會保留。';
const replies=(...list)=>({[inbox]:list,[sources]:[ok()]});
const err=status=>({status,body:{error:'本機合成回應'}});
const latestTitle='合成手動讀取的新對話';
const onlineTitle='合成連線回復的新對話';
const renamed=title=>({...basic,listing:{...basic.listing,title}});
const inboxReads=record=>record.requests.filter(x=>x.path===inbox);
const events=async page=>page.evaluate(()=>{
 window.dispatchEvent(new Event('online'));
 document.dispatchEvent(new Event('visibilitychange'));
});
const screenshotAt=async (target,snap,tag)=>{
 await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await snap(tag);
};

qa('rate-limit-keeps-inbox-and-pauses-until-successful-manual-read',390,replies(
 ok([basic]),err(429),err(503),ok([renamed(latestTitle)]),ok([renamed(onlineTitle)])
),async({page,snap,record})=>{
 await page.clock.install();
 await page.goto(origin+path);await shown(first(page));
 await reload(page).click();await shown(t(page.getByRole('alert'),rateLimit));await shown(notice(page));
 await shown(first(page));await events(page);
 // Events run synchronously through tick(); use a subsequent round trip to catch unintended requests.
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.equal(inboxReads(record).length,2);
 await screenshotAt(notice(page),snap,'auto-paused');
 await page.clock.fastForward(61_000); // Honor the synthetic 429's default client cooldown.
 await reload(page).click();
 await shown(t(page.getByRole('alert'),'暫時無法載入聊天；不代表沒有對話，請重試。'));
 await shown(notice(page));await shown(first(page));await events(page);
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.equal(inboxReads(record).length,3);
 await reload(page).click();
 await shown(t(page,latestTitle));await notice(page).waitFor({state:'hidden'});
 await events(page);await shown(t(page,onlineTitle));
 assert.equal(await t(page,latestTitle).count(),0);
 assert(inboxReads(record).every(r=>r.query.limit==='25'&&!r.query.cursor));
});

qa('expired-session-read-is-not-rendered-as-empty-inbox',980,replies(ok([basic]),err(401)),async({page,snap,record})=>{
 await page.goto(origin+path);await shown(first(page));
 await reload(page).click();await shown(t(page.getByRole('alert'),staleLogin));
 await shown(notice(page));await shown(first(page));await events(page);
 assert.equal(await page.getByText(/其他商品尚無聊天/).count(),0);
 assert.equal(inboxReads(record).length,2);
 await screenshotAt(notice(page),snap,'same-account-needed');
});

qa('repeated-cursor-does-not-loop-and-full-refresh-resets-history',390,replies(
 ok([basic],basic.id),
 ok([archived,basic],basic.id,'?limit=25&cursor='+basic.id),
 ok([renamed(latestTitle)],basic.id),
 ok([archived],null,'?limit=25&cursor='+basic.id)
),async({page,snap,record})=>{
 await page.goto(origin+path);await shown(first(page));
 await more(page).click();await shown(t(page,'已封存 · 僅供查看'));
 await more(page).click();
 const alert=t(page.getByRole('alert'),'聊天分頁重複，請重新載入收件匣。');
 await shown(alert);await shown(first(page));await shown(t(page,'已封存 · 僅供查看'));
 assert.equal(inboxReads(record).length,2);
 await screenshotAt(alert,snap,'repeated-cursor-retains-history');
 await reload(page).click();await shown(t(page,latestTitle));
 await t(page,'已封存 · 僅供查看').waitFor({state:'hidden'});
 await more(page).click();await shown(t(page,'已封存 · 僅供查看'));
 assert.equal(await more(page).count(),0);
 assert.deepEqual(inboxReads(record).map(r=>r.query.cursor??null),[null,basic.id,null,basic.id]);
});

qa('ambiguous-chat-link-offers-inbox-return-only',980,replies(ok([basic])),async({page,snap,record})=>{
 await page.goto(origin+path+'?room='+basic.id+'&source='+id(55));
 await shown(first(page));
 const alert=page.getByRole('alert').filter({hasText:'聊天連結無效，不會使用不明識別碼查詢。'});await shown(alert);
 await shown(t(page,'與買家或賣家聯繫，討論商品細節並約面交。'));
 const social=page.getByRole('link',{name:'好友與原有社交功能',exact:true});
 assert.equal(await social.getAttribute('href'),'/social');
 const back=button(alert,'返回收件匣');
 await screenshotAt(back,snap,'invalid-chat-link');
 await back.click();await page.waitForURL(origin+path);
 await alert.waitFor({state:'hidden'});await shown(first(page));
 assert.equal(record.requests.some(r=>r.path.startsWith(inbox+'/')||r.path.startsWith('/api/source-leads/'+id(55))),false);
});
