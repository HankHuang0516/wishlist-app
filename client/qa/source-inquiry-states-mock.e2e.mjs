import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4287);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-inquiry-states');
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
const thread={id:id(4),state:'WAITING_ROUTE',context:{id:id(5),title:'合成外部來源',county:'臺南市',district:'永康區',canonicalUrl:'https://example.invalid/source'},unreadCount:101,activityAt:'2026-10-01T00:00:00.000Z'};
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({fullPage:true,path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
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
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'聊天與面交'));await shown(page.getByText(/其他商品尚無聊天/));clean(record);assertReads(record,defaults);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:90000},async()=>{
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
const emptyNotice='其他商品尚無聊天。當有買家或賣家聯繫時，對話會顯示在這裡。';
const newChat=p=>p.getByRole('button',{name:/合成新對話，與合成賣家聊天，1 則未讀/});
const leadId=thread.context.id;
const itemPath='/api/source-leads/'+leadId;
const inquiryPath=itemPath+'/inquiry';
const itemQuery='?presentation=1&photos=2&approximate=1&unlocated=1';
const inquiryQuery='?presentation=1&progress=1&relay=3&gift=1';
const direct=origin+'/chat?source='+leadId;
const title='Wishlist AI 聊聊';
const d=p=>p.getByRole('dialog',{name:title,exact:true});
const fallback=(status)=>({status,body:{},query:itemQuery});
const noRoom={status:200,body:null,query:inquiryQuery};
const benefits={status:200,body:{inquiry:{premium:false,freeWeeklyLimit:3,freeUsedThisWeek:1,freeRemaining:2,resetsAt:'2030-01-01T00:00:00.000Z',timeZone:'Asia/Taipei'},accountToken:'00000000-0000-4000-8000-000000000071',obfuscatedAccountId:'0'.repeat(64),environment:'Sandbox',availability:{apple:false,google:false,web:false}}};
const ruten={...thread,context:{...thread.context,canonicalUrl:'https://www.ruten.com.tw/item/qa-fixture',title:'合成露天來源',locationPrecision:'COUNTY_ILLUSTRATION',district:'行政區未明示',publicFacts:{priceText:'原帖標價：1,500 元'}}};
const gift={...thread,context:{id:leadId,title:'合成免費贈物',canonicalUrl:'https://www.dcard.tw/f/qa/p/0',locationPrecision:'CONTACT_FOR_LOCATION',publicFacts:{priceText:'免費贈送'}}};

const roomId=id(6);
const when='2026-10-01T00:00:00.000Z';
const question='合成原始問題：可在哪一區面交？';
const reply='合成賣家回覆：可再確認';
const asked={action:'ASK',text:question,requestId:id(7),at:when};
const seller={action:'SELLER_REPLY',text:reply,requestId:id(8),at:when};
const consent={action:'CONSENT',requestId:id(9),at:when};
const cancelled={action:'CANCEL',requestId:id(10),at:when};
const room=(state,events,extra={})=>({status:200,query:inquiryQuery,body:{
 id:roomId,leadId,state,events,available:true,transferHash:'0'.repeat(64),
 routeVerified:false,delivered:false,delivery:null,checkoutEnabled:false,orderCreated:false,...extra,
}});
const readPath='/api/notifications/source-read/'+roomId;
const readState=(replySequence,lastReadReplySequence)=>({status:200,body:{id:roomId,replySequence,lastReadReplySequence}});
const readUnavailable={status:503,body:{}};
const fixtures=(rooms,readReplies,source,quota=[benefits,benefits])=>({
 [inbox]:[ok()],[sources]:[ok([source])],[itemPath]:[fallback(404)],[inquiryPath]:rooms,
 [readPath]:readReplies,'/api/payment/benefits':quota,
});
const readControl='將已載入的原賣家回覆標記已讀';
const questionBox=p=>p.getByRole('textbox',{name:'詢問內容',exact:true});

const source=(title,canonicalUrl)=>({...ruten,context:{...ruten.context,title,canonicalUrl}});
const threads=source('合成 Threads 商品','https://www.threads.com/@qa-fixture/post/qa-case');
const dcard=source('合成 Dcard 商品','https://www.dcard.tw/f/qa/p/0');
const reopened={action:'REOPEN',text:'合成重新發問內容',requestId:id(11),at:when};
const revised={action:'REVISE',text:'合成最後一次詢問',requestId:id(12),at:when};

qa('waiting-route-corrects-local-draft-without-forwarding',390,fixtures([
 room('WAITING_ROUTE',[asked,cancelled,reopened,revised]),
],[readState(0,0)],threads),async({page,snap})=>{
 await page.goto(direct);
 const panel=d(page);
 await shown(panel.getByText(/我們的 Threads 帳號在原串文底下公開回覆.*不會下訂或付款/));
 await shown(panel.getByText('再次發問：'+reopened.text,{exact:false}));
 await shown(panel.getByText('更正詢問：'+revised.text,{exact:false}));
 await shown(panel.getByText(/^已接至 Wishlist AI 收件；.*尚未送給賣家/));
 assert.equal(await questionBox(panel).count(),0);
 await button(panel,'更正詢問').click();
 await shown(plain(panel,'修改後送出才會取代尚未轉交的問題；原詢問紀錄會保留。'));
 assert.equal(await questionBox(panel).inputValue(),revised.text);
 await shown(button(panel,'送出更正並重新委託'));
 await questionBox(panel).fill('不送出的合成更正');
 await snap('correct-draft');
 await button(panel,'取消編輯').click();
 await questionBox(panel).waitFor({state:'hidden'});
 await shown(panel.getByText(revised.text,{exact:false}));
});
qa('unavailable-source-keeps-original-inquiry-and-hides-editor',980,fixtures([
 room('WAITING_ROUTE',[asked],{available:false}),
],[readState(0,0)],dcard),async({page,snap})=>{
 await page.goto(direct);
 const panel=d(page);
 await shown(plain(panel,'來源商品已失效或變更，後續代問已停止；保留原詢問供核查。'));
 await shown(panel.getByText(/我們的 Dcard 帳號在原文公開留言.*不會下訂或付款/));
 await shown(panel.getByText(question,{exact:false}));
 assert.equal(await button(panel,'更正詢問').count(),0);
 assert.equal(await questionBox(panel).count(),0);
 assert.equal(await button(panel,'送出並委託聯絡賣家').count(),0);
 await snap('historical-inquiry');
});
const giftRoom=(status,entrants,drawnAt=null)=>room('WAITING_ROUTE',[asked],{giftRound:{status,entrants,drawnAt}});
qa('gift-draw-results-update-by-reading-without-spending-quota',390,fixtures([
 giftRoom('QUEUED',3),giftRoom('WON',3,when),giftRoom('NOT_DRAWN',3,when),giftRoom('QUEUED_AFTER_DRAW',3,when),
],[readState(0,0)],gift,[]),async({page,snap,record})=>{
 await page.goto(direct);
 const panel=d(page);
 const outcome=(text)=>panel.getByRole('status').filter({hasText:text});
 const refresh=button(panel,'更新');
 const queued='已排隊，贈送者答應給之後會抽籤（共 3 人）。';
 const won='你抽中了！請看贈送者的回覆，盡快聯絡取件。';
 const lost='這次沒抽中（共 3 人排隊）。';
 const later='已有人排隊，這次沒有幫你代問。';
 await shown(outcome(queued));await snap('queued');
 for(const [before,status,tag] of [[queued,won,'won'],[won,lost,'not-drawn'],[lost,later,'after-draw']]){
   await refresh.click();await shown(outcome(status));
   assert.equal(await outcome(before).count(),0);await snap(tag);
 }
 assert.equal(record.requests.filter(r=>r.path==='/api/payment/benefits').length,0);
});
