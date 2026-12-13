import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4527);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'chat-report-receipt-readback');
const path='/chat?room=00000000-0000-4000-8000-000000000003';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const inbox='/api/chat/conversations', sources='/api/source-leads/inquiries/mine';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const basic={id:id(1),listingId:id(2),buyerUserId:71,sellerUserId:72,archived:false,lastMessageSequence:2,lastReadSequence:1,unreadCount:1,
 blocked:false,blockedByMe:false,blockedByOther:false,listingAvailable:true,lastMessageAt:'2026-10-01T00:00:00.000Z',lastMessageText:'合成訊息摘要',
 buyer:{id:71,name:'合成買家'},seller:{id:72,name:'合成賣家'},
 listing:{id:id(2),title:'合成新對話',status:'ACTIVE',expiresAt:null,price:59,currency:'TWD',thumbnailUrl:null}};
const archived={...basic,id:id(3),archived:true,listingAvailable:false,listingId:null,listing:null,lastReadSequence:2,unreadCount:0,lastMessageText:null};
const room=inbox+'/'+archived.id, messages=room+'/messages';
const msg=(n,text,senderUserId=71)=>({id:id(100+n),conversationId:archived.id,senderUserId,clientMessageId:id(200+n),sequence:n,text,createdAt:'2026-10-01T00:00:00.000Z'});
const early=msg(1,'較早的合成訊息',72), latest=msg(2,'最新的合成訊息');
const ok=(body,query)=>({status:200,body,query});
const pageReply=(items=[],nextBeforeSequence=null,query='?limit=50')=>ok({items,nextBeforeSequence,nextAfterSequence:null},query);
const defaults={ [inbox]:[ok({items:[],nextCursor:null})],[sources]:[ok({items:[],nextCursor:null})],[room]:[ok(archived)],[messages]:[pageReply([latest])] };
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
      if(path==='/__qa-chat-report-local')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local chat report fixture</title>'});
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'已封存的商品聊天'));await shown(page.getByText(latest.text,{exact:true}));clean(record);assertReads(record,defaults);record.result='PASS';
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
const plain=(p,t)=>p.getByText(t,{exact:true});
const history=p=>p.getByRole('region',{name:'商品聊天訊息紀錄',exact:true});
const activeRoom={...basic,id:archived.id,lastReadSequence:2,lastMessageSequence:2,unreadCount:0};
const active={...defaults,[room]:[ok(activeRoom)],[room+'/meetup']:[ok({appointment:null})],[messages]:[pageReply([early,latest])]};
const historyReport=p=>button(history(p),'檢舉這則訊息');
const reportDialog=p=>p.getByRole('dialog',{name:'檢舉聊天內容',exact:true});
const reason=p=>p.getByRole('combobox',{name:'檢舉原因',exact:true});
const details=p=>p.getByRole('textbox',{name:'補充說明（選填）',exact:true});
const reportId=id(333),receiptId=id(444);
const lookup=room+'/reports/'+reportId;
const storedDetails='合成的原檢舉說明，並未提交。';
const accepted=ok({received:true,conversationId:archived.id,clientReportId:reportId,receiptId});
const missing={status:404,body:{error:'合成查無回執'}};
const unavailable={status:503,body:{error:'合成服務暫時失敗'}};
const opts=(...replies)=>({...active,[lookup]:replies});
const openNotice='原檢舉尚未確認，重開只會查核，不會自動重送。';
const readNotice='檢舉收件尚未確認。請查核原回執；原內容保留，不會自動重送。';
const buttonRead=p=>button(p,'確認原檢舉收件');
function reportJournal(page,mode='read'){
 return page.evaluate(async({mode,api,roomId,reportId,messageId,storedDetails})=>{
  const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
  const {chatReportBody}=await import('/src/lib/chatReport.ts');
  const key=await pendingRequestKey(api,71,'chat-report.'+roomId);
  if(mode!=='read'){
   const raw=chatReportBody(reportId,72,'OTHER',storedDetails,messageId);
   if(mode==='malformed')raw.details=' '; // Not a canonical saved journal.
   await privatePendingStore.save(key,JSON.stringify(raw));
  }
  return privatePendingStore.get(key);
 },{mode,api:origin+'/api',roomId:archived.id,reportId,messageId:early.id,storedDetails});
}
async function enter(page,mode='valid'){
 await page.goto(origin+'/__qa-chat-report-local');
 const raw=await reportJournal(page,mode);
 await page.goto(origin+path);
 await historyReport(page).click();
 await shown(reportDialog(page));
 return raw;
}
qa('missing-original-report-receipt-displays-read-only-details-until-confirmed',390,
 opts(missing,accepted),async({page,snap})=>{
 const raw=await enter(page),d=reportDialog(page);
 await shown(plain(d,openNotice));
 assert.equal(await reason(d).inputValue(),'OTHER');
 assert.equal(await details(d).inputValue(),storedDetails);
 assert.equal(await reason(d).isDisabled(),true);
 assert.equal(await details(d).isDisabled(),true);
 assert.equal(await reportJournal(page),raw);
 await shown(button(d,'明確重試原檢舉'));
 await snap('original-content-locked');
 await buttonRead(d).click();
 await shown(plain(d,'人工審查尚未完成。'));
 await shown(plain(d,'收件編號：'+receiptId));
 await shown(heading(d,'平台已收到檢舉'));
 await shown(plain(d,'檢舉會送交平台人工查閱，不代表照片或訊息已移除。請勿填入密碼、付款或證件資料。'));
 assert.equal(await details(d).count(),0);
 assert.equal(await reportJournal(page),null);
 await snap('confirmed-receipt-awaiting-review');
});
qa('temporary-read-failure-keeps-same-report-through-close-and-reopen',980,
 opts(unavailable,unavailable,missing),async({page,snap})=>{
 const raw=await enter(page),d=reportDialog(page);
 await shown(plain(d,openNotice));
 await buttonRead(d).click();await shown(plain(d,readNotice));
 assert.equal(await reportJournal(page),raw);
 await button(d,'返回聊天').click();
 await d.waitFor({state:'hidden'});
 await historyReport(page).click();
 await shown(plain(d,openNotice));
 assert.equal(await details(d).inputValue(),storedDetails);
 assert.equal(await reportJournal(page),raw);
 assert.equal(await heading(d,'平台已收到檢舉').count(),0);
 await snap('reopen-same-receipt');
});
qa('noncanonical-synthetic-report-journal-locks-form-without-reading-receipt',980,
 opts(),async({page,snap})=>{
 const raw=await enter(page,'malformed'),d=reportDialog(page);
 await shown(plain(d,'無法安全恢復檢舉記錄，請重新開啟。'));
 assert.equal(await reason(d).isDisabled(),true);
 assert.equal(await details(d).isDisabled(),true);
 assert.equal(await button(d,'送出檢舉').isDisabled(),true);
 assert.equal(await buttonRead(d).count(),0);
 assert.equal(await reportJournal(page),raw);
 await snap('unsafe-journal-kept-local');
});
