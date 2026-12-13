import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4420);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-listing-details-expiry');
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
async function setupCase(name,width,responses=[200]) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top){
        localStorage.setItem('user-locale','zh-TW');
        Object.defineProperty(navigator,'share',{value:undefined});
        Object.defineProperty(navigator,'clipboard',{value:{writeText(){return Promise.reject(Error('QA clipboard denied'));}}});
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
const info=p=>p.getByRole('article').locator('details').filter({hasText:'商品資訊'});
const summary=p=>info(p).locator('summary');
const shareText=p=>p.getByRole('textbox',{name:'商品分享文字與連結',exact:true});
qa('reserved-item-details-use-taipei-time-and-explicit-delivery',390,[{status:200,overrides:{condition:'NEW',status:'RESERVED',brand:null,deliveryMethods:['MEETUP','SHIPPING'],negotiable:true,expiresAt:'2099-12-31T17:20:00Z'}}],async({page,snap})=>{
 await page.goto(origin+path);
 await shown(heading(page,title));
 const article=page.getByRole('article');
 await shown(plain(article,'新品'));await shown(plain(article,'已保留'));
 await shown(heading(article,'商品說明'));
 await shown(plain(article,'臺北市中山區（約略地區）'));
 const item=info(page);
 assert.equal(await item.evaluate(el=>el.open),false);
 await summary(page).focus();await page.keyboard.press('Enter');
 assert.equal(await item.evaluate(el=>el.open),true);
 const terms=await item.locator('dt').allTextContents(), values=await item.locator('dd').allTextContents();
 assert.deepEqual(terms,['品牌：','交付：','失效時間：']);
 assert.equal(values[0],'未提供');
 assert.equal(values[1],'面交 / 寄送 · 可議價');
 assert.match(values[2],/2100\/1\/1/);
 assert.match(values[2],/1:20:00.*（台灣時間）$/);
 await summary(page).scrollIntoViewIfNeeded();await snap('reserved-details');
 await summary(page).focus();await page.keyboard.press('Space');
 assert.equal(await item.evaluate(el=>el.open),false);
});
qa('public-detail-local-links-and-share-text-do-not-contact-others',980,[200],async({page,snap,record})=>{
 await page.goto(origin+path);
 await shown(heading(page,title));
 const seller=page.getByRole('link',{name:'刊登者：合成賣家',exact:true});
 const explore=page.getByRole('link',{name:'在探索地圖定位此商品',exact:true});
 await shown(seller);assert.equal(await seller.getAttribute('href'),'/users/72/storefront');
 await shown(explore);assert.equal(await explore.getAttribute('href'),'/explore?listing='+id);
 await summary(page).click();await shown(plain(info(page),'面交 · 不議價'));
 await button(page,'顯示分享文字與連結').click();
 const box=shareText(page);
 await shown(box);assert.equal(await box.evaluate(el=>el.readOnly),true);
 assert.equal((await box.inputValue()).trim().split('\n').at(-1),origin+path+'?v=3');
 await shown(plain(page,'選取並複製文字，再貼到您要分享的地方。'));
 await box.scrollIntoViewIfNeeded();await snap('local-share-preview');
 await button(page,'收合分享文字').click();
 await box.waitFor({state:'hidden'});
 assert.deepEqual(statuses(record),[200]);
});
qa('expired-item-removes-preview-after-returning-to-foreground',390,[{status:200,overrides:{expiresAt:'2028-02-29T00:00:10Z'}}],async({page,snap,record})=>{
 await page.clock.setFixedTime(new Date('2028-02-29T00:00:00Z'));
 await page.goto(origin+path);
 await shown(heading(page,title));
 await button(page,'顯示分享文字與連結').click();await shown(shareText(page));
 await page.clock.setFixedTime(new Date('2028-02-29T00:00:11Z'));
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await shown(heading(page,'商品已停止刊登或連結無效'));
 await shown(plain(page,'這件商品目前不對外公開；如需確認，請聯絡原刊登者。'));
 assert.equal(await shareText(page).count(),0);
 assert.equal(await button(page,'分享商品').count(),0);
 await shown(button(page,'重新載入商品'));
 assert.deepEqual(statuses(record),[200]);
 await snap('expired-fail-closed');
});
