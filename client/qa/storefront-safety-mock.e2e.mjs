import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4275);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'storefront-safety');
const ts = '2026-12-12T00:00:00Z';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const path='/users/72/storefront', title='合成賣場檯燈';
const nextId='4ddddddd-dddd-4ddd-8ddd-dddddddddddd';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const photos=['4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','4ccccccc-cccc-4ccc-8ccc-cccccccccccc'];
const listing={id,title,version:3,description:'本機合成刊登內容',brand:'合成品牌',category:'books',condition:'USED',price:'590',currency:'TWD',status:'ACTIVE',negotiable:false,expiresAt:'2100-01-01T00:00:00Z',owner:{id:72,name:'合成賣家'},location:{county:'臺北市',district:'中山區',publicLatitude:25.05,publicLongitude:121.51,precisionMeters:2200},deliveryMethods:['MEETUP'],media:photos.map((o,i)=>({id:o,imageUrl:origin+'/api/listing-media/'+o+'/image',thumbnailUrl:origin+'/api/listing-media/'+o+'/thumbnail',...(i?{capturePurpose:'AI_MARKETING'}:{})}))};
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
async function setupCase(name,width,responses=[200],signedIn=true) {
    const viewer=responses[0]?.self?{...user,id:72,phoneNumber:'account:72'}:user;
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user:viewer});
    let attempts=0;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      const photo=photos.findIndex(id=>path==='/api/listing-media/'+id+'/image'||path==='/api/listing-media/'+id+'/thumbnail');
      if (photo!==-1 && !u.search) return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="'+(photo?'#B6682D':'#317993')+'"/></svg>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path==='/api/users/72/storefront' && headers.authorization==='Bearer '+fixtureAuth) {
        const reply=responses[attempts++];
        const cursor=u.searchParams.get('cursor');
        if (!reply || (reply.page===2 ? cursor!==id : !!u.search)) {
          record.unexpected.push('unexpected storefront page');return route.abort();
        }
        entry.status=reply.status;if(reply.wait)await reply.wait;
        const items=reply.empty?[]:reply.page===2?[{...listing,id:nextId,title:'合成第二件商品',status:'RESERVED'}]:[reply.details?{...listing,price:'1590',status:'RESERVED'}:listing];
        return route.fulfill({status:reply.status,json:reply.status===200?{seller:{id:72,name:'合成賣家',avatarUrl:null,joinedAt:ts,emailVerified:!reply.unverified},
          items,nextCursor:reply.more?id:null,isFollowing:false,blockedByMe:false,blockedByOther:!!reply.blocked}:{errorCode:'QA_SYNTHETIC_RESPONSE'}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:viewer});
      }
      if (path==='/api/product-interest' && u.searchParams.has('keys') && u.searchParams.get('keys').split(',').every(x=>x==='listing:'+id||x==='listing:'+nextId)) {
        entry.status=200;return route.fulfill({json:{capturedAt:ts,windowDays:7,items:[]}});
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
const statuses=r=>r.requests.filter(x=>x.path==='/api/users/72/storefront').map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===429||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,[{status:200}]);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'合成賣家的賣場'));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.map(r=>typeof r==='number'?r:r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const storeHead='合成賣家的賣場';
const exact=(p,text)=>p.getByText(text,{exact:true});
const about=page=>page.getByRole('tab',{name:'關於',exact:true});
const dialog=(p,name)=>p.getByRole('dialog',{name,exact:true});
qa('blocked-storefront-retains-public-details-and-disables-follow',390,[{status:200,details:true,blocked:true,unverified:true}],async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'合成賣家的賣場'));
 await shown(exact(page,'電子郵件尚未驗證'));
 await shown(exact(page,'雙方之間已封鎖，無法開始新聊天或傳送訊息。'));
 assert(await button(page,'追蹤').isDisabled());
 const link=page.getByRole('link').filter({has:heading(page,title)});
 await shown(link);
 assert.equal(await link.getAttribute('href'),'/listings/'+id);
 for(const t of ['已保留','NT$1,590','臺北市 中山區'])await shown(exact(link,t));
 await snap('public-item');
 await about(page).click();
 const pane=page.getByRole('tabpanel',{name:'關於'});
 await shown(exact(pane,'電子郵件：尚未驗證'));
 await shown(exact(pane,'尚未提供交易評價功能。'));
});
qa('seller-report-and-block-prompt-dismiss-without-saving',390,[{status:200}],async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'合成賣家的賣場'));
 await about(page).click();
 const report=button(page,'檢舉此賣家');
 await report.click();const r=dialog(page,'意見回饋');await shown(r);
 const body=r.getByRole('textbox',{name:'問題與回饋內容',exact:true});
 await page.waitForFunction(()=>{const t=document.getElementById('feedback-content');return t&&!t.disabled;});
 assert.equal(await body.inputValue(),'賣家檢舉：72\n請描述具體問題，勿填入付款或證件資料：');
 await snap('report-not-sent');await page.keyboard.press('Escape');await r.waitFor({state:'hidden'});
 assert(await report.evaluate(x=>x===document.activeElement));
 const block=button(page,'封鎖此用戶');
 await block.click();const d=dialog(page,'確認封鎖設定');
 await shown(exact(d,'封鎖會停止雙方的新聊天與新訊息，既有歷史仍可查閱。'));
 await shown(button(d,'確認變更'));await snap('block-not-confirmed');
 await button(d,'關閉').click();await d.waitFor({state:'hidden'});
 assert(await block.evaluate(x=>x===document.activeElement));
 assert(await button(page,'追蹤').isEnabled());
});
qa('own-storefront-hides-actions-about-self',980,[{status:200,self:true}],async({page,snap})=>{
 await page.goto(origin+path);await shown(heading(page,'合成賣家的賣場'));
 for(const t of ['追蹤','取消追蹤'])assert.equal(await button(page,t).count(),0);
 await about(page).click();
 const pane=page.getByRole('tabpanel',{name:'關於'});
 await shown(heading(pane,'公開資訊'));
 await shown(exact(pane,'電子郵件：已驗證'));
 for(const t of ['檢舉此賣家','封鎖此用戶','解除封鎖'])assert.equal(await button(pane,t).count(),0);
 await snap('own-about');
});
