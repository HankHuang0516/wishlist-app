import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4218);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-map-read');
const path='/source-leads';
const stamp='2020-01-01T00:00:00.000Z';
function lead(key,title,latitude,longitude,county,district){
 return {id:'00000000-0000-4000-8000-00000000000'+key,kind:'SOURCE_LEAD',title,summary:'本機合成來源說明 '+key,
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
const ok={ [map]:[okMap],[list]:[okList] };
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
async function setupCase(name,width,replies) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[],mockedTiles:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
      }
    });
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
      const reply=(u.search===(path===list?qs:''))&&queue[path]?.shift();
      if(reply){entry.status=reply.status;return route.fulfill({status:reply.status,json:reply.body});}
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
    x.status===503&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,empty);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'來源線索地圖'));await shown(page.getByText('0 件來源線索・0 個公共／概略示意位置',{exact:true}));clean(record);assert.deepEqual(statuses(record),expected(empty));record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,replies,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,replies);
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
const failText='來源線索未完成讀取，已暫停自動更新；不代表沒有資料，請明確重新讀取。';
const header='來源線索地圖';
const zero='0 件來源線索・0 個公共／概略示意位置';
const two='2 件來源線索・2 個公共／概略示意位置';
qa('source-map-select-list-and-marker',980,ok,async({page,snap,record})=>{
 await page.goto(origin+path);await shown(heading(page,header));await shown(plain(page,two));
 await shown(plain(page,'庫存、圖文權利與交易仍待確認；來源線索不計入已驗證商品達成率。公共面交點不是賣家或現貨所在地；概略位置是縣市示意，非取貨點。'));
 await shown(plain(page,'地圖含公共地點與縣市示意點；概略位置，非取貨點，不提供精確距離或導航。實際面交地點待確認可轉告後私訊買家。'));
 await shown(page.getByRole('img',{name:'OpenStreetMap 台灣來源示意位置'}));
 await shown(heading(page,a.title));
 await button(page,'查看 '+b.title).click();await shown(heading(page,b.title));
 assert.equal(new URL(page.url()).searchParams.get('id'),b.id);
 await shown(plain(page,b.publicAddress));
 await shown(plain(page,b.summary));
 await shown(plain(page,'外部來源 · 庫存與交易待確認'));
 const original=page.getByRole('link',{name:'查看原始來源',exact:true});
 assert.equal(await original.getAttribute('href'),b.canonicalUrl);
 assert.equal(await original.getAttribute('rel'),'noreferrer');
 await button(page,a.publicPlaceName).press('Enter');await shown(heading(page,a.title));
 assert.equal(new URL(page.url()).searchParams.get('id'),a.id);
 await snap('selected');
 assert.deepEqual([...new Set(record.mockedTiles)].sort(),['/7/106/53.png','/7/106/54.png','/7/106/55.png','/7/107/53.png','/7/107/54.png','/7/107/55.png']);
});
qa('source-map-503-manual-retry',390,{[map]:[{status:503,body:{}},okMap],[list]:[okList,okList]},async({page,snap})=>{
 await page.goto(origin+path);
 await shown(plain(page,failText));await shown(plain(page,'來源讀取尚未確認。'));
 assert.equal(await plain(page,zero).count(),0);
 const pick=page.getByRole('combobox',{name:'選擇線索'});
 assert.equal(await pick.isDisabled(),true);
 await snap('unknown');
 await button(page,'重新讀取來源').click();await shown(plain(page,two));
 assert.equal(await plain(page,failText).count(),0);assert.equal(await pick.isDisabled(),false);
 await pick.selectOption(b.id);await shown(heading(page,b.title));
});
qa('source-map-empty-is-confirmed',390,empty,async({page,snap})=>{
 await page.goto(origin+path);await shown(plain(page,zero));
 assert.equal(await plain(page,failText).count(),0);
 assert.equal(await page.getByRole('combobox',{name:'選擇線索'}).isDisabled(),true);
 assert.equal(await page.getByRole('article').count(),0);
 await snap('empty');
});
