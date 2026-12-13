import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4567);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-listing-retry-and-expiry-guard');
const ts = '2026-12-12T00:00:00Z';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const path='/listings/'+id, title='合成舊版刊登檯燈';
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
async function setupCase(name,width,responses=[200],locale="zh-TW") {
    const context=await browser.newContext({viewport:{width,height:620},locale});
    const page=await context.newPage();
    const record={name,width,locale,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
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
    await context.addInitScript(locale=>{
      if(window===window.top){
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale',locale);
        Object.defineProperty(navigator,'share',{value:undefined});
        Object.defineProperty(navigator,'clipboard',{value:{writeText(){return Promise.reject(Error('QA clipboard denied'));}}});
      }
    },locale);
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
function qa(name,width,responses,run,locale) {
  test(name,{timeout:85000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,locale);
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
const txt=(p,s)=>p.getByText(s,{exact:true});
const main=p=>p.getByRole('main');
const retry='重新載入商品';
const unavailable='商品已停止刊登或連結無效';
const temporary='暫時無法載入商品';
const loading='正在載入商品…';
const sharePreview=p=>p.getByRole('textbox',{name:'商品分享文字與連結',exact:true});
function gate(status){
 let release;
 const wait=new Promise(r=>{release=r;});
 return {reply:{status,wait},release};
}
async function point(el){
 await shown(el);
 const pos=await el.evaluate(e=>{
   e.scrollIntoView({block:'center',behavior:'instant'});
   const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
   return {x,y,hit:e.contains(document.elementFromPoint(x,y))};
 });
 assert(pos.hit,'control receives pointer');
 return pos;
}
async function heldClick(page,el,check){
 const pt=await point(el);
 await page.mouse.move(pt.x,pt.y);await page.mouse.down();
 try{await new Promise(r=>setTimeout(r,550));await check();}
 finally{await page.mouse.up();}
 return pt;
}
for(const [name,width,status,initial] of [
 ['withdrawn-reload-pointer-and-pending',390,404,unavailable],
 ['limited-reload-pointer-and-pending',980,429,temporary],
]){
 const temporaryWait=gate(status), recovered=gate(200);
 qa(name,width,[status,temporaryWait.reply,recovered.reply],async({page,snap,record})=>{
   const url=origin+path+'?qa=retry';
   const control=button(main(page),retry);
   const waiting=txt(main(page),loading);
   try{
     await page.goto(url);await shown(heading(main(page),initial));
     if(status===429){
       await shown(txt(main(page),'請求暫時受限，請稍後再讀取；不代表商品已停止刊登。'));
       assert.equal(await heading(main(page),unavailable).count(),0);
     }
     const pt=await heldClick(page,control,async()=>{
       assert.deepEqual(statuses(record),[status]);
       assert.equal(page.url(),url);
     });
     await shown(waiting);
     if(statuses(record).length===1)await page.waitForRequest(origin+'/api'+path);
     assert.equal(await control.count(),0);
     await page.mouse.click(pt.x,pt.y);
     assert.deepEqual(statuses(record),[status,status]);
     await shown(waiting);
     temporaryWait.release();
     await shown(heading(main(page),initial));
     const again=await point(control);
     // Two native clicks at the same location: only the first can request a pending read.
     await page.mouse.dblclick(again.x,again.y,{delay:70});
     await shown(waiting);
     if(statuses(record).length===2)await page.waitForRequest(origin+'/api'+path);
     assert.deepEqual(statuses(record),[status,status,200]);
     await snap('one-pending-read-after-double-click');
     recovered.release();
     await shown(heading(main(page),title));
     assert.equal(page.url(),url);
     assert.equal(await waiting.count(),0);
   }finally{temporaryWait.release();recovered.release();}
 });
}
qa('expired-ready-listing-refuses-new-share-preview',980,[
 {status:200,overrides:{expiresAt:'2028-02-29T00:00:05Z'}},404,
],async({page,snap,record})=>{
 await page.clock.setFixedTime(new Date('2028-02-29T00:00:00Z'));
 await page.goto(origin+path);await shown(heading(main(page),title));
 const show=button(main(page),'顯示分享文字與連結');
 await point(show);
 // Freeze the simulated wall clock beyond expiry, without dispatching foreground/interval events.
 await page.clock.setFixedTime(new Date('2028-02-29T00:00:06Z'));
 await show.click();
 const notice=txt(main(page).getByRole('status'),'商品已失效，請重新載入核對。');
 await shown(notice);
 assert.equal(await sharePreview(page).count(),0);
 assert.deepEqual(statuses(record),[200]);
 await notice.scrollIntoViewIfNeeded();await snap('expired-preview-refused-before-reload');
 await button(main(page),retry).click();await shown(heading(main(page),unavailable));
 assert.equal(await sharePreview(page).count(),0);
 assert.equal(await notice.count(),0);
});
qa('english-valid-gallery-and-invalid-id-have-distinct-screens',390,[200],async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(main(page),title));
 const gallery=main(page).getByRole('region',{name:'Item photos',exact:true});
 await shown(gallery);
 await shown(button(gallery,'Next item photo'));
 const previous=button(gallery,'Previous item photo');
 assert.equal(await previous.isDisabled(),true);
 await button(gallery,'Next item photo').click();
 await shown(txt(gallery,'2 / 2'));
 assert.equal(await previous.isEnabled(),true);
 await point(previous);
 await snap('english-gallery');
 await page.goto(origin+'/listings/not-a-valid-id');
 await shown(heading(main(page),'The item is no longer listed or the link is invalid'));
 assert.equal(await gallery.count(),0);assert.deepEqual(statuses(record),[200]);
},'en-US');
