import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4552);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-listing-short-actions');
const ts = '2026-12-12T00:00:00Z';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const path='/listings/'+id, title='QA Reading Lamp';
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
async function setupCase(name,width,responses=[200]) {
    const context=await browser.newContext({viewport:{width,height:510},locale:'zh-TW'});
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
    await context.addInitScript(()=>{
      if(window===window.top){
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale','zh-TW');
        window.qaShareCalls=[];
        Object.defineProperty(navigator,'share',{value:async data=>{
          window.qaShareCalls.push(data);
          throw new DOMException('Mock picker canceled','AbortError');
        }});
        Object.defineProperty(navigator,'clipboard',{value:{writeText(){throw new Error('Clipboard is out of scope');}}});

      }
    });
    let attempts=0;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      const photo=photos.findIndex(id=>path==='/api/listing-media/'+id+'/image'||path==='/api/listing-media/'+id+'/thumbnail');
      if (photo!==-1 && !u.search) return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="'+(photo?'#B6682D':'#317993')+'"/></svg>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (!u.search && path==='/api/listings/'+id) {
        const reply=responses[attempts++];
        if (reply===undefined) {record.unexpected.push('extra listing read '+path);return route.abort();}
        const {status,wait,overrides}=typeof reply==='number'?{status:reply}:reply;
        entry.status=status;if(wait)await wait;
        return route.fulfill({status,json:status===200?{...listing,...overrides}:{errorCode:'QA_SYNTHETIC_RESPONSE'}});
      }
      if (!u.search && path==='/api/discovery/products/listing/'+id) {
        entry.status=200;return route.fulfill({json:{items:[],categories:[],counties:[],total:0,nextCursor:null,complete:true,generatedAt:ts,counts:{listing:0,source:0,external:0}}});
      }
      if (path==='/api/product-interest' && u.searchParams.get('keys')==='listing:'+id) {
        entry.status=200;return route.fulfill({json:{capturedAt:ts,windowDays:7,items:[]}});
      }
      if (!u.search&&path==='/api/source-leads/summary') {entry.status=200;return route.fulfill({json:{count:0,enabled:false}});}
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.filter(x=>x.path==='/api/listings/'+id).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===429||x.status===503)&&url===origin+x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,[200]);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,title));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses);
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
const plain=(p,t)=>p.getByText(t,{exact:true});
const gallery=p=>p.getByRole('region',{name:'商品照片',exact:true});

const previous=p=>button(p,'上一張商品照片');
const next=p=>button(p,'下一張商品照片');
const reload=p=>button(p,'重新載入商品');
const preview=p=>p.getByRole('textbox',{name:'商品分享文字與連結',exact:true});
const newTitle='QA 更新後的合成刊登';
const shareButton=p=>button(p,'分享商品');

async function scrollAndHit(entry){
 await shown(entry);
 const pos=await entry.evaluate(el=>{
   const before=scrollY;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   const hit=document.elementFromPoint(x,y);
   return {before,after:scrollY,x,y,hit:hit!==null&&el.contains(hit)};
 });
 assert(pos.hit,'control is reachable after scrolling');
 return pos;
}
async function holdMouse(page,{x,y},verifyWhileHeld){
 await page.mouse.move(x,y);
 await page.mouse.down();
 try {
   await new Promise(resolve=>setTimeout(resolve,550));
   await verifyWhileHeld();
 } finally {await page.mouse.up();}
}
qa('short-gallery-scrolled-long-and-light-press-change-on-release',390,[200],async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(heading(page,title));
 const g=gallery(page);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const f=await scrollAndHit(next(g));assert(f.after<f.before);
 await holdMouse(page,f,async()=>{await shown(plain(g,'1 / 2'));});
 await shown(plain(g,'2 / 2'));assert.equal(await next(g).isDisabled(),true);
 await snap('next-after-release');
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const b=await scrollAndHit(previous(g));assert(b.after<b.before);
 await holdMouse(page,b,async()=>{await shown(plain(g,'2 / 2'));});
 await shown(plain(g,'1 / 2'));assert.equal(await previous(g).isDisabled(),true);
 await next(g).click();await shown(plain(g,'2 / 2'));
 await previous(g).click();await shown(plain(g,'1 / 2'));
 assert.deepEqual(statuses(record),[200]);
});
qa('short-listing-scroll-to-share-actions-and-storefront-return',390,[200,200],async({page,snap,record})=>{
 const start=origin+path+'?qa=short-actions';
 await page.goto(start);await shown(heading(page,title));
 await page.evaluate(()=>window.scrollTo(0,0));
 const manual=button(page,'顯示分享文字與連結');
 const f=await scrollAndHit(manual);assert(f.after>f.before);
 await manual.click();await shown(preview(page));
 assert((await preview(page).inputValue()).endsWith(origin+path+'?v=3'));
 await scrollAndHit(preview(page));await snap('manual-text-with-version');
 const close=button(page,'收合分享文字');
 await scrollAndHit(close);await close.click();
 assert.equal(await preview(page).count(),0);
 await page.evaluate(()=>window.scrollTo(0,0));
 const action=shareButton(page);
 const shareScroll=await scrollAndHit(action);assert(shareScroll.after>shareScroll.before);
 await action.click();await shown(action);
 const calls=await page.evaluate(()=>window.qaShareCalls);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,origin+path+'?v=3');
 assert.equal(await preview(page).count(),0,'canceling the mock picker does not open manual text');
 await page.evaluate(()=>window.scrollTo(0,0));
 const seller=page.getByRole('link',{name:/刊登者：.*合成賣家/});
 const pos=await scrollAndHit(seller);assert(pos.after>pos.before);
 await seller.click();await page.waitForURL(origin+'/users/72/storefront');
 await shown(heading(page,'查看賣場'));
 await shown(page.getByRole('link',{name:'登入查看賣場'}));
 await page.goBack();await page.waitForURL(start);await shown(heading(page,title));
 assert.deepEqual(statuses(record),[200,200]);
 await scrollAndHit(seller);await snap('listing-returned-from-guest-storefront');
});
qa('temporary-error-reload-from-footer-recovers-the-listing',980,[503,200],async({page,snap,record})=>{
 await page.setViewportSize({width:980,height:220});record.viewportHeight=220;
 await page.goto(origin+path);
 const warning=page.getByRole('alert');
 await shown(heading(warning,'暫時無法載入商品'));
 await shown(plain(warning,'請稍後再試。'));
 assert.equal(await heading(page,'商品已停止刊登或連結無效').count(),0);
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const r=await scrollAndHit(reload(warning));
 assert(r.after!==r.before);
 await snap('temporary-error-before-reload');
 await reload(warning).click();
 await shown(heading(page,title));
 assert.deepEqual(statuses(record),[503,200]);
 assert.equal(await warning.count(),0);
});
