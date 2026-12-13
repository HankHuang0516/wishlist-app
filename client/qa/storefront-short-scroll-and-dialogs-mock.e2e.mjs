import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4549);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'storefront-short-scroll-and-dialogs');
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
    const context=await browser.newContext({viewport:{width,height:600},locale:'zh-TW'});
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
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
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
        if(reply.optional)entry.optional=true;
        entry.status=reply.status;if(reply.wait)await reply.wait;
        const items=reply.empty?[]:reply.page===2?[{...listing,id:nextId,title:'合成第二件商品',status:'RESERVED'}]:[listing];
        return route.fulfill({status:reply.status,json:reply.status===200?{seller:{id:72,name:'合成賣家',avatarUrl:null,joinedAt:ts,emailVerified:true},
          items,nextCursor:reply.more?id:null,isFollowing:false,blockedByMe:false,blockedByOther:!!reply.blocked,...reply.payload}:{errorCode:'QA_SYNTHETIC_RESPONSE'}});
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
      if(responses.some(r=>r.optional)){
        assert(statuses(record).length===2 || statuses(record).length===3);
        assert(statuses(record).every(r=>r===200));
      }else assert.deepEqual(statuses(record),responses.map(r=>typeof r==='number'?r:r.status));
      clean(record);
      record.result=record.reloadObservation?'OBSERVATION':'PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const storeHead='合成賣家的賣場';
const plain=(p,t)=>p.getByText(t,{exact:true});
const tabs=p=>p.getByRole('tablist',{name:'賣場內容',exact:true});
const items=p=>tabs(p).getByRole('tab',{name:'販售中',exact:true});
const about=p=>tabs(p).getByRole('tab',{name:'關於',exact:true});
const more=p=>button(p,'載入更多商品');
const reload=p=>button(p,'重新讀取');
const cards=p=>p.getByRole('tabpanel').locator('a[href^="/listings/"]');
const storeCalls=r=>r.requests.filter(x=>x.path==='/api/users/72/storefront');
const scrollTo=async locator=>{
 const result=await locator.evaluate(el=>{
   const before=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
   return {before,after:scrollY,hit:hit!==null&&el.contains(hit)};
 });
 assert(result.hit,'center of control is reachable');
 return result;
};
function hold(){let release;const wait=new Promise(r=>{release=r;});return {wait,release};}
const pageWait=hold(), reloadWait=hold(), repeatedWait=hold();

qa('scrolling-and-switching-tabs-while-next-page-is-pending',390,[
 {status:200,more:true},{status:200,page:2,wait:pageWait.wait},
],async({page,snap,record})=>{
 try{
  await page.goto(origin+path);await shown(heading(page,title));
  await page.evaluate(()=>window.scrollTo(0,0));
  const pagerPosition=await scrollTo(more(page));
  assert(pagerPosition.after>pagerPosition.before);
  await more(page).dblclick();
  await shown(page.getByRole('status').filter({hasText:'正在讀取…'}));
  assert.equal(await reload(page).isDisabled(),true);
  await reload(page).evaluate(el=>el.click());
  assert.equal(storeCalls(record).length,2);
  const tabPosition=await scrollTo(about(page));
  assert(tabPosition.after<tabPosition.before);
  await about(page).dblclick();
  await shown(page.getByRole('tabpanel',{name:'關於'}));
  assert.equal(await about(page).getAttribute('aria-selected'),'true');
  assert.equal(await page.getByRole('tabpanel').count(),1);
  assert.equal(await heading(page,'合成第二件商品').count(),0);
  assert.deepEqual(storeCalls(record).map(r=>r.query),[{}, {cursor:id}]);
  await snap('about-while-next-page-pending');
  await items(page).click();
  await shown(heading(page,title));
  assert.equal(await more(page).isDisabled(),true);
  pageWait.release();
  await shown(heading(page,'合成第二件商品'));
  assert.equal(await cards(page).count(),2);
  await snap('both-pages-after-switching-back');
 } finally {pageWait.release();}
});

qa('short-storefront-report-and-block-dialogs-open-once-and-cancel',390,[{status:200}],async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(page,title));
 await about(page).click();
 const panel=page.getByRole('tabpanel',{name:'關於'});
 for(const [name,dialogName,file] of [
   ['檢舉此賣家','意見回饋','single-report-draft'],
   ['封鎖此用戶','確認封鎖設定','single-block-prompt'],
 ]){
   await page.evaluate(()=>window.scrollTo(0,0));
   const opener=button(panel,name);
   const scroll=await scrollTo(opener);assert(scroll.after>scroll.before);
   const current=page.url();
   await opener.dblclick();
   const dlg=page.getByRole('dialog',{name:dialogName,exact:true});
   await shown(dlg);
   assert.equal(await page.getByRole('dialog').count(),1);
   if(name==='檢舉此賣家'){
     const draft=dlg.getByRole('textbox',{name:'問題與回饋內容',exact:true});
     await page.waitForFunction(()=>{const t=document.getElementById('feedback-content');return t&&!t.disabled;});
     assert.match(await draft.inputValue(),/^賣家檢舉：72/);
     assert.equal(await dlg.getByText(/收件編號/).count(),0);
   }else await shown(button(dlg,'確認變更'));
   await snap(file);
   await page.keyboard.press('Escape');
   await dlg.waitFor({state:'hidden'});
   assert.equal(await page.getByRole('dialog').count(),0);
   assert.equal(page.url(),current);
   assert.equal(await about(page).getAttribute('aria-selected'),'true');
   await shown(button(panel,name));
 }
 assert.equal(storeCalls(record).length,1);
});

qa('scrolled-single-reload-keeps-old-data-until-new-read',980,[
 {status:200},{status:200,wait:reloadWait.wait,payload:{items:[{...listing,title:'合成重讀後的新卡'}]}},
],async({page,snap,record})=>{
 try{
  await page.goto(origin+path);await shown(heading(page,title));
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  const where=await scrollTo(reload(page));
  assert(where.after<where.before);
  await reload(page).click();
  await shown(page.getByRole('status').filter({hasText:'正在讀取…'}));
  assert.equal(await reload(page).isDisabled(),true);
  await shown(heading(page,title));
  assert.deepEqual(storeCalls(record).map(r=>r.query),[{},{}]);
  reloadWait.release();
  const newCard=cards(page).filter({has:heading(page,'合成重讀後的新卡')});
  await shown(newCard);
  await shown(newCard.getByRole('img',{name:'合成重讀後的新卡',exact:true}));
  assert.equal(await heading(page,title).count(),0);
  await snap('new-card-after-single-read');
 } finally {reloadWait.release();}
});

qa('rapid-reload-observation',980,[
 {status:200},{status:200,wait:repeatedWait.wait,payload:{items:[{...listing,title:'第一次重讀'}]}},
 {status:200,wait:repeatedWait.wait,optional:true,payload:{items:[{...listing,title:'第二次重讀'}]}},
],async({page,snap,record})=>{
 try{
  await page.goto(origin+path);await shown(heading(page,title));
  await reload(page).dblclick();
  await shown(page.getByRole('status').filter({hasText:'正在讀取…'}));
  // Let both click handlers and their effects run while the fixture cannot finish.
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const reads=storeCalls(record).length-1;
  record.reloadObservation={readsAfterDoubleClick:reads};
  assert(reads===1||reads===2);
  await shown(heading(page,title));
  await snap('double-click-while-response-held');
  repeatedWait.release();
  await shown(heading(page,reads===2?'第二次重讀':'第一次重讀'));
 } finally {repeatedWait.release();}
});
