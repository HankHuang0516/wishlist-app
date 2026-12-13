import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4519);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'marketing-job-status-readback');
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
    // Keep service workers off in the product document without affecting the sandboxed analytics frame.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      if(window===window.top) {
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale','zh-TW');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account];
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
      if (!u.search && path==='/api/marketing/availability' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{available:false}});
      }
      if(!u.search&&path===receiptPath&&headerFixture(headers)){
        const reply=receipts.shift();
        if(!reply){record.unexpected.push('unexpected original queue check');return route.abort();}
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.status===200?{
          receipt:{clientRequestId:reqId,sourceMediaId:mediaId(1),requestHash,state:reply.state,jobId:reply.state==='QUEUED'?jobId:null,createdAt:ts},job:reply.job??null
        }:{error:'找不到合成排隊回執'}});
      }
      if (u.search==='?sourceMediaId='+mediaId(1) && path==='/api/marketing/jobs' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{job:responses.jobs?.length?{id:jobId,status:responses.jobs[0].status}:null}});
      }
      if(!u.search&&path===jobPath&&headerFixture(headers)){
        const body=jobReads.shift();
        if(!body){record.unexpected.push('unexpected marketing detail read');return route.abort();}
        entry.status=body.httpStatus??200;return route.fulfill({status:entry.status,json:body.httpStatus?{error:"合成暫時無法查核"}:body});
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
const emptyCopy='還沒有私人商品照片，現在就拍第一件吧。';
const draft=n=>({id:mediaId(n),sellerDraftVersion:1,aiDraftStatus:'SKIPPED',aiDraft:null,sellerDraft:{
 clientListingId:'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),
 form:{title:'QA 已有私人草稿 '+n,description:'合成草稿，不刊登。',brand:'',category:'home',condition:'USED',price:'420'},touched:{}}});
const reply=(items,nextCursor=null,cursor=null)=>({status:200,cursor,body:{items,nextCursor}});
const suggestion={
 title:'合成 AI 新名稱',description:'合成模型依據的描述，只是本機建議',brand:'QA 模型品牌',
 category:'electronics',condition:'NEW',estimatedPriceLowTwd:300,estimatedPriceHighTwd:900,
 priceBasis:'合成資料的價格來源，未核實',evidence:['可見合成按鍵','可見合成外框'],
 uncertainties:['不確定是否能正常使用'],confidence:0.9,source:'MINIMAX_CODE_VISION',
};
const complete=(row,aiDraft)=>({...row,aiDraftStatus:'COMPLETED',aiDraft});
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
async function open(page){
 await page.goto(origin+path);
 await shown(toggle(page));await toggle(page).click();await shown(region(page));
 return region(page);
}
const jobGets=r=>r.requests.filter(x=>x.path===jobPath);
const create={kind:'CREATE',sourceMediaId:mediaId(1),listingId:null,expectedVersion:1};
const ctx=(...receipts)=>({...response([]),receipts});
const queue=p=>p.getByRole('region',{name:'原行銷排隊操作待確認',exact:true});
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
const resumeNotice='已核對原行銷工作；沒有另建工作或再扣次數。';
const summary=status=>({id:jobId,status,sourceMediaId:mediaId(1),listingId:null,parentJobId:null});
const blockedRead='無法安全讀取行銷工作或本機紀錄；請重新查核，不會建立新工作。';
const jobResult=(status,queue)=>({...marketingJob(status),deliveredAt:null,copy:null,generatedMedia:[],selectedMediaIds:[],queue});
const jobQueue=(state,ahead,etaSeconds)=>({state,ahead,etaSeconds,since:null,until:null});

qa('original-queued-receipt-restores-completed-job-without-new-generation',390,{
 ...response([marketingJob('COMPLETED')]),receipts:[{status:200,state:'QUEUED',job:summary('COMPLETED')}]
},async({page,snap,record,setHash})=>{
 await seed(page,setHash,create);
 const panel=region(page), note=text(panel,resumeNotice);
 await shown(note);
 await queue(page).waitFor({state:'hidden'});
 assert.equal(await rawCopy(panel).inputValue(),marketingJob('COMPLETED').copy);
 assert.equal(await rawCopy(panel).isDisabled(),true);
 assert.equal(await button(panel,'生成四張行銷圖').count(),0);
 assert.deepEqual(record.requests.filter(x=>x.path===receiptPath||x.path===jobPath).map(x=>[x.path,x.status]),[[receiptPath,200],[jobPath,200]]);
 assert.equal(record.requests.some(x=>x.path==='/api/marketing/jobs'),false);
 await button(panel,'收合行銷小助手 Beta').click();
 await shown(toggle(page));
 assert.equal(await toggle(page).getAttribute('aria-expanded'),'false');
 await toggle(page).click();
 await shown(note);
 assert.equal(await button(panel,'收合行銷小助手 Beta').getAttribute('aria-expanded'),'true');
 assert.equal(jobGets(record).length,1);
 await screenshotAt(note,snap,'restored-original');
});

qa('original-abandoned-receipt-does-not-create-a-job',980,ctx({status:200,state:'ABANDONED'}),async({page,snap,record,setHash})=>{
 await seed(page,setHash,create);
 const panel=region(page), note=text(panel,'原排隊操作已取消；未建立新工作。');
 await shown(note);
 await queue(page).waitFor({state:'hidden'});
 assert.equal(await rawCopy(panel).count(),0);
 assert.equal(await button(panel,'生成四張行銷圖').isDisabled(),true);
 reads(record,[200]);
 await screenshotAt(note,snap,'abandoned-original');
});

qa('queued-job-keeps-last-status-through-read-error-then-polls-to-failure',390,response([
 jobResult('PENDING',jobQueue('WAITING',2,480)),
 {httpStatus:503},
 jobResult('PROCESSING',jobQueue('WORKING',0,35)),
 {...jobResult('FAILED',null),failureCode:'WORKER_TIMEOUT'}
]),async({page,snap,record})=>{
 const panel=await open(page);
 const waiting=text(panel,'已排隊，前面還有 2 件，預計約 8 分鐘完成');
 await shown(waiting);
 assert.equal(await button(panel,'重新排隊生成四圖').count(),0);
 await shown(text(panel,'排隊狀態暫時無法讀取；資料仍安全保存。'));
 assert.equal(await waiting.isVisible(),true);
 await shown(text(panel,'正在生成四張圖片與文案，預計不到 1 分鐘完成'));
 const failure=text(panel,'AI 生圖花太久沒有完成，這次沒有完成行銷圖與文案，沒有扣次數。');
 await shown(failure);
 assert.equal(await button(panel,'重新排隊生成四圖').isDisabled(),true);
 assert.equal(await rawCopy(panel).count(),0);
 assert.deepEqual(jobGets(record).map(x=>x.status),[200,503,200,200]);
 record.observations=[{name:'stale-poll-warning-after-terminal',observed:await text(panel,'排隊狀態暫時無法讀取；資料仍安全保存。').isVisible(),countedAsPass:false}];
 await screenshotAt(failure,snap,'failure-no-new-generation');
});

qa('invalid-detail-cannot-be-rendered-as-current-job',980,response([
 {...marketingJob('COMPLETED'),sourceMediaId:mediaId(2)}
]),async({page,snap,record})=>{
 const panel=await open(page);
 const alert=panel.getByRole('alert').filter({hasText:blockedRead});
 await shown(alert);
 assert.equal(await rawCopy(panel).count(),0);
 assert.equal(await button(panel,'生成四張行銷圖').isDisabled(),true);
 assert.deepEqual(jobGets(record).map(x=>x.status),[200]);
 await screenshotAt(alert,snap,'identity-mismatch-read-blocked');
});
