import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4458);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-response-guards');
const date = '2026-12-12T00:00:00.000Z';
const title = 'QA 假資料螢幕';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const key = 'source:' + id;
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmDelay=Number(process.env.QA_WARMUP_DELAY_MS || 0);
assert(Number.isInteger(warmDelay) && warmDelay>=0 && warmDelay<=60000);
const warmupTimeout=90000;
let releaseMap;const mapGate=new Promise(r=>{releaseMap=r;});
const svg = (fill) => '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="' + fill + '"/><path fill="none" stroke="#fff" stroke-width="10" d="M120 75h240v150H120zM240 225v35m-50 0h100"/></svg>';
const fixturePhoto = i => ({id: 'qa-image-' + i, url: origin+'/__qa-photo-'+i+'.svg', thumbnailUrl: origin+'/__qa-photo-'+i+'.svg'});
const item = {kind:'source',id,key,title,description:'QA 公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[fixturePhoto(1),fixturePhoto(2)],thumbnailUrl:fixturePhoto(1).thumbnailUrl,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,date,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const categories = [{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null},{id:'phones',label:'手機',en:'Phones',count:0,thumbnailUrl:null}]},{id:'books',label:'書籍',en:'Books',icon:'book',count:0,children:[{id:'comics',label:'漫畫',en:'Comics',count:0,thumbnailUrl:null}]}];
const listingId='88888888-8888-4888-8888-888888888881';
const zeroId='88888888-8888-4888-8888-888888888882';
const listItem={...item,id:listingId,key:'listing:'+listingId,kind:'listing',title:'QA 站內全新檯燈',condition:'NEW',
 price:1234.5,priceText:'1234.5',detailPath:'/listings/'+listingId};
const giftItem={...listItem,id:zeroId,key:'listing:'+zeroId,title:'QA 免費分享檯燈',price:0,priceText:'0',detailPath:'/listings/'+zeroId,condition:'USED'};
const unknown={...item,condition:'UNKNOWN',price:null,currency:null,priceText:null,priceUnitVerified:false};
function discovery(search) {
  const source=search.get('source');
  const map=search.get('presentation')==='map';
  const all=search.get('q')==='QA無符合'?[]:source==='listing'?[listItem,giftItem]:[unknown,listItem,giftItem];
  const located=search.get('q')==='QA無公開位置'?0:Math.min(all.length,1);
  const points=located?[{coordinates:[121.5,25.05],count:located,previews:[fixturePhoto(1).thumbnailUrl]}]:[];
  return {items:map?all.slice(0,1).map(p=>({...p,mapLocation:located?{coordinates:[121.5,25.05],precision:'COUNTY_ILLUSTRATION'}:null})):all,categories,nextCursor:null,snapshot:'qa-static',total:all.length,
    counts:{listing:all.filter(r=>r.kind==='listing').length,source:all.filter(r=>r.kind==='source').length,external:0},
    counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:false,
    ...(map?{mapTotals:{located,unmapped:all.length-located},mapPoints:points}:{}),
  };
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
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',reducedMotion:'reduce'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
      // Deliberately exercise the browser-no-WebGL fallback on every platform.
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(kind,...args){
        if(/^webgl2?$|^experimental-webgl$/.test(kind))return null;
        return original.call(this,kind,...args);
      };
    });
    const options={failSearch:false,delayFirst:false,searchDelay:null};
    let delayed=false,discoveryReads=0;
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
      if (path==='/src/lib/libertyZhHantStyle.ts') return route.fulfill({
        contentType:'application/javascript',
        body:'export const libertyZhHantStyle={version:8,sources:{},layers:[{id:"qa",type:"background",paint:{"background-color":"#e7edf1"}}]};'
      });
      if(name==='map-rejects-mismatched-totals-and-duplicate-points'&&path==='/src/components/DiscoveryMap.tsx')await mapGate;
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams),credentialed:Boolean(req.headers()['authorization']||req.headers()['cookie'])};
      record.requests.push(entry);
      if (entry.credentialed) {record.unexpected.push('credentials '+path);return route.abort('blockedbyclient');}
      if (path==='/api/discovery') {
        if (options.delayFirst && !options.searchDelay) await new Promise(resolve=>{options.searchDelay=resolve;});
        if (options.failSearch) {entry.status=503;return route.fulfill({status:503,json:{errorCode:'DISCOVERY_UNAVAILABLE'}});}
        const result=discovery(u.searchParams),index=++discoveryReads;
        if(name==='incomplete-list-response-never-pretends-to-be-empty'&&index===1){result.complete=false;result.items=[];}
        if(name==='incomplete-list-response-never-pretends-to-be-empty'&&index===2){result.items[0]={...result.items[0],key:'source:'+result.items[0].id};}
        if(name==='map-rejects-mismatched-totals-and-duplicate-points'&&index===1)result.mapTotals.unmapped=5;
        if(name==='map-rejects-mismatched-totals-and-duplicate-points'&&index===2){
          result.mapTotals={located:2,unmapped:0};
          result.mapPoints=[result.mapPoints[0],{...result.mapPoints[0]}];
        }
        entry.status=200;return route.fulfill({status:200,json:result});
      }
      if (path==='/api/product-interest') {entry.status=200;return route.fulfill({status:200,json:{capturedAt:date,windowDays:7,items:u.searchParams.get('keys')?.split(',').filter(k=>k===key).map(productKey=>({productKey,canLike:true,likedCount:3,inquiringCount:1,inquiryKind:'PROXY',own:null})) || []}});}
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
      assert.deepEqual(record.consoleErrors.filter(s=>!(s.includes('503')&&record.requests.some(r=>r.status===503))),[]);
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
const mapRegion=p=>p.getByRole('region',{name:'依分類排列的地圖商品',exact:true});
const scoped=(r,term,map,bounded=false)=>{
 assert.equal(r.query.q,term);
 assert.equal(r.query.source,'listing');
 assert.equal(r.query.presentation,map?'map':undefined);
 assert.equal(r.query.limit,map?'1':undefined);
 assert.equal(Boolean(r.query.bbox),bounded);
};
const browse=(base,q,mode='')=>base+'/explore?'+new URLSearchParams({source:'listing',q,...(mode?{mode}:{})});
const unavailable='暫時無法讀取商品。請重新讀取，搜尋條件會保留。';
const alert=p=>p.getByRole('alert');
const retry=p=>btn(alert(p),'重新讀取');
const empty=p=>p.getByRole('heading',{name:'換個條件，再找找',exact:true});
const keyFilter='QA 檯燈';
async function nextRead(page,reads,expected){
 const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/discovery');
 await retry(page).evaluate(el=>{el.click();el.click();});await (await pending).finished();
 assert.equal(reads().length,expected);
}
qa('incomplete-list-response-never-pretends-to-be-empty',390,async({page,reads,snap})=>{
 await page.goto(browse(origin,keyFilter));
 await shown(exact(alert(page),unavailable));
 assert.equal(await empty(page).count(),0);
 assert.equal(await btn(page,listItem.title).count(),0);
 await snap('incomplete-not-empty');
 await nextRead(page,reads,2);
 await shown(exact(alert(page),unavailable));
 assert.equal(await btn(page,listItem.title).count(),0);
 assert.equal(await empty(page).count(),0);
 await nextRead(page,reads,3);
 await shown(btn(page,listItem.title));await shown(btn(page,giftItem.title));
 await absent(alert(page));
 for(const r of reads())scoped(r,keyFilter,false);
 assert.equal(query(page).get('q'),keyFilter);
 await snap('valid-list-restored');
 const select=page.getByRole('combobox',{name:'地區',exact:true});
 const changed=page.waitForResponse(r=>new URL(r.url()).searchParams.get('county')==='臺北市');
 await select.selectOption('臺北市');await (await changed).finished();
 assert.equal(query(page).get('county'),'臺北市');
 await page.goBack();await shown(btn(page,listItem.title));
 assert.equal(await select.inputValue(),'');
 assert.equal(query(page).get('county'),null);
 assert.equal(reads().length,5);
});
qa('map-rejects-mismatched-totals-and-duplicate-points',980,async({page,reads,snap})=>{
 await page.goto(browse(origin,keyFilter,'map'));
 await shown(exact(alert(page),unavailable));
 assert.equal(await mapRegion(page).count(),0);
 await nextRead(page,reads,2);
 await shown(exact(alert(page),unavailable));
 assert.equal(await mapRegion(page).count(),0);
 await snap('contradictory-map-not-rendered');
 await nextRead(page,reads,3);
 try{
  await shown(page.locator('[aria-busy="true"]').getByText('正在載入地圖…',{exact:true}));
  await snap('valid-map-module-wait');
 }finally{releaseMap();}
 const m=mapRegion(page);
 await shown(m);
 await shown(exact(m,'地圖上 1 件商品'));
 await shown(m.locator('.discovery-map-intro').filter({hasText:'另有 1 件沒有公開位置，不放上地圖'}));
 for(const r of reads())scoped(r,keyFilter,true);
 assert.equal(query(page).get('mode'),'map');
 await snap('valid-map-restored');
});
qa('unknown-display-feed-and-sort-fall-back-without-losing-search',390,async({page,reads,snap})=>{
 const p=new URLSearchParams({q:keyFilter,source:'listing',mode:'unrecognized',display:'bad',feed:'absent',sort:'recommended'});
 await page.goto(origin+'/explore?'+p);
 await shown(btn(page,listItem.title));
 const grid=btn(page,'格狀顯示'),list=btn(page,'列表顯示'),sort=page.getByRole('combobox',{name:'排序',exact:true});
 assert.equal(await grid.getAttribute('aria-pressed'),'true');
 assert.equal(await list.getAttribute('aria-pressed'),'false');
 assert.equal(await sort.inputValue(),'newest');
 assert.equal(await btn(page,'最新上架').getAttribute('aria-current'),'page');
 assert.equal(await mapRegion(page).count(),0);
 assert.deepEqual(reads().map(r=>r.query),[{q:keyFilter,source:'listing'}]);
 await list.click();
 await page.waitForFunction(()=>document.querySelector('[data-testid="discovery-products"]')?.classList.contains('as-list'));
 assert.equal(await list.getAttribute('aria-pressed'),'true');
 for(const ignored of ['feed','mode','sort'])assert.equal(query(page).get(ignored),null);
 assert.equal(query(page).get('display'),'list');
 assert.equal(query(page).get('q'),keyFilter);
 assert.equal(reads().length,1);
 await snap('normalized-list');
 await grid.click();
 await page.waitForFunction(()=>!document.querySelector('[data-testid="discovery-products"]')?.classList.contains('as-list'));
 assert.equal(await grid.getAttribute('aria-pressed'),'true');
 await page.goBack();
 await page.waitForFunction(()=>document.querySelector('[data-testid="discovery-products"]')?.classList.contains('as-list'));
 assert.equal(await list.getAttribute('aria-pressed'),'true');
 assert.equal(reads().length,1);
 assert.equal(await page.locator('.discovery-sort-note').count(),0);
 const sorted=page.waitForResponse(r=>new URL(r.url()).searchParams.get('sort')==='price-desc');
 await sort.selectOption('price-desc');await (await sorted).finished();
 const restored=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/discovery'&&!new URL(r.url()).searchParams.has('sort'));
 await page.goBack();await (await restored).finished();await shown(btn(page,listItem.title));
 assert.equal(await sort.inputValue(),'newest');
 assert.equal(await list.getAttribute('aria-pressed'),'true');
 assert.equal(query(page).get('q'),keyFilter);
 assert.equal(reads().length,3);
});
