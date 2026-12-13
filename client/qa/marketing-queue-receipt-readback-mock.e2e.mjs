import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4517);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'marketing-queue-receipt-readback');
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const mediaId=n=>'44444444-4444-4444-8444-'+String(n).padStart(12,'0');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const photoPaths=new Set(Array.from({length:31},(_,i)=>'/api/listing-media/'+mediaId(i+1)+'/thumbnail'));
const accountPath='/api/listing-media/unused';
const jobId='22222222-2222-4222-8222-222222222222';
const reqId='11111111-1111-4111-8111-111111111111';
const ts='2026-12-12T00:00:00.000Z';
const receiptPath='/api/marketing/requests/'+reqId;
const jobPath='/api/marketing/jobs/'+jobId;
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',reducedMotion:'reduce'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.evaluate(async()=>{
      for(const node of document.querySelectorAll('a[href^="mailto:" i]')) {
        node.textContent='Email redacted';for(const attr of ['href','title','aria-label'])node.removeAttribute(attr);
      }
      for(const node of document.querySelectorAll('input[type=email],#profile-email')) {node.value='';node.removeAttribute('placeholder');}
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
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account];
    const polls=[...(responses.polls || [])];
    const jobReads=[...(responses.jobs??[])];
    const receipts=[...(responses.receipts??[])];let requestHash;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if(path==='/qa-queue-bootstrap')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local synthetic queue</title>'});
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      // Keep the real form and MapLibre, but give the map an entirely local, empty style.
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (path===accountPath && u.searchParams.get('purpose')==='BATCH_ITEM' && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search!=='?purpose=BATCH_ITEM'+(reply.cursor?'&cursor='+reply.cursor:'')) {record.unexpected.push('unexpected page cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && photoPaths.has(path) && headerFixture(headers)) {
        entry.status=200;return route.fulfill({contentType:'image/png',body:pixel});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
      }
      if (!u.search && path==='/api/listing-media/ai-availability' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{available:responses.available??false}});
      }
      if (!u.search && path==='/api/listing-media/'+mediaId(1)+'/ai-draft' && headerFixture(headers)) {
        const reply=polls.shift();
        if (!reply) {record.unexpected.push('unexpected AI status poll');return route.abort();}
        entry.status=reply.status;
        if (reply.wait) await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body || {}});
      }
      if (!u.search && path==='/api/marketing/availability' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{available:false}});
      }
      if(!u.search&&path===receiptPath&&headerFixture(headers)){
        const reply=receipts.shift();
        if(!reply){record.unexpected.push('unexpected original queue check');return route.abort();}
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.status===200?{
          receipt:{clientRequestId:reqId,sourceMediaId:mediaId(1),requestHash,state:reply.state,jobId:reply.state==='QUEUED'?jobId:null,createdAt:ts},job:null
        }:{error:'找不到合成排隊回執'}});
      }
      if (u.search==='?sourceMediaId='+mediaId(1) && path==='/api/marketing/jobs' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{job:responses.jobs?.length?{id:jobId,status:'REVIEW'}:null}});
      }
      if(!u.search&&path===jobPath&&headerFixture(headers)){
        const body=jobReads.shift();
        if(!body){record.unexpected.push('unexpected marketing detail read');return route.abort();}
        entry.status=200;return route.fulfill({json:body});
      }
      if (!u.search && path==='/api/ai/status' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{wishPhoto:null,listingPhoto:responses.notice??null,marketing:null}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record,setHash:hash=>{requestHash=hash;}};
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
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(page.getByText(emptyCopy,{exact:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record,setHash}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record,setHash});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}

const text=(p,t)=>p.getByText(t,{exact:true});
const chooser=(p,n)=>p.getByLabel(n,{exact:true});
const camera=p=>chooser(p,'拍一件商品');
const gallery=p=>chooser(p,'批次選擇商品照片');
const emptyCopy='還沒有私人商品照片，現在就拍第一件吧。';
const draft=n=>({id:mediaId(n),sellerDraftVersion:1,aiDraftStatus:'SKIPPED',aiDraft:null,sellerDraft:{
 clientListingId:'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),
 form:{title:'QA 已有私人草稿 '+n,description:'合成草稿，不刊登。',brand:'',category:'home',condition:'USED',price:'420'},touched:{}}});
const reply=(items,nextCursor=null,cursor=null)=>({status:200,cursor,body:{items,nextCursor}});
const title=n=>'QA 已有私人草稿 '+n;
const privateRegion=p=>p.getByRole('region',{name:'私人商品草稿',exact:true});
const cards=p=>privateRegion(p).getByRole('article');
const aiPoll=r=>r.requests.filter(x=>x.path.endsWith('/ai-draft'));
const failed=(n,attempts)=>({...draft(n),aiDraftStatus:'FAILED',aiDraftAttempts:attempts});
const label=(p,t)=>p.getByLabel(t,{exact:true});
const namedCard=(p,n)=>cards(p).filter({has:heading(p,title(n))});
const suggestion={
 title:'合成 AI 新名稱',description:'合成模型依據的描述，只是本機建議',brand:'QA 模型品牌',
 category:'electronics',condition:'NEW',estimatedPriceLowTwd:300,estimatedPriceHighTwd:900,
 priceBasis:'合成資料的價格來源，未核實',evidence:['可見合成按鍵','可見合成外框'],
 uncertainties:['不確定是否能正常使用'],confidence:0.9,source:'MINIMAX_CODE_VISION',
};
const complete=(row,aiDraft)=>({...row,aiDraftStatus:'COMPLETED',aiDraft});
const sellerPrice=card=>label(card,'賣家售價（TWD）');
const reviewed='AI 已提供建議，請核對商品實況';
const evidenceText='查看 AI 辨識依據與不確定之處';
const evidencePanel=card=>card.locator('details').filter({hasText:evidenceText});
const midpoint='此售價由 AI 參考區間中間值預填，不是已驗證行情；發布前請確認或修改。';
async function screenshotAt(locator,snap,tag){
 await locator.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await snap(tag);
}
const media=[1,2,3,4].map(n=>({id:mediaId(n+10),marketingSlot:n,marketingSelected:n<3}));
const marketingJob=(status)=>({
 id:jobId,status,sourceMediaId:mediaId(1),listingId:null,parentJobId:null,deliveredAt:'2026-12-12T12:00:00.000Z',copy:'QA 合成行銷文案，不會公開',
 generatedMedia:media,previousMedia:[],selectedMediaIds:media.slice(0,2).map(x=>x.id),failureCode:null,queue:null,
});
const response=jobs=>({account:[reply([complete(draft(1),suggestion)])],available:true,jobs});
const region=p=>p.getByRole('region',{name:'行銷小助手 Beta',exact:true});
const toggle=p=>button(p,'開啟行銷小助手 Beta');
const rawCopy=p=>p.getByRole('textbox',{name:'編輯行銷文案',exact:true});
const order=p=>p.locator('ol').getByRole('listitem');
const selection=(p,n)=>p.getByRole('checkbox',{name:new RegExp('^選用圖 '+n+' · ')});
const orderButton=(area,slot,position)=>button(area,'拖放圖 '+slot+'，目前第 '+position+' 張');
const paused='新增生成與免費調整暫停；既有工作、原操作查核及已交付結果的確認仍可使用。免費調整期限仍依原交付時間計算。';
async function open(page){
 await page.goto(origin+path);
 await shown(toggle(page));await toggle(page).click();await shown(region(page));
 return region(page);
}
const jobGets=r=>r.requests.filter(x=>x.path===jobPath);
const create={kind:'CREATE',sourceMediaId:mediaId(1),listingId:null,expectedVersion:1};
const revision={kind:'REVISION',sourceMediaId:mediaId(1),listingId:null,parentJobId:mediaId(21),prompt:'只調整合成照片的光線',slots:[4,2]};
const missing={status:404};
const ctx=(...receipts)=>({...response([]),receipts});
const queue=p=>p.getByRole('region',{name:'原行銷排隊操作待確認',exact:true});
const check=p=>button(queue(p),'查核原排隊結果');
const reads=(record,expected)=>{
 assert.deepEqual(record.requests.filter(x=>x.path===receiptPath).map(x=>x.status),expected);
 assert.equal(record.requests.some(x=>x.path==='/api/marketing/jobs'||x.path===jobPath),false);
};
async function seed(page,setHash,body){
 await page.goto(origin+'/qa-queue-bootstrap');
 setHash(await page.evaluate(async ({reqId,body,api})=>{
   const {marketingQueueJournal}=await import('/src/lib/marketingQueueWeb.ts');
   const {pendingRequestKey,privatePendingStore}=await import('/src/lib/webPendingStore.ts');
   const raw=await marketingQueueJournal(body,reqId);
   const key=await pendingRequestKey(api,71,'marketing.'+body.sourceMediaId);
   await privatePendingStore.save(key,raw);
   if(await privatePendingStore.get(key)!==raw)throw Error('synthetic queue not retained');
   return JSON.parse(raw).requestHash;
 },{reqId,body,api:origin+'/api'}));
 await page.goto(origin+path);await shown(region(page));
}
qa('missing-generation-queue-receipt-keeps-original-and-cancel-preview-only',390,ctx(missing,missing),async({page,snap,setHash,record})=>{
 await seed(page,setHash,create);
 const q=queue(page);
 await shown(text(q,'保留原操作；重新開頁只查核，不會自動重送或再次扣次數。'));
 await shown(text(q,'原操作：生成四圖；商品版本 1'));
 await shown(text(region(page),'原行銷排隊結果仍待查核；不會自動重送。'));
 await shown(button(q,'以相同識別碼重試原排隊'));
 await check(page).click();
 await shown(text(region(page),'原排隊結果仍待查核；保留原內容與識別碼，不會另建工作。'));
 await button(q,'取消未建立的原排隊').click();
 const confirm=button(q,'確認取消未建立工作');await shown(confirm);
 await shown(text(q,'若工作已建立，只回讀原結果；不會撤銷已建立工作或刪除照片。'));
 await screenshotAt(confirm,snap,'preview-not-cancelled');
 await button(q,'返回查核').click();await confirm.waitFor({state:'hidden'});
 await shown(check(page));reads(record,[404,404]);
});
qa('missing-free-revision-shows-original-slots-and-prompt',980,ctx(missing),async({page,snap,setHash,record})=>{
 await seed(page,setHash,revision);
 const q=queue(page);
 await shown(text(q,'原免費調整：圖 2、4 只調整合成照片的光線'));
 await shown(check(page));
 assert.equal(await button(region(page),'生成四張行銷圖').isDisabled(),true);
 await screenshotAt(q,snap,'original-revision-slots');
 reads(record,[404]);
});
qa('queued-receipt-with-no-remaining-job-does-not-recreate-work',390,ctx({status:200,state:'QUEUED'}),async({page,snap,setHash,record})=>{
 await seed(page,setHash,create);
 const note=text(region(page),'原工作已不存在；已核對原回執，不會重建。');
 await shown(note);
 await queue(page).waitFor({state:'hidden'});
 assert.equal(await rawCopy(region(page)).count(),0);
 await screenshotAt(note,snap,'original-job-no-longer-exists');
 reads(record,[200]);
});
