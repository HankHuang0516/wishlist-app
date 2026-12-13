import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4303);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'chat-meetup-preview');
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
const meetup=room+'/meetup';
const initial={...defaults,[room]:[ok(activeRoom)]};
const when='2026-10-01T00:00:00.000Z';
const base={id:id(40),conversationId:archived.id,version:2,status:'PROPOSED',proposedByUserId:72,
 startsAt:'2030-01-01T02:30:00.000Z',endsAt:'2030-01-01T03:30:00.000Z',timeZone:'Asia/Taipei',placeName:'合成公共集合點甲',
 notes:'合成備註',latitude:null,longitude:null,buyerConfirmedAt:null,sellerConfirmedAt:when,
 buyerCompletedAt:null,sellerCompletedAt:null,createdAt:when,updatedAt:when};
const appt=x=>ok({appointment:x});
const panel=p=>p.getByRole('dialog',{name:'面交預約',exact:true});
const open=async p=>{
 await p.goto(origin+path);
 await button(p,'查看或提議面交預約').click();
 const d=panel(p);await shown(d);return d;
};
const current=d=>d.getByRole('region',{name:'目前面交預約',exact:true});
qa('new-meetup-version-locks-unsent-edit-until-explicit-readback',390,{
 ...initial,[meetup]:[appt(base),appt(base),appt({...base,version:3,placeName:'合成新版集合點乙'})],
},async({page,snap})=>{
 const d=await open(page);
 await shown(heading(current(d),'提議中 · 第2版'));
 await button(d,'提議改期或修改地點').click();
 await shown(heading(d,'改期／重新提議'));
 const place=d.getByRole('textbox',{name:'私密面交地點名稱',exact:true});
 assert.equal(await place.inputValue(),base.placeName);
 assert.equal(await d.getByLabel('面交日期與時間（台灣時間）',{exact:true}).inputValue(),'2030-01-01T10:30');
 assert.equal(await d.getByLabel('面交時間長度（分鐘，15至240）',{exact:true}).inputValue(),'60');
 await place.fill('合成未送出地點');
 await button(d,'只更新預約狀態').click();
 await shown(plain(d,'對方已更新預約。原表單不會被自動覆蓋，請重新核對。'));
 assert.equal(await place.inputValue(),'合成未送出地點');
 const confirm=button(d,'提出此版本（改期需對方重新同意）');
 assert(await place.isDisabled());assert(await confirm.isDisabled());await snap('older-draft-preserved');
 await button(d,'載入最新版本後重新編輯').click();
 assert.equal(await place.inputValue(),'合成新版集合點乙');assert(await place.isEnabled());
 await button(d,'關閉編輯').click();await place.waitFor({state:'hidden'});
 await shown(heading(current(d),'提議中 · 第3版'));
 await snap('new-version-read');
});
qa('cancelled-meetup-explains-old-consent-and-does-not-confirm',980,{
 ...initial,[meetup]:[appt({...base,status:'CANCELLED'}),appt({...base,status:'CANCELLED'})],
},async({page,snap})=>{
 const d=await open(page);const section=current(d);
 await shown(heading(section,'已取消 · 第2版'));
 await shown(plain(section,'此預約已取消；先前同意已不生效，重新提議須雙方再次同意。'));
 await shown(section.getByText(/買家先前未同意.*賣家先前已同意/));
 await shown(button(d,'重新提議面交'));
 assert.equal(await button(d,'同意第2版時間與地點').count(),0);
 assert.equal(await button(d,'取消第2版預約').count(),0);
 await d.getByText('面交與隱私提醒',{exact:true}).click();
 await shown(plain(d,'僅買賣雙方可見。預約不代表付款、交易保障或自動保留商品；請優先選擇安全的公共場所。'));
 await snap('cancelled-consent-and-privacy');
});
qa('failed-meetup-read-is-not-empty-until-retry-succeeds',390,{
 ...initial,[meetup]:[appt(null),{status:503,body:{}},appt(null)],
},async({page,snap})=>{
 const d=await open(page);
 const empty='尚無面交預約，先與對方討論時間再提出邀約。';
 const error='無法更新面交預約；不代表尚無預約或已確認，請重試。';
 await shown(plain(d,error));
 assert.equal(await plain(d,empty).count(),0);
 assert(await button(d,'提出面交邀約').isDisabled());
 await snap('unknown-not-empty');
 await button(d,'只更新預約狀態').click();await shown(plain(d,empty));
 assert(await button(d,'提出面交邀約').isEnabled());
 assert.equal(await plain(d,error).count(),0);await snap('confirmed-no-appointment');
});
