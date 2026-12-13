import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4283);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-chat-read-context');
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
qa('saved-source-context-survives-current-item-404',390,{
 [inbox]:[ok()],[sources]:[ok([ruten])],[itemPath]:[fallback(404)],[inquiryPath]:[noRoom],'/api/payment/benefits':[benefits],
},async({page,snap})=>{
 await page.goto(direct);
 const panel=d(page);await shown(panel);
 await shown(plain(panel,ruten.context.title));
 await shown(plain(panel,'原帖標價：1,500 元'));
 await shown(plain(panel,'概略位置，非取貨點；實際所在地與取貨方式仍待原賣家確認。'));
 await shown(panel.getByText(/我們的露天帳號在商品「問與答」公開提問.*不會下訂或付款/));
 await shown(plain(panel,'原賣家收訊路由待核實；貼文連結不能直接當作私訊收件人。'));
 const original=panel.getByRole('link',{name:'查看原始來源',exact:true});
 assert.equal(await original.getAttribute('href'),ruten.context.canonicalUrl);
 assert.equal(await original.getAttribute('rel'),'noreferrer');
 await shown(plain(panel,'本週免費代問剩 2／3 次'));
 const send=button(panel,'送出並委託聯絡賣家');
 await shown(send);assert(await send.isDisabled());
 await shown(button(panel,'讀取已存詢問'));
 assert.equal(await panel.getByRole('textbox',{name:'詢問內容',exact:true}).inputValue(),'');
 await snap('saved-source');
});
qa('saved-gift-context-uses-gift-disclosure-without-quota-read',980,{
 [inbox]:[ok()],[sources]:[ok([gift])],[itemPath]:[fallback(503)],[inquiryPath]:[noRoom],
},async({page,snap,record})=>{
 await page.goto(direct);
 const panel=d(page);await shown(plain(panel,gift.context.title));
 await shown(plain(panel,'未提供地區；面交地點需聯絡賣家後才知道，寄送不受影響。'));
 await shown(panel.getByText(/贈物由 Wishlist 用統一的文字向贈送者表示想索取，不附你寫的文字/));
 await shown(plain(panel,'贈物代問不限次數，也不用代問額度。'));
 await shown(button(panel,'讀取已存詢問'));
 assert(await button(panel,'送出並委託聯絡賣家').isDisabled());
 assert.equal(record.requests.filter(r=>r.path==='/api/payment/benefits').length,0);
 await snap('gift-no-quota');
});
qa('no-saved-context-retries-without-creating-inquiry',390,{
 [inbox]:[ok()],[sources]:[ok(),ok()],[itemPath]:[fallback(404),fallback(404)],
},async({page,snap,record})=>{
 await page.goto(direct);
 const failure='來源對話暫時無法讀取；原內容保留，請重試讀取來源對話。';
 await shown(page.getByRole('alert').filter({hasText:failure}));
 assert.equal(await d(page).count(),0);
 await button(page,'重試讀取來源對話').click();
 await shown(page.getByRole('alert').filter({hasText:failure}));
 assert.equal(await d(page).count(),0);
 assert.equal(record.requests.filter(r=>r.path===inquiryPath).length,0);
 await snap('no-saved-context');
});
