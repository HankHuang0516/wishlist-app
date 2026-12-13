import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4526);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-relay-channel-and-rejection');
const path='/chat';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const inbox='/api/chat/conversations', sources='/api/source-leads/inquiries/mine';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const basic={id:id(1),listingId:id(2),buyerUserId:71,sellerUserId:72,archived:false,lastMessageSequence:2,lastReadSequence:1,unreadCount:1,
 blocked:false,blockedByMe:false,blockedByOther:false,listingAvailable:true,lastMessageAt:'2026-10-01T00:00:00.000Z',lastMessageText:'合成訊息摘要',
 buyer:{id:71,name:'合成買家'},seller:{id:72,name:'合成賣家'},
 listing:{id:id(2),title:'合成新對話',status:'ACTIVE',expiresAt:null,price:59,currency:'TWD',thumbnailUrl:null}};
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

const roomId=id(6);
const when='2026-10-01T00:00:00.000Z';
const question='合成原始問題：可在哪一區面交？';
const asked={action:'ASK',text:question,requestId:id(7),at:when};
const room=(state,events,extra={})=>({status:200,query:inquiryQuery,body:{
 id:roomId,leadId,state,events,available:true,transferHash:'0'.repeat(64),
 routeVerified:false,delivered:false,delivery:null,checkoutEnabled:false,orderCreated:false,...extra,
}});
const readPath='/api/notifications/source-read/'+roomId;
const readState=(replySequence,lastReadReplySequence)=>({status:200,body:{id:roomId,replySequence,lastReadReplySequence}});
const fixtures=(rooms,readReplies,source,quota=[benefits,benefits])=>({
 [inbox]:[ok()],[sources]:[ok([source])],[itemPath]:[fallback(404)],[inquiryPath]:rooms,
 [readPath]:readReplies,'/api/payment/benefits':quota,
});
const questionBox=p=>p.getByRole('textbox',{name:'詢問內容',exact:true});

const source=(title,canonicalUrl)=>({...ruten,context:{...ruten.context,title,canonicalUrl}});

const facebookUrl='https://www.facebook.com/groups/999999999/posts/999999998';
const facebook=source('合成 Facebook 待核對商品',facebookUrl);
const rejected=room('DELIVERY_REQUIRES_REVIEW',[asked],{
 transferIssue:{code:'FACEBOOK_COMMENT_REJECTED',checkedAt:when,originalPostUrl:facebookUrl}
});
const showOriginal=async(panel,label,url)=>{
 const link=panel.getByRole('link',{name:label,exact:true});
 await shown(link);
 assert.equal(await link.getAttribute('href'),url);
 assert.equal(await link.getAttribute('target'),'_blank');
 assert.match(await link.getAttribute('rel'),/noreferrer/);
 return link;
};
async function snapAt(target,snap,tag){
 await target.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await snap(tag);
}
qa('facebook-comment-rejected-keeps-original-history-and-self-ask-separate',390,
 fixtures([rejected],[readState(0,0)],facebook),async({page,snap})=>{
  await page.goto(direct);
  const panel=d(page);
  const notice=plain(panel,'這次代問留言未能通過 Facebook 發布，尚未成功送達賣家；不代表賣家已收到或同意價格。');
  await shown(notice);
  await shown(plain(panel,'你可以開啟這件商品的 Facebook 原始貼文，自行向賣家詢問。商品狀態與交易條件仍待確認；不會自動替你傳訊。'));
  await shown(panel.getByText(/詢問編號：.*DELIVERY_REQUIRES_REVIEW.*尚未送給賣家/));
  assert.equal(await questionBox(panel).count(),0);
  assert.equal(await button(panel,'送出並委託聯絡賣家').count(),0);
  await shown(panel.getByText(question,{exact:false}));
  const link=await showOriginal(panel,'前往 Facebook 原文自行詢問',facebookUrl);
  assert.match(await link.getAttribute('rel'),/noopener/);
  await snapAt(link,snap,'not-delivered-no-send');
});

for(const [name,width,item,fragment] of [
 ['carousell',980,source('合成旋轉拍賣商品','https://tw.carousell.com/p/qa-case'),'我們的旋轉拍賣帳號用平台聊聊私訊賣家'],
 ['shopee',390,source('合成蝦皮商品','https://shopee.tw/product/999999/888888'),'我們的蝦皮帳號用平台聊聊私訊賣家'],
 ['other-source',980,source('合成其他來源商品','https://example.invalid/catalog/qa-case'),'我們在商品來源平台的帳號聯絡賣家'],
]){
 qa(name+'-relay-caption-matches-platform-without-forwarding',width,
 fixtures([noRoom],[],item,[benefits]),async({page,snap})=>{
  await page.goto(direct);
  const panel=d(page);
  const caption=panel.getByText(new RegExp(fragment+'.*不含你的帳號資料.*不會下訂或付款'));
  await shown(caption);
  assert.equal(await panel.getByText(/由我們的 Facebook 粉絲專頁在原貼文公開留言/).count(),0);
  await shown(plain(panel,'概略位置，非取貨點；實際所在地與取貨方式仍待原賣家確認。'));
  await showOriginal(panel,'查看原始來源',item.context.canonicalUrl);
  await shown(panel.getByText(/商品ID：.*外部來源/));
  await shown(plain(panel,'原賣家收訊路由待核實；貼文連結不能直接當作私訊收件人。'));
  const draftButton=button(panel,'我想購買，先代問現貨與條件');
  await draftButton.click();
  assert.equal(await questionBox(panel).inputValue(),'我有購買意願。請先確認是否仍在售、價格與數量、實際所在地、取貨方式及交易條件。');
  await snapAt(caption,snap,'platform-and-local-draft');
 });
}
