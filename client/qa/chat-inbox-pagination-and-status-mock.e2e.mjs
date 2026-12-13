import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4432);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'chat-inbox-pagination-and-status');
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
const emptyNotice='其他商品尚無聊天。當有買家或賣家聯繫時，對話會顯示在這裡。';
const newChat=p=>p.getByRole('button',{name:/合成新對話，與合成賣家聊天，1 則未讀/});
const resultFor=(record,route)=>record.requests.filter(r=>r.path===route);
const sourceButton=(p,title)=>p.getByRole('button',{name:new RegExp(title)});
const namedRoom=(p,title)=>p.getByRole('button',{name:new RegExp('^'+title+'，')});
function room(n,title,extra={},listingExtra={}){
 const listingId=id(n+100);
 return {...basic,id:id(n),listingId,unreadCount:0,lastReadSequence:2,...extra,
   listing:{...basic.listing,id:listingId,title,...listingExtra}};
}
let releaseRoom;
const holdRoom=new Promise(resolve=>{releaseRoom=resolve;});
const nextRoom='?limit=25&cursor='+basic.id;
qa('failed-ordinary-next-page-preserves-first-page-and-retries-same-cursor',390,{
 [inbox]:[ok([basic],basic.id),{status:503,query:nextRoom,gate:holdRoom,body:{}},ok([archived],null,nextRoom)],
 [sources]:[ok([thread])],
},async({page,snap,record})=>{
 const more=button(page,'載入較早的聊天');
 try{
   await page.goto(origin+path);await shown(newChat(page));await shown(more);
   // Dispatch two activations in the same turn to verify the synchronous gate.
   await more.evaluate(el=>{el.click();el.click();});
   await shown(page.getByRole('status').filter({hasText:'正在更新聊天…'}));
   assert.equal(await more.isDisabled(),true);
   assert.equal(await button(page,'重新載入收件匣').isDisabled(),true);
   await shown(newChat(page));
   await shown(sourceButton(page,thread.context.title));
   assert.equal(resultFor(record,inbox).length,2);
   await more.scrollIntoViewIfNeeded();await snap('next-page-waiting');
 }finally{releaseRoom();}
 await shown(page.getByRole('alert').filter({hasText:'暫時無法載入聊天；不代表沒有對話，請重試。'}));
 assert.equal(await more.isEnabled(),true);
 assert.equal(await plain(page,emptyNotice).count(),0);
 await shown(newChat(page));
 await more.click();await shown(plain(page,'已封存 · 僅供查看'));await shown(newChat(page));
 assert.equal(await more.count(),0);
 assert.deepEqual(resultFor(record,inbox).map(r=>r.query.cursor??null),[null,basic.id,basic.id]);
 assert.equal(resultFor(record,sources).length,1);
});
const fresh={...thread,id:id(14),context:{...thread.context,id:id(15),title:'合成新來源頁一'},unreadCount:0};
const freshTwo={...fresh,id:id(24),context:{...fresh.context,id:id(25),title:'合成新來源頁二'}};
const sourceNext='?cursor='+fresh.id;
let releaseSource;
const holdSource=new Promise(resolve=>{releaseSource=resolve;});
qa('source-refresh-commits-only-the-complete-read',980,{
 [inbox]:[ok([basic])],
 [sources]:[ok([thread]),ok([fresh],fresh.id),{status:503,query:sourceNext,gate:holdSource,body:{}},ok([fresh],fresh.id),ok([freshTwo],null,sourceNext)],
},async({page,snap,record})=>{
 const refresh=button(page,'重新讀取來源對話');
 try{
   await page.goto(origin+path);await shown(sourceButton(page,thread.context.title));await shown(newChat(page));
   await refresh.click();await shown(page.getByRole('status').filter({hasText:'正在讀取來源對話…'}));
   assert.equal(await refresh.isDisabled(),true);
   await shown(sourceButton(page,thread.context.title));
   assert.equal(await sourceButton(page,fresh.context.title).count(),0);
   assert.equal(await sourceButton(page,freshTwo.context.title).count(),0);
 }finally{releaseSource();}
 await shown(page.getByRole('alert').filter({hasText:'來源對話暫時無法讀取；原內容保留，請重試讀取來源對話。'}));
 await shown(sourceButton(page,thread.context.title));
 assert.equal(await sourceButton(page,fresh.context.title).count(),0);
 await snap('source-page-two-failed-keeps-old');
 await button(page,'重試讀取來源對話').click();
 const a=sourceButton(page,fresh.context.title),b=sourceButton(page,freshTwo.context.title);
 await shown(a);await shown(b);await shown(newChat(page));
 assert.equal(await sourceButton(page,thread.context.title).count(),0);
 await shown(a.getByText(/2026.*08:00.*台灣時間/));
 assert.equal(resultFor(record,inbox).length,1);
 assert.deepEqual(resultFor(record,sources).map(r=>r.query.cursor??null),[null,null,fresh.id,null,fresh.id]);
 await snap('source-pages-complete');
});
const blocked=room(31,'合成已封鎖商品',{blocked:true,blockedByMe:true,lastMessageText:'合成摘要不顯示甲'});
const ended=room(32,'合成停止刊登商品',{listingAvailable:false,lastMessageText:'合成摘要不顯示乙'},{status:'REMOVED'});
const idle=room(33,'合成尚未留言商品',{lastMessageText:null,lastReadSequence:1,unreadCount:1,seller:{id:72,name:null}});
const removed={...archived,id:id(34),sellerUserId:null,seller:null};
qa('inbox-status-and-accessible-labels-distinguish-history-from-new-chat',980,{
 [inbox]:[ok([blocked,ended,idle,removed])],[sources]:[ok()],
},async({page,snap})=>{
 await page.goto(origin+path);
 const x=namedRoom(page,blocked.listing.title),y=namedRoom(page,ended.listing.title),z=namedRoom(page,idle.listing.title);
 await shown(plain(x,'已封鎖 · 歷史仍可查看'));
 await shown(plain(y,'商品已停止刊登 · 歷史仍可查看'));
 await shown(plain(z,'開始討論這件商品'));
 assert.equal(await page.getByText(/合成摘要不顯示/).count(),0);
 await shown(button(page,'合成尚未留言商品，與商品聯絡人聊天，1 則未讀'));
 const archivedCard=page.getByRole('button').filter({has:plain(page,'已封存 · 僅供查看')});
 await shown(archivedCard.getByText(/與 已移除的帳號/));
 const explore=page.getByRole('link',{name:'探索商品',exact:true});await shown(explore);
 assert.equal(await explore.getAttribute('href'),'/explore');
 await explore.focus();assert.equal(await explore.evaluate(e=>document.activeElement===e),true);
 await snap('inbox-status-labels');
});
