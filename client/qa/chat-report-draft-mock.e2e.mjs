import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4304);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'chat-report-draft');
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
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
const locked='聊天室已封存，僅可查看保留歷史；對方刪除帳號時其訊息及私密預約會移除。';
const failed='無法更新聊天；歷史可能不完整，待確認訊息仍保留，請重試。';
async function assertOnlyRead(page){
 await shown(plain(page,locked));
 assert.equal(await button(page,'傳送訊息').isDisabled(),true);
 assert.equal(await button(page,'補傳商品照片').isDisabled(),true);
 assert.equal(await page.getByRole('textbox',{name:'商品聊天訊息（最多2000字元）'}).isDisabled(),true);
 assert.equal(await button(page,'查看或提議面交預約').count(),0);
 assert.equal(await button(page,'封鎖對方').count(),0);
}
const activeRoom={...basic,id:archived.id,lastReadSequence:2,lastMessageSequence:2,unreadCount:0};
const active={...defaults,[room]:[ok(activeRoom)],[room+'/meetup']:[ok({appointment:null})],[messages]:[pageReply([early,latest])]};
const historyReport=p=>button(history(p),'檢舉這則訊息');
const reportDialog=p=>p.getByRole('dialog',{name:'檢舉聊天內容',exact:true});
const reason=p=>p.getByRole('combobox',{name:'檢舉原因',exact:true});
const details=p=>p.getByRole('textbox',{name:'補充說明（選填）',exact:true});
const assertNoReport=r=>assert.equal(r.requests.filter(x=>x.path.includes('/reports')).length,0);
qa('report-entry-is-only-on-peer-message-and-lists-reasons',390,active,async({page,snap,record})=>{
 await page.goto(origin+path);
 const peer=history(page).getByRole('article',{name:'對方訊息',exact:true});
 const mine=history(page).getByRole('article',{name:'本人訊息',exact:true});
 await shown(plain(peer,early.text));await shown(plain(mine,latest.text));
 assert.equal(await button(mine,'檢舉這則訊息').count(),0);
 await button(peer,'檢舉這則訊息').click();
 const d=reportDialog(page);await shown(d);
 await shown(plain(d,'檢舉會送交平台人工查閱，不代表照片或訊息已移除。請勿填入密碼、付款或證件資料。'));
 const select=reason(d);await shown(select);
 assert.deepEqual(await select.getByRole('option').allTextContents(),['騷擾或威脅','不當或仇恨內容','詐騙','垃圾訊息','其他']);
 assert.equal(await select.inputValue(),'OBJECTIONABLE');
 assert.equal(await select.selectOption({label:'詐騙'}).then(v=>v[0]),'FRAUD');
 assert.equal(await select.inputValue(),'FRAUD');
 await snap('reasons-and-privacy');
 assertNoReport(record);
});
qa('unsent-report-dismisses-restores-focus-and-does-not-create-draft',980,active,async({page,snap,record})=>{
 await page.goto(origin+path);
 const opener=historyReport(page);await opener.click();
 const d=reportDialog(page);await shown(d);
 const textbox=details(d);await shown(textbox);
 assert.equal(await textbox.getAttribute('maxlength'),'2000');
 await reason(d).selectOption('OTHER');await textbox.fill('QA 合成未送出說明');
 const submit=button(d,'送出檢舉');await shown(submit);assert(await submit.isEnabled());
 await snap('unsent-details');
 await button(d,'返回聊天').click();await d.waitFor({state:'hidden'});
 assert(await opener.evaluate(e=>e===document.activeElement));assertNoReport(record);
 await opener.click();await shown(d);
 assert.equal(await reason(d).inputValue(),'OBJECTIONABLE');
 assert.equal(await textbox.inputValue(),'');
 assert.equal(await button(d,'確認原檢舉收件').count(),0);
 await snap('fresh-dialog');
 await d.press('Escape');await d.waitFor({state:'hidden'});assertNoReport(record);
});
qa('archived-message-does-not-offer-report-action',390,{
 ...defaults,[messages]:[pageReply([early,latest])],
},async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(plain(page,locked));await shown(plain(history(page),early.text));
 assert.equal(await historyReport(page).count(),0);
 assert.equal(await reportDialog(page).count(),0);assertNoReport(record);
 await snap('archived-history-only');
});
