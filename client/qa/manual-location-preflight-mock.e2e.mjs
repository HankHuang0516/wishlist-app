import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4441);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'manual-location-preflight');
const ts = '2026-12-12T00:00:00.000Z';
const path='/sell/manual';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/listing-media/unused';
const empty={status:200,body:{items:[],nextCursor:null}};
const good={account:[empty]};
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
async function setupCase(name,width,responses=good,signedIn=true) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user,locationMode})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        let calls=0;
        Object.defineProperty(window,'qaGeoCalls',{get:()=>calls});
        Object.defineProperty(navigator,'geolocation',{value:locationMode==='unsupported'?undefined:Object.freeze({
          getCurrentPosition(success,error) {
            calls++;
            queueMicrotask(()=>locationMode==='outside'
              ?success({coords:{latitude:0,longitude:0,accuracy:100}})
              :error({code:1,message:'fake location permission refusal'}));
          }
        })});
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user,locationMode:responses.locationMode??'unsupported'});
    const pending=[...responses.account];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      // Keep the real form and MapLibre, but give the map an entirely local, empty style.
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath && u.search==='?purpose=MANUAL_PHOTO') && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply) {record.unexpected.push('unexpected history read');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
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
const statuses=r=>r.requests.filter(x=>x.path===accountPath).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await ready(page);clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      record.result=record.layoutResult==='FINDING'?'FINDING':'PASS';
      if(record.result==='FINDING') console.log('FINDING '+name+': '+record.layoutChecks.filter(c=>!c.pass).map(c=>c.name).join(', '));
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const text=(p,s)=>p.getByText(s,{exact:true});
const field=(p,s)=>p.getByLabel(s,{exact:true});
const tab=(p,s)=>p.getByRole('tab',{name:s,exact:true});
const next1='下一步：交易與地點',next2='下一步：確認刊登';
const ready=async p=>{
  await shown(heading(p,'先存草稿，準備好再刊登'));
  await button(p,next1).and(p.locator(':enabled')).waitFor({state:'visible'});
};
const wizard=p=>p.getByRole('tablist',{name:'刊登步驟',exact:true});
const stepName=['1 商品資料','2 交易與地點','3 確認刊登'];
async function hasStep(p,active){
 for(const [i,label] of stepName.entries())assert.equal(await tab(wizard(p),label).getAttribute('aria-selected'),String(i===active));
}
const checkbox=(p,n)=>p.getByRole('checkbox',{name:n,exact:true});
const entry=async p=>{
 await p.goto(origin+path);await ready(p);
 await tab(wizard(p),stepName[1]).click();await hasStep(p,1);
};
const locationEmpty='尚未選位置；可以先儲存草稿';
const county=p=>p.getByRole('combobox',{name:'縣市',exact:true});
const district=p=>p.getByRole('combobox',{name:'行政區',exact:true});
// Check actual ink boxes / control hit targets at the scroll position left by
// the user's action. Do not scroll for the verdict; reveal afterward for evidence.
async function viewportExposure(locator, kind) {
 return locator.evaluate((el,kind)=>{
  const rect=r=>[r.left,r.top,r.right,r.bottom].map(n=>Math.round(n*10)/10);
  const bar=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='儲存商品草稿（不公開）')?.closest('.sticky');
  const nav=[...document.querySelectorAll('.fixed.bottom-0')].find(x=>x.getBoundingClientRect().height>0&&x.querySelector('a'));
  const range=document.createRange();range.selectNodeContents(el);
  const boxes=(kind==='text'?[...range.getClientRects()]:[el.getBoundingClientRect()]).filter(r=>r.width>0&&r.height>0);
  const misses=[];
  let tested=0;
  for(const r of boxes){
   for(const fx of [0.05,0.25,0.5,0.75,0.95])for(const fy of [0.1,0.5,0.9]){
    const x=r.left+r.width*fx,y=r.top+r.height*fy;
    tested++;
    if(x<0||y<0||x>=innerWidth||y>=innerHeight){misses.push({x,y,reason:'outside-viewport'});continue;}
    const hit=document.elementFromPoint(x,y);
    if(!hit||!el.contains(hit)){
     const reason=(bar?.contains(hit)?'sticky-actions':nav?.contains(hit)?'bottom-navigation':'other-element');
     misses.push({x,y,reason,hit:hit?.tagName??null});
    }
   }
   if(r.left<-0.5||r.top<-0.5||r.right>innerWidth+0.5||r.bottom>innerHeight+0.5)
    misses.push({reason:'clipped-by-viewport-edge'});
  }
  const style=getComputedStyle(el);
  return {pass:tested>0&&misses.length===0&&style.visibility==='visible'&&Number(style.opacity)>0,
   viewport:[innerWidth,innerHeight],scrollY:Math.round(scrollY),target:boxes.map(rect),
   actionBar:bar?rect(bar.getBoundingClientRect()):null,bottomNav:nav?rect(nav.getBoundingClientRect()):null,tested,misses};
 },kind);
}
async function recordVisibility(record,snap,tag,notice,controls=[]) {
 const targets=[['notice',notice,'text'],...controls.map(([name,loc])=>[name,loc,'control'])];
 const checks=[];
 for(const [name,loc,kind] of targets)checks.push({name,...await viewportExposure(loc,kind)});
 // Store the full viewport before any diagnostic scrolling, even if the notice is hidden.
 await snap(tag+'-original-viewport');
 const failed=checks.filter(c=>!c.pass);
 record.layoutChecks=checks;
 record.layoutResult=failed.length?'FINDING':'PASS';
 if(failed.length){
  if(record.width===390){
   // A small, ordinary scroll shows what intrudes into the warning's space.
   // Keep it separate from both the untouched verdict and the centered close-up.
   await notice.evaluate(()=>window.scrollBy({top:100,behavior:'instant'}));
   record.noticeAfter100pxScroll=await viewportExposure(notice,'text');
   await snap(tag+'-after-100px-scroll');
  }
  // This is evidence of what the text says, not a workaround or a passing retest.
  await notice.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
  record.revealedNotice=await viewportExposure(notice,'text');
  await snap(tag+'-notice-after-scroll');
  if(controls.length&&failed.some(c=>c.name!=='notice')){
   await controls[0][1].evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   record.revealedControls=[];
   for(const [name,loc] of controls)record.revealedControls.push({name,...await viewportExposure(loc,'control')});
   await snap(tag+'-selectors-after-scroll');
  }
 }
}
const noPlaceRequests=record=>assert.deepEqual(record.requests.filter(x=>x.path.startsWith('/api/places/')),[]);
async function emptyLocation(p) {
 await shown(text(p,locationEmpty));
 assert.equal(await county(p).inputValue(),'');
 assert.equal(await district(p).inputValue(),'');
 assert(await district(p).isDisabled());
 assert.equal(await p.getByRole('button',{name:'清除地點',exact:true}).count(),0);
}
qa('short-road-query-stays-local-and-leaves-no-location',390,good,async({page,snap,record})=>{
 await entry(page);
 await emptyLocation(page);
 const address=field(page,'輸入路名或地標（不用填門牌）');
 assert.equal(await address.getAttribute('placeholder'),'例如：大安森林公園');
 assert.equal(await address.getAttribute('autocomplete'),'off');
 const countyOptions=await county(page).locator('option').allTextContents();
 for(const city of ['臺北市','新北市','臺南市','高雄市','澎湖縣','金門縣','連江縣'])assert(countyOptions.includes(city),city);
 assert.deepEqual(await district(page).locator('option').allTextContents(),['選擇行政區']);
 await address.fill(' 路 ');
 await address.press('Enter');
 await shown(text(page,'請輸入至少 2 個字的路名或地標'));
 await button(page,'搜尋').click();
 await shown(text(page,'請輸入至少 2 個字的路名或地標'));
 await emptyLocation(page);
 assert.equal(await address.inputValue(),' 路 ');
 noPlaceRequests(record);
 await snap('short-query');
});
qa('no-geolocation-api-explains-manual-options-without-moving-map',980,good,async({page,snap,record})=>{
 await entry(page);
 await shown(text(page,'淡藍色圓圈是公開位置的大約範圍：買家只看得到這一帶（約 2 公里），看不到大頭針的精確位置。'));
 await shown(page.locator('[aria-label="商品位置地圖：點一下或拖曳大頭針"]'));
 const control=button(page,'使用目前位置');
 const size=await control.boundingBox();assert(size&&size.width>=44&&size.height>=44);
 await control.focus();await control.press('Enter');
 const notice=text(page,'這個瀏覽器無法取得目前位置；可以用路名、地標搜尋或在地圖上點選');
 await shown(notice);
 assert.equal(await page.evaluate(()=>window.qaGeoCalls),0);
 await emptyLocation(page);
 noPlaceRequests(record);
 await recordVisibility(record,snap,'unsupported-browser',notice,[['county',county(page)],['district',district(page)]]);
});
qa('mock-position-outside-taiwan-does-not-select-or-look-up-location',390,{...good,locationMode:'outside'},async({page,snap,record})=>{
 await entry(page);
 await button(page,'使用目前位置').click();
 const notice=text(page,'請選擇台灣範圍內的商品位置');
 await shown(notice);
 assert.equal(await page.evaluate(()=>window.qaGeoCalls),1);
 await emptyLocation(page);
 assert.equal(await page.locator('.maplibregl-marker').count(),0);
 noPlaceRequests(record);
 await recordVisibility(record,snap,'outside-rejected',notice);
});
