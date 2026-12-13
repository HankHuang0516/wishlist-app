import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4302);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'chat-photo-preview');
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
        if(reply.binary)return route.fulfill({status:reply.status,contentType:'image/webp',body:reply.binary});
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

const image=Buffer.from('UklGRjwAAABXRUJQVlA4IDAAAADQAgCdASoUABQAPm00lUekIyIhKAgAgA2JZQAAPaOgAP7l+L//5sD/28/8EeWgAAA=','base64');
const sha='74c42262d2b3d571d87362579249f5e0613ad7fa07f295ad5aa2d05653a56cbe';
const photoMsg={...early,text:'[商品照片]',photoHash:sha,photoWidth:20,photoHeight:20,photoByteSize:image.length};
const photoPath=messages+'/'+photoMsg.id+'/photo';
const gallery=p=>p.getByRole('dialog',{name:'商品照片',exact:true});
let release;
const imageGate=new Promise(r=>{release=r;});
qa('archived-photo-loads-privately-and-can-enlarge-without-reread',390,{
 ...defaults,[messages]:[pageReply([photoMsg,latest])],[photoPath]:[{status:200,binary:image,gate:imageGate}],
},async({page,record,snap})=>{
 await page.goto(origin+path);
 try {
   await shown(plain(history(page),'照片載入中…'));await snap('loading');
 } finally {release();}
 const open=button(history(page),'放大商品照片');await shown(open);
 const picture=open.getByRole('img',{name:'對話中的商品實拍',exact:true});await shown(picture);
 assert.equal(await plain(history(page),'[商品照片]').count(),0);
 await open.click();
 const d=gallery(page);
 const enlarged=d.getByRole('img',{name:'商品照片放大檢視',exact:true});
 await shown(enlarged);assert.equal(await enlarged.getAttribute('src'),await picture.getAttribute('src'));
 await snap('enlarged');
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
 assert(await open.evaluate(e=>e===document.activeElement));
 assert.equal(record.requests.filter(r=>r.path===photoPath).length,1);
});
qa('private-photo-unavailable-does-not-hide-chat-history',980,{
 ...defaults,[messages]:[pageReply([photoMsg,latest])],[photoPath]:[{status:503,body:{}}],
},async({page,snap})=>{
 await page.goto(origin+path);
 await shown(plain(history(page),'照片暫時無法讀取'));
 await shown(plain(history(page),latest.text));
 assert.equal(await button(history(page),'放大商品照片').count(),0);
 assert(await button(page,'補傳商品照片').isDisabled());
 await snap('photo-unavailable-history-retained');
});
const openRoom={...basic,id:archived.id,lastReadSequence:2,lastMessageSequence:2,unreadCount:0};
qa('compose-photo-preview-removes-local-image-without-sending',390,{
 ...defaults,[room]:[ok(openRoom)],[room+'/meetup']:[ok({appointment:null})],
},async({page,snap,record})=>{
 await page.goto(origin+path);
 const attach=button(page,'補傳商品照片');await shown(attach);await attach.click();
 const d=page.getByRole('dialog',{name:'傳送商品照片',exact:true});await shown(d);
 const picker=d.getByLabel('選擇商品照片',{exact:true});
 const send=button(d,'傳送照片');assert(await send.isDisabled());
 await shown(plain(d,'每次1張・壓縮後最多5MB・移除定位資訊。照片不會公開展示。'));
 await shown(d.getByText(/請勿傳送證件、付款資料或住家地址/));
 await picker.setInputFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('QA synthetic')});
 await shown(plain(page,'請選擇20MB以內JPEG、PNG或WebP照片'));
 assert(await send.isDisabled());
 await picker.setInputFiles({name:'synthetic.webp',mimeType:'image/webp',buffer:image});
 const preview=d.getByRole('img',{name:'待傳送照片預覽',exact:true});await shown(preview);
 assert((await preview.getAttribute('src')).startsWith('blob:'+origin+'/'));
 const caption=d.getByRole('textbox',{name:'補充說明（選填）',exact:true});await caption.fill('QA 只在本機的預覽');
 await shown(send);assert(await send.isEnabled());await snap('local-preview');
 await button(d,'移除照片').click();await preview.waitFor({state:'hidden'});assert(await send.isDisabled());
 await button(d,'返回聊天').click();await d.waitFor({state:'hidden'});
 assert.deepEqual(record.requests.filter(r=>r.method!=='GET'),[]);
});
