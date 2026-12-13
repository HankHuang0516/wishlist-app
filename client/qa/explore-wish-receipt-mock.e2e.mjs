import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4495);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-wish-receipt');
const date = '2026-12-12T00:00:00.000Z';
const title = 'QA 假資料螢幕';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const key = 'source:' + id;
const user={id:71,phoneNumber:'account:71',name:'合成測試帳號',maxFollowing:100,isPremium:false};
const token='qa-local-fixture-only';
const reqId="44444444-aaaa-4aaa-8aaa-aaaaaaaa0195";
const wish='/api/product-wishes';
const publicList={id:1,title:'合成清單甲',isPublic:true,remaining:0};
const privateList={id:2,title:'合成清單乙',isPublic:false,remaining:5};
const lists=[publicList,privateList];
const wishReply=(saved=[],choices=lists)=>({status:200,body:{lists:choices,saved}});
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmDelay=Number(process.env.QA_WARMUP_DELAY_MS || 0);
assert(Number.isInteger(warmDelay) && warmDelay>=0 && warmDelay<=60000);
const warmupTimeout=90000;
const svg = (fill) => '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="' + fill + '"/><path fill="none" stroke="#fff" stroke-width="10" d="M120 75h240v150H120zM240 225v35m-50 0h100"/></svg>';
const fixturePhoto = i => ({id: 'qa-image-' + i, url: origin+'/__qa-photo-'+i+'.svg', thumbnailUrl: origin+'/__qa-photo-'+i+'.svg'});
const item = {kind:'source',id,key,title,description:'QA 公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[fixturePhoto(1),fixturePhoto(2)],thumbnailUrl:fixturePhoto(1).thumbnailUrl,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,date,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const listingId='4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const listing={...item,id:listingId,key:'listing:'+listingId,kind:'listing',title:'QA 假資料站內刊登',detailPath:'/listings/'+listingId};
const externalId='4ccccccc-cccc-4ccc-8ccc-cccccccccccc';
const external={...item,id:externalId,key:'external:'+externalId,kind:'external',title:'QA 假資料授權外部商品'};
const products=[item,listing,external];
const interest=(productKey,likedCount,inquiringCount,inquiryKind)=>({productKey,likedCount,inquiringCount,inquiryKind,canLike:true,own:null});
const counts=[interest(key,3,1,'PROXY'),interest(listing.key,6,4,'DIRECT'),interest(external.key,0,null,'UNAVAILABLE')];
const categories = [{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null},{id:'phones',label:'手機',en:'Phones',count:0,thumbnailUrl:null}]},{id:'books',label:'書籍',en:'Books',icon:'book',count:0,children:[{id:'comics',label:'漫畫',en:'Comics',count:0,thumbnailUrl:null}]}];
function discovery(search) {
  const q = search.get('q') || '';
  const empty = q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200 || +(search.get('min') || '0') > 1200;
  return {items:empty?[]:products,categories,nextCursor:null,snapshot:'qa-static',total:empty?0:3,counts:{listing:empty?0:1,source:empty?0:1,external:empty?0:1},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!(search.get('min')||search.get('max'))};
}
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
async function setupCase(name,width,isWarmup=false) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({origin,user,token})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top){
        localStorage.setItem('user-locale','zh-TW');
        if(localStorage.getItem('wishlist.auth.session.v1')===null)localStorage.setItem('wishlist.auth.session.v1',
          JSON.stringify({version:1,api:origin+'/api',token,user}));
      }
    },{origin,user,token});
    const options={failSearch:false,delayFirst:false,searchDelay:null,interestResponses:[],wishResponses:[],receipts:[]};
    let delayed=false;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      if (req.method()!=='GET') {record.unexpected.push(req.method()+' '+path);return route.abort('blockedbyclient');}
      // Analytics is out of scope and its isolated sandbox would otherwise attempt a third-party script.
      if (path==='/analytics-frame.html') return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (path==='/__qa-photo-1.svg'||path==='/__qa-photo-2.svg') return route.fulfill({status:200,contentType:'image/svg+xml',body:svg(path.endsWith('1.svg')?'#317993':'#B6682D')});
      if (isWarmup && warmDelay && !delayed && req.isNavigationRequest() && req.frame()===page.mainFrame()) {
        delayed=true;
        await new Promise(r=>setTimeout(r,warmDelay));
      }
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams),credentialed:Boolean(req.headers()['authorization']||req.headers()['cookie'])};
      record.requests.push(entry);
      const h=req.headers();
      if (h.cookie||(h.authorization&&h.authorization!=='Bearer '+token)||
          ([wish,wish+'/receipts/'+reqId,'/api/users/me','/api/chat/unread'].includes(path)&&h.authorization!=='Bearer '+token)) {
        record.unexpected.push('incorrect fixture credentials '+path);return route.abort('blockedbyclient');
      }
      delete entry.credentialed;
      if(path==='/api/users/me'&&!u.search){entry.status=200;return route.fulfill({json:user});}
      if(path==='/api/chat/unread'&&!u.search){entry.status=200;return route.fulfill({json:{unreadCount:0}});}
      if(path===wish+'/receipts/'+reqId&&!u.search){
        const reply=options.receipts.shift();
        if(!reply){record.unexpected.push('unexpected receipt read');return route.abort();}
        entry.status=reply.status;return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if(path===wish&&!u.search){
        const reply=options.wishResponses.shift()??wishReply();
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (path==='/api/discovery') {
        if (options.delayFirst && !options.searchDelay) await new Promise(resolve=>{options.searchDelay=resolve;});
        if (options.failSearch) {entry.status=503;return route.fulfill({status:503,json:{errorCode:'DISCOVERY_UNAVAILABLE'}});}
        entry.status=200;return route.fulfill({status:200,json:discovery(u.searchParams)});
      }
      if(path==='/api/product-interest'){
        const requested=u.searchParams.get('keys')?.split(',')||[];
        if(new Set(requested).size!==requested.length||!requested.length||requested.some(k=>!counts.some(c=>c.productKey===k))) {
          record.unexpected.push('unexpected interest keys');return route.abort('blockedbyclient');
        }
        const reply=options.interestResponses.shift()??{status:200,items:counts};
        entry.status=reply.status;
        return route.fulfill({status:reply.status,json:reply.status===200?{capturedAt:date,windowDays:7,items:reply.items.filter(r=>requested.includes(r.productKey))}:{}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    const reads=()=>record.requests.filter(x=>x.path==='/api/discovery');
    return {page,context,reads,snap,record,options};
}
async function warmup() {
    const started=Date.now();
    const {page,context,record}=await setupCase('warmup',390,true);
    warmupRecord=record;
    try {
      page.setDefaultTimeout(warmupTimeout);
      await page.goto(origin+'/explore',{timeout:warmupTimeout});
      await page.getByRole('button',{name:title,exact:true}).waitFor({state:'visible'});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      assert.deepEqual(record.consoleErrors,[]);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;throw error;
    } finally {
      record.elapsedMs=Date.now()-started; record.injectedDelayMs=warmDelay;
      await context.close();
    }
}
function qa(name,width,scenario) {
  test(name,{timeout:90000},async()=>{
    const {page,context,reads,snap,record,options}=await setupCase(name,width);
    try {
      await scenario({page,options,reads,snap,record});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.blockedExternal,[]);
      assert.deepEqual(record.pageErrors,[]);
      // An explicitly mocked HTTP failure is an expected browser resource message, not an app exception.
      assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(r=>[404,503].includes(r.status)&&text.includes(String(r.status))&&new URL(url).origin===origin&&new URL(url).pathname===r.path)),[]);
      record.result='PASS';
    } catch (e) {record.result='FAIL';record.error=e.message;await snap('failure').catch(()=>{});throw e;}
    finally {evidence.push(record);await context.close();}
  });
}
const product = page => page.getByRole('button',{name:title,exact:true});
const shown = locator => locator.waitFor({state:'visible'});
const absent = locator => locator.waitFor({state:'hidden'});
const query = page => new URL(page.url()).searchParams;
const bodyFits = page => page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

const exact=(p,text)=>p.getByText(text,{exact:true});
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const chooser=p=>p.getByRole('dialog',{name:'選擇商品分類',exact:true});
const search=p=>p.getByRole('textbox',{name:'搜尋分類',exact:true});
const card=p=>p.getByTestId('discovery-products').locator('[data-product-key="'+key+'"]');
const add=p=>btn(card(p),'加入願望清單：'+title);
const saved=p=>btn(card(p),'已加入願望：'+title);
const dialog=(p,t)=>p.getByRole('dialog',{name:t,exact:true});
const radio=(p,t)=>p.getByRole('radio',{name:t});
const wishRequests=r=>r.requests.filter(x=>x.path===wish).map(x=>x.status);
const noJournal=async p=>assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('wishlist-product-wish:')&&k.endsWith(':pending'))),false);
const journal=origin=>`wishlist-product-wish:${origin}:71:pending`;
const row={productKey:key,itemId:80,wishlistId:privateList.id};
const readback=(action,deleted)=>({status:200,body:{...row,clientRequestId:reqId,action,deleted,itemId:deleted?null:row.itemId}});
const unconfirmed=p=>exact(p,'操作結果尚未確認，可查核或重試原操作。');
const receiptReads=r=>r.requests.filter(x=>x.path===wish+'/receipts/'+reqId).map(x=>x.status);
async function openPending({page,options,record},action,initial,final,verdict){
 options.wishResponses.push(initial,final);
 options.receipts.push({status:404},verdict);
 const op={action,kind:'source',productId:id,wishlistId:privateList.id,clientRequestId:reqId,...(action==='REMOVE'?{expectedItemId:row.itemId}:{})};
 await page.addInitScript(({k,op})=>{if(window===window.top&&localStorage.getItem(k)===null)localStorage.setItem(k,JSON.stringify(op));},{k:journal(origin),op});
 await page.goto(origin+'/explore');
 await shown(product(page));await shown(unconfirmed(page));
 assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).clientRequestId,journal(origin)),reqId);
 assert.deepEqual(receiptReads(record),[404]);
 const recheck=btn(page,'查核操作結果'),retry=btn(page,'重試原操作');
 await shown(recheck);await shown(retry);
 return recheck;
}
async function settled(page,record){
 assert.deepEqual(receiptReads(record),[404,200]);
 assert.deepEqual(wishRequests(record),[200,200]);
 assert.equal(await btn(page,'重試原操作').count(),0);
 await noJournal(page);
}
qa('readback-of-prior-add-updates-save-state-without-resending',390,async(ctx)=>{
 const {page:p,snap,record}=ctx;
 const recheck=await openPending(ctx,'ADD',wishReply(),wishReply([row]),readback('ADD',false));
 assert.equal(await add(p).getAttribute('aria-pressed'),'false');
 await snap('pending-add-no-resend');
 await recheck.click();
 await shown(exact(p,'已加入願望清單。 查看願望'));
 await shown(saved(p));assert.equal(await saved(p).getAttribute('aria-pressed'),'true');
 assert.equal(await p.getByRole('link',{name:'查看願望',exact:true}).getAttribute('href'),'/wishlists/2');
 await settled(p,record);await snap('original-add-confirmed');
});
qa('readback-of-prior-removal-refreshes-only-the-saved-list',980,async(ctx)=>{
 const {page:p,snap,record}=ctx;
 const recheck=await openPending(ctx,'REMOVE',wishReply([row]),wishReply([], [publicList,{...privateList,remaining:6}]),readback('REMOVE',true));
 await shown(saved(p));
 await recheck.click();
 await shown(exact(p,'已從願望清單移除。 查看願望'));
 await shown(add(p));assert.equal(await add(p).getAttribute('aria-pressed'),'false');
 assert.equal(await p.getByRole('link',{name:'查看願望',exact:true}).getAttribute('href'),'/wishlists/2');
 await settled(p,record);await snap('original-removal-confirmed');
});
qa('previously-added-and-later-removed-is-not-recreated',390,async(ctx)=>{
 const {page:p,snap,record}=ctx;
 const recheck=await openPending(ctx,'ADD',wishReply(),wishReply(),readback('ADD',true));
 await recheck.click();
 await shown(exact(p,'這次加入已處理，原願望後來已移除；不會重新建立。'));
 await shown(add(p));assert.equal(await add(p).getAttribute('aria-pressed'),'false');
 assert.equal(await p.getByRole('link',{name:'查看願望',exact:true}).count(),0);
 await shown(btn(p,'重新核對清單'));
 await settled(p,record);await snap('original-wish-remains-removed');
});
