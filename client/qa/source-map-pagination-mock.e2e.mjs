import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4220);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-map-pagination');
const path='/source-leads';
const stamp='2020-01-01T00:00:00.000Z';
function lead(key,title,latitude,longitude,county,district){
 return {id:'00000000-0000-4000-8000-'+String(key).padStart(12,'0'),kind:'SOURCE_LEAD',title,summary:'本機合成來源說明 '+key,
   canonicalUrl:'https://example.invalid/source-'+key,county,district,publicPlaceName:county+'概略示意位置',
   publicAddress:county+'（概略位置，非取貨點）',latitude,longitude,locationPrecision:'COUNTY_ILLUSTRATION',
   postedEarliestAt:stamp,postedLatestAt:stamp,checkedAt:stamp,stockStatus:'UNKNOWN',qualifiedSupply:false,checkoutEnabled:false,
   notice:'QA 合成資料',publicFacts:null,coordinateSourceUrl:'https://example.invalid/region',coordinateAttribution:null,media:[]};
}
const a=lead(1,'合成北區物件',25.05,121.53,'臺北市','中山區');
const b=lead(2,'合成南區物件',22.62,120.32,'高雄市','苓雅區');
const point=({id,latitude,longitude,publicPlaceName})=>({id,latitude,longitude,publicPlaceName,count:1});
const map='/api/source-leads/map', list='/api/source-leads';
const qs='?presentation=1&photos=2&approximate=1';
const okMap={status:200,body:{enabled:true,total:2,points:[point(a),point(b)]}};
const okList={status:200,body:{enabled:true,items:[a,b],nextCursor:null}};
const emptyMap={status:200,body:{enabled:true,total:0,points:[]}};
const emptyList={status:200,body:{enabled:true,items:[],nextCursor:null}};
const empty={ [map]:[emptyMap],[list]:[emptyList] };
const noTiles='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e2e8f0" stroke="#cbd5e1"/></svg>';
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
async function setupCase(name,width,replies,noObserver=false) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[],mockedTiles:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(noObserver=>{
      if(noObserver) Object.defineProperty(window,'IntersectionObserver',{value:undefined});
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
      }
    },noObserver);
    const queue=Object.fromEntries(Object.entries(replies).map(([k,v])=>[k,[...v]]));
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (u.origin==='https://tile.openstreetmap.org' && /^\/7\/(106|107)\/(53|54|55)\.png$/.test(path)
          && !u.search && req.resourceType()==='image'){
        record.mockedTiles.push(path);
        return route.fulfill({status:200,contentType:'image/svg+xml',body:noTiles});
      }
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      const next=queue[path]?.[0];
      const reply=next&&u.search===(next.query??(path===list?qs:'')) ? queue[path].shift() : undefined;
      if(reply){
        entry.status=reply.status;
        if(reply.gate)await reply.gate;
        return route.fulfill({status:reply.status,json:reply.body,headers:reply.headers});
      }
      record.unexpected.push('unstubbed '+path+' '+u.search);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.map(x=>x.path+' '+x.status).sort();
const expected=replies=>Object.entries(replies).flatMap(([p,rs])=>rs.map(x=>p+' '+x.status)).sort();
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    [429,503].includes(x.status)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,empty);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'來源線索地圖'));await shown(page.getByText('0 件來源線索・0 個公共／概略示意位置',{exact:true}));clean(record);assert.deepEqual(statuses(record),expected(empty));record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,replies,run,noObserver=false) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,replies,noObserver);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),expected(replies));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const firstOnly={status:200,body:{enabled:true,items:[a],nextCursor:null}};
qa('source-map-marker-reads-one-unlisted-detail',980,{
 [map]:[okMap],[list]:[firstOnly],['/api/source-leads/'+b.id]:[{status:200,query:qs,body:b}]
},async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(page,a.title));
 assert.equal(await button(page,'查看 '+b.title).count(),0);
 const marker=button(page,b.publicPlaceName);
 await shown(marker);
 const fit=await marker.evaluate(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&r.x>=0&&r.right<=innerWidth;});
 assert.equal(fit,true);
 await marker.press('Enter');await shown(heading(page,b.title));await shown(heading(page,'商品說明'));
 await shown(plain(page,b.county+b.district+' · 概略位置，非取貨點，非現貨所在地'));
 const pick=page.getByRole('combobox',{name:'選擇線索'});
 assert.equal(await pick.inputValue(),b.id);assert.equal(await pick.locator('option').count(),2);
 assert.equal(record.requests.filter(r=>r.path==='/api/source-leads/'+b.id).length,1);
 await snap('picked-detail');
});
const items=Array.from({length:25},(_,i)=>lead(i+10,'合成第 '+(i+1)+' 件',a.latitude,a.longitude,a.county,a.district));
const cursor=items.at(-1).id;
const bulkMap={status:200,body:{enabled:true,total:26,points:[{...point(items[0]),count:25},point(b)]}};
let release;
const gate=new Promise(resolve=>{release=resolve;});
qa('source-map-manual-page-25-plus-one',980,{
 [map]:[bulkMap],
 [list]:[{status:200,body:{enabled:true,items,nextCursor:cursor}},
   {status:200,body:{enabled:true,items:[b],nextCursor:null},query:qs+'&cursor='+cursor,gate}]
},async({page,snap,record})=>{
 const feed=page.locator('[aria-label="來源商品清單"]');
 try {
  await page.goto(origin+path);await shown(heading(page,items[0].title));
  const loadMore=button(feed,'載入更多來源（已顯示 25／26 件）');
  await shown(loadMore);assert.equal(await feed.getByRole('button',{name:/^查看 /}).count(),25);
  await loadMore.click();const loading=button(feed,'讀取更多來源中…');
  await shown(loading);assert.equal(await loading.isDisabled(),true);
 } finally { release(); }
 const last=button(feed,'查看 '+b.title);await shown(last);
 assert.equal(await feed.getByRole('button',{name:/^查看 /}).count(),26);
 assert.equal(await feed.getByRole('button',{name:/載入更多來源/}).count(),0);
 assert.equal(record.requests.filter(x=>x.path===map).length,1);
 assert.equal(record.requests.filter(x=>x.path===list).at(-1).query.cursor,cursor);
 await last.click();await shown(heading(page,b.title));await snap('page-two');
},true);
qa('source-map-429-waits-for-retry-window',390,{
 [map]:[{status:429,body:{},headers:{'Retry-After':'3'}},emptyMap],
 [list]:[emptyList,emptyList]
},async({page,snap,record})=>{
 await page.goto(origin+path);
 const retry=button(page,'重新讀取來源');
 await shown(page.getByText(/^[1-3] 秒後可再試。$/));assert.equal(await retry.isDisabled(),true);
 assert.equal(await plain(page,'0 件來源線索・0 個公共／概略示意位置').count(),0);
 await snap('wait');
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(el=>el.textContent.trim()==='重新讀取來源'&&!el.disabled));
 assert.equal(record.requests.filter(x=>x.path===map).length,1);
 await retry.click();await shown(plain(page,'0 件來源線索・0 個公共／概略示意位置'));
});
