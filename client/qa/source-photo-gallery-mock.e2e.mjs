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
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'source-photo-gallery');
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
const photoOrigin='https://media.example.invalid';
const media=(item,n)=>{
  const id='10000000-0000-4000-8000-00000000000'+n;
  const base=photoOrigin+'/api/source-leads/'+item.id+'/media/'+id;
  return {id,sourceUrl:item.canonicalUrl,imageUrl:base+'/image',thumbnailUrl:base+'/thumbnail',alt:'合成來源照片 '+n};
};
const withPhoto=(item,status,count,physical,items)=>({...item,media:items,photoCompleteness:{status,sourceCount:count,physicalSourceCount:physical,importedCount:items.length,limit:32}});
const complete=withPhoto(a,'IMPORTED_COMPLETE',2,1,[media(a,1),media(a,2)]);
const incomplete=withPhoto(a,'INCOMPLETE',4,3,[media(a,1),media(a,2)]);
const unchecked=withPhoto(b,'UNVERIFIED',null,null,[]);
const fixtures=(x=complete,y=unchecked)=>({[map]:[okMap],[list]:[{...okList,body:{...okList.body,items:[x,y]}}]});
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
      if(u.origin===photoOrigin&&req.resourceType()==='image'&&!u.search&&[complete,incomplete].flatMap(x=>x.media).some(m=>[m.imageUrl,m.thumbnailUrl].includes(req.url()))) {
        if(headers.referer)record.unexpected.push('photo referrer');
        const broken=name==='imported-is-not-the-same-as-viewed'&&path.endsWith('002/image');
        return route.fulfill({status:200,contentType:'image/svg+xml',body:broken?'not an SVG':noTiles});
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
const gallery=p=>p.locator('[data-imported-photo-count]');
const text=(p,t)=>p.getByText(t,{exact:true});
const next='下一張來源照片',prev='上一張來源照片';
const title=(p,t)=>heading(p,t);
const open=async(p,lead=a)=>{
 await p.goto(origin+path+'?id='+lead.id);
 await shown(title(p,lead.title));
 return gallery(p);
}
const stat=(g,name)=>g.getAttribute('data-'+name+'-photo-count');
const has=async(g,k,v)=>g.locator('..').locator('[data-imported-photo-count][data-'+k+'-photo-count="'+v+'"]').waitFor({state:'visible'});
qa('imported-is-not-the-same-as-viewed',390,fixtures(),async({page,snap})=>{
 const g=await open(page);
 await shown(g.getByText(/來源商品圖片已完整收錄.*來源2張／已收錄2張/));
 await has(g,'loaded',1);assert.equal(await stat(g,'imported'),'2');
 await shown(text(g,'實物圖1張／專屬規格或包裝圖1張'));
 assert.equal(await stat(g,'failed'),'0');
 await button(g,next).click();
 await has(g,'failed',1);await shown(text(g,'圖片暫時無法載入'));
 assert.equal(await stat(g,'loaded'),'1');assert.equal(await stat(g,'imported'),'2');
 await shown(g.getByText(/本次已成功查看1張，1張載入失敗/));
 await shown(text(g,'第2張，共2張已收錄圖片'));
 await snap('imported-two-viewed-one');
 await button(g,next).click();
 await shown(text(g,'第1張，共2張已收錄圖片'));await has(g,'loaded',1);
});
qa('thumbnail-and-previous-keeps-source-counts-distinct',980,fixtures(incomplete),async({page,snap})=>{
 const g=await open(page);
 await has(g,'loaded',1);
 await shown(g.getByText(/已知來源圖片尚未完整匯入.*來源4張／已收錄2張/));
 const last=button(g,'查看第2張來源照片');await last.click();
 assert.equal(await last.getAttribute('aria-pressed'),'true');
 await has(g,'loaded',2);assert.equal(await stat(g,'source'),'4');
 await shown(text(g,'實物圖3張／專屬規格或包裝圖1張'));
 await snap('partial-import');
 await button(g,prev).click();
 await shown(text(g,'第1張，共2張已收錄圖片'));
 await button(g,prev).click();
 await shown(text(g,'第2張，共2張已收錄圖片'));
 assert.equal(await stat(g,'loaded'),'2');
});
qa('selection-resets-gallery-with-unverified-count',390,fixtures(),async({page,snap})=>{
 const g=await open(page);
 await has(g,'loaded',1);
 await button(g,next).click();await has(g,'loaded',2);
 await page.getByRole('combobox',{name:'選擇線索'}).selectOption(b.id);
 await shown(title(page,b.title));
 await shown(text(g,'來源商品圖片總數尚待核對'));
 await shown(text(g,'目前沒有可顯示的商品圖片'));
 assert.equal(await stat(g,'source'),null);
 assert.equal(await stat(g,'imported'),'0');assert.equal(await stat(g,'loaded'),'0');
 assert.equal(await button(g,next).count(),0);
 await snap('unverified-empty-gallery');
});
