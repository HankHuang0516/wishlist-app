import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4483);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'manual-listing-read-consent');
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
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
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
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const plain=(p,t)=>p.getByText(t,{exact:true});
const tab=(p,t)=>p.getByRole('tab',{name:t,exact:true});
const ready=async p=>{
 await shown(heading(p,'先存草稿，準備好再刊登'));
 await button(p,'下一步：交易與地點').and(p.locator(':enabled')).waitFor({state:'visible'});
};
const name=p=>p.getByRole('textbox',{name:'商品名稱',exact:true});
const description=p=>p.getByRole('textbox',{name:'商品說明（草稿可留白）',exact:true});
async function exposure(loc,kind){
 return loc.evaluate((el,kind)=>{
   const range=document.createRange();range.selectNodeContents(el);
   const boxes=kind==='control'?[el.getBoundingClientRect()]:[...range.getClientRects()].filter(r=>r.width&&r.height);
   const action=[...document.querySelectorAll('fieldset button')].find(b=>b.textContent==='儲存商品草稿（不公開）')?.parentElement;
   const bar=action?.getBoundingClientRect();
   const rect=r=>r?{left:r.left,top:r.top,right:r.right,bottom:r.bottom}:null;
   let covered=0, clipped=0, tested=0;
   for(const r of boxes){
     for(const ypos of [.15,.5,.85])for(const xpos of [.15,.5,.85]){
       const x=r.left+xpos*r.width,y=r.top+ypos*r.height;
       if(x<0||x>=innerWidth||y<0||y>=innerHeight){clipped++;continue;}
       tested++;
       if(action?.contains(document.elementFromPoint(x,y)))covered++;
     }
   }
   return {tested,covered,clipped,target:boxes.map(rect),actionBar:rect(bar),viewport:[innerWidth,innerHeight]};
 },kind);
}
async function observe(record,snap,target,kind,tag){
 const initial=await exposure(target,kind);
 await snap(tag+'-initial');
 await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const centered=await exposure(target,kind);
 await snap(tag+'-centered');
 record.layout={initial,centered,
   result:initial.covered||centered.covered?'FINDING':'OBSERVATION',
 };
}
const price=p=>p.getByRole('textbox',{name:'賣家售價（TWD，草稿可留白）',exact:true});

qa('guest-manual-deep-link-preserves-sign-in-destination',390,{account:[]},async({page,snap,record})=>{
 await page.goto(origin+path);
 const login=page.locator('a[href="/login?next=%2Fsell%2Fmanual"]');
 await shown(login);assert.equal(await login.innerText(),'登入');
 assert.match(await login.locator('..').innerText(),/^請先\s*登入\s*再儲存商品草稿。$/);
 assert.equal(await name(page).count(),0);
 assert.equal(await button(page,'儲存商品草稿（不公開）').count(),0);
 assert.deepEqual(record.requests,[]);
 await snap('guest-sign-in-gate');
},false);

qa('private-photo-read-retry-keeps-typed-text-without-saving',390,{account:[{status:503},empty]},async({page,snap,record})=>{
 await page.goto(origin+path);await ready(page);
 await shown(plain(page,'商品刊登 · 手動填寫'));
 await shown(plain(page,'先填名稱就能儲存不公開的商品，並在「我的商品 → 草稿」查看。照片、售價與地點可先留白；公開刊登前需備齊商品資料；可選擇不在地圖顯示。'));
 const photos=page.getByRole('region',{name:'商品照片',exact:true});
 const warning=plain(photos,'私人照片暫時無法讀取；可重試。沒有照片仍可儲存文字草稿。');
 await shown(warning);
 assert.equal(await page.locator('input[type=file][aria-label="新增私人照片"]').getAttribute('accept'),'image/*');
 await name(page).fill('QA 未送文字草稿');
 await description(page).fill('合成說明，未發送。');
 assert.equal(await price(page).inputValue(),'');
 await warning.scrollIntoViewIfNeeded();
 await observe(record,snap,photos.locator('label:has(input[type=file])'),'control','private-photo-button-exposure');
 await button(photos,'重新讀取私人照片').click();
 await warning.waitFor({state:'hidden'});
 assert.equal(await name(page).inputValue(),'QA 未送文字草稿');
 assert.equal(await description(page).inputValue(),'合成說明，未發送。');
 assert.deepEqual(statuses(record),[503,200]);
 const returnLink=page.getByRole('link',{name:'返回照片批次刊登',exact:true});
 const manageLink=page.getByRole('link',{name:'前往我的商品查看與管理',exact:true});
 assert.equal(await returnLink.getAttribute('href'),'/sell');
 assert.equal(await manageLink.getAttribute('href'),'/my-listings');
});

qa('optional-price-and-more-than-one-delivery-preview-without-location',980,good,async({page,snap,record})=>{
 await page.goto(origin+path);await ready(page);
 await name(page).fill('QA 尚未定價的草稿');
 assert.equal(await price(page).inputValue(),'');
 assert.equal(await price(page).getAttribute('maxlength'),'32');
 assert.equal(await price(page).getAttribute('inputmode'),'decimal');
 await tab(page,'2 交易與地點').click();
 const consent=page.getByRole('checkbox',{name:/^在地圖顯示商品的大約位置/});
 assert.equal(await consent.isChecked(),false);
 await page.getByRole('checkbox',{name:'寄送',exact:true}).check();
 await tab(page,'3 確認刊登').click();
 await shown(heading(page,'QA 尚未定價的草稿'));
 await shown(plain(page,'售價未填 · 二手 · 0張照片'));
 await shown(plain(page,'這次不在地圖顯示；仍可刊登及分享。'));
 await shown(plain(page,'地點尚未設定 · 尚未選位'));
 await shown(plain(page,'可面交 可寄送'));
 await shown(page.getByRole('button',{name:'確認並公開刊登',exact:true}));
 await observe(record,snap,plain(page,'可面交 可寄送'),'text','delivery-text-exposure');
 assert.equal(record.requests.some(r=>r.path.startsWith('/api/places/')),false);
});
