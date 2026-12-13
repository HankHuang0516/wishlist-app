import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4457);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'batch-ai-suggestions');
const path='/sell';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const mediaId=n=>'44444444-4444-4444-8444-'+String(n).padStart(12,'0');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwLl8FAAI1AVVMCQ50AAAAAElFTkSuQmCC','base64');
const photoPaths=new Set(Array.from({length:31},(_,i)=>'/api/listing-media/'+mediaId(i+1)+'/thumbnail'));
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',reducedMotion:'reduce'});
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
    const polls=[...(responses.polls || [])];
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
      if (u.search==='?sourceMediaId='+mediaId(1) && path==='/api/marketing/jobs' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{job:null}});
      }
      if (!u.search && path==='/api/ai/status' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{wishPhoto:null,listingPhoto:responses.notice??null,marketing:null}});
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
    await page.goto(origin+path,{timeout:90000});await shown(page.getByText(emptyCopy,{exact:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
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
qa('touched-seller-fields-win-over-completed-suggestion',980,{
 account:[reply([complete({...draft(1),sellerDraft:{...draft(1).sellerDraft,touched:{title:true,price:true,condition:true}}},suggestion)])],available:true,
},async({page,snap,record})=>{
 await page.goto(origin+path);const card=namedCard(page,1);
 await shown(heading(card,title(1)));await shown(text(card,reviewed));
 assert.equal(await label(card,'商品名稱').inputValue(),title(1));
 assert.equal(await sellerPrice(card).inputValue(),'420');
 assert.equal(await card.locator('label').filter({hasText:/^新舊狀態/}).locator('select').inputValue(),'USED');
 assert.equal(await label(card,'品牌（選填）').inputValue(),'QA 模型品牌');
 assert.equal(await card.locator('label').filter({hasText:/^商品說明/}).locator('textarea').inputValue(),suggestion.description);
 await shown(card.getByRole('img',{name:'僅本人可見的商品照片',exact:true}));
 assert.equal(record.requests.filter(r=>r.path==='/api/listing-media/'+mediaId(1)+'/thumbnail'&&r.status===200).length,1);
 assert.equal(await card.locator('label').filter({hasText:/^分類/}).locator('select').inputValue(),'electronics');
 await shown(card.getByText(/AI 參考價格：NT\$300–900/));
 await shown(text(card,'AI 可能辨識錯誤；下方售價由賣家決定。'));
 assert.equal(await text(card,midpoint).count(),0);
 const d=evidencePanel(card),summary=text(d,evidenceText);await shown(summary);
 assert.equal(await d.evaluate(el=>el.open),false);
 await summary.focus();await page.keyboard.press('Enter');
 await shown(text(d,'可見合成按鍵'));await shown(text(d,'可見合成外框'));await shown(text(d,'待確認：不確定是否能正常使用'));
 await screenshotAt(d,snap,'evidence-and-uncertainty');
 await page.keyboard.press('Enter');assert.equal(await d.evaluate(el=>el.open),false);
 assert.deepEqual(aiPoll(record),[]);
});
qa('no-estimate-does-not-become-zero-or-a-gift',390,{
 account:[reply([complete({...draft(1),sellerDraft:null},{...suggestion,estimatedPriceLowTwd:null,estimatedPriceHighTwd:null,priceBasis:null})])],available:true,
},async({page,snap,record})=>{
 await page.goto(origin+path);const card=cards(page).first();
 await shown(heading(card,suggestion.title));await shown(text(card,reviewed));
 await shown(card.getByText(/AI 參考價格：無足夠依據/));
 await shown(card.getByText(/請自行核對市場價格/));
 assert.equal(await sellerPrice(card).inputValue(),'');
 assert.equal(await sellerPrice(card).getAttribute('placeholder'),'請填寫或確認售價');
 assert.equal(await text(card,midpoint).count(),0);
 assert.notEqual(await card.locator('label').filter({hasText:/^新舊狀態/}).locator('select').inputValue(),'GIFT');
 await screenshotAt(sellerPrice(card),snap,'unknown-price-not-free');
 assert.deepEqual(aiPoll(record),[]);
});
let releaseFinal;
const held=new Promise(r=>{releaseFinal=r;});
qa('invalid-ai-price-range-is-not-applied-then-valid-poll-recovers',390,{
 account:[reply([{...draft(1),aiDraftStatus:'PENDING'}])],available:true,
 polls:[
  {status:200,body:{mediaId:mediaId(1),status:'COMPLETED',draft:{...suggestion,estimatedPriceLowTwd:999}}},
  {status:200,body:{mediaId:mediaId(1),status:'COMPLETED',draft:suggestion},wait:held}
 ]
},async({page,snap,record})=>{
 const path='/api/listing-media/'+mediaId(1)+'/ai-draft';
 const first=page.waitForResponse(r=>new URL(r.url()).pathname===path);
 await page.goto(origin+'/sell');const card=cards(page).first();
 try{
  await (await first).finished();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await shown(heading(card,title(1)));
  assert.equal(await sellerPrice(card).inputValue(),'420');
  assert.equal(await text(card,reviewed).count(),0);
 }finally{releaseFinal();}
 await shown(heading(card,suggestion.title));
 assert.equal(await sellerPrice(card).inputValue(),'600');
 await shown(text(card,midpoint));
 await screenshotAt(sellerPrice(card),snap,'valid-midpoint-not-market-proof');
 assert.deepEqual(aiPoll(record).map(r=>r.status),[200,200]);
});
