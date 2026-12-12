import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4196);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-product');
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
    },{signedIn,origin,fixtureAuth,user});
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
        const items=reply.empty?[]:reply.page===2?[{...listing,id:nextId,title:'合成第二件商品',status:'RESERVED'}]:[listing];
        return route.fulfill({status:reply.status,json:reply.status===200?{seller:{id:72,name:'合成賣家',avatarUrl:null,joinedAt:ts,emailVerified:true},
          items,nextCursor:reply.more?id:null,isFollowing:false,blockedByMe:false,blockedByOther:!!reply.blocked}:{errorCode:'QA_SYNTHETIC_RESPONSE'}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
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
qa('storefront-seller-tabs',390,[{status:200}],async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(page,storeHead));
 await shown(page.getByText('驗證電子郵件不代表身分認證或交易保證。',{exact:true}));
 const items=page.getByRole('tab',{name:'販售中',exact:true}), about=page.getByRole('tab',{name:'關於',exact:true});
 assert.equal(await items.getAttribute('aria-selected'),'true');
 await shown(heading(page,title));
 assert.equal(await heading(page,title).locator('..').locator('..').getAttribute('href'),'/listings/'+id);
 await about.click();assert.equal(await about.getAttribute('aria-selected'),'true');
 await shown(heading(page,'公開資訊'));await shown(heading(page,'交易前提醒'));
 assert.equal(await heading(page,title).count(),0);await snap('about');
 await items.click();assert.equal(await items.getAttribute('aria-selected'),'true');await shown(heading(page,title));
 record.tabs=['販售中','關於','販售中'];
});
qa('storefront-more-fails-then-recovers',390,[{status:200,more:true},{status:503,page:2},{status:200,page:2}],async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(page,title));
 const more=button(page,'載入更多商品');await more.click();
 await shown(page.getByText('無法載入更多商品，已載入資料保留',{exact:true}));
 await shown(heading(page,title));assert.equal(await heading(page,'合成第二件商品').count(),0);
 await snap('page-retained');await more.click();await shown(heading(page,'合成第二件商品'));await shown(heading(page,title));
 assert.equal(await more.count(),0);
 record.checked=['existing-results-retained','explicit-retry','both-pages-visible'];
});
let release;const wait=new Promise(resolve=>{release=resolve;});
qa('storefront-initial-unavailable-reload',390,[{status:503,wait},{status:200,empty:true}],async({page,snap,record})=>{
 try {
  await page.goto(origin+path);await shown(page.getByText('正在讀取…',{exact:true}));
  assert.equal(await button(page,'重新讀取').isDisabled(),true);
 }finally{release();}
 await shown(page.getByText('賣場暫時無法讀取，請重新讀取',{exact:true}));
 await button(page,'重新讀取').click();await shown(heading(page,storeHead));
 await shown(heading(page,'目前沒有販售中的商品'));await snap('empty');
 record.checked=['loading-disabled','error-distinct-from-empty','empty-after-explicit-reload'];
});
qa('storefront-guest-login',390,[],async({page,record})=>{
 await page.goto(origin+path);await shown(heading(page,'查看賣場'));
 const link=page.locator('main').getByRole('link',{name:'登入查看賣場',exact:true});
 const dest='/login?next='+encodeURIComponent(path);
 assert.equal(await link.getAttribute('href'),dest);await link.click();await page.waitForURL(origin+dest);
 await shown(page.locator('#identifier'));assert.equal(await page.locator('#identifier').inputValue(),'');
 assert.deepEqual(record.requests,[]);record.navigation=[path,dest];
},false);
qa('storefront-invalid',390,[],async({page,record})=>{
 await page.goto(origin+'/users/invalid/storefront');
 await shown(page.getByText('賣場連結無效',{exact:true}));assert.deepEqual(record.requests,[]);
},false);
