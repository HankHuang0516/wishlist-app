import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4183);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'public-product-retail-reference');
const ts = '2026-12-12T00:00:00Z';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const externalId = '4bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sourcePath = '/products/source/' + id;
const externalPath = '/products/external/' + externalId;
const photo = n => ({id:'qa-photo-'+n,url:origin+'/__qa-product-'+n+'.svg',thumbnailUrl:origin+'/__qa-product-'+n+'.svg'});
const fixture = (kind, productId) => ({
  kind,id:productId,key:kind+':'+productId,title:kind==='source'?'合成來源檯燈':'合成外部玩具',
  description:'本機測試資料，不是真實商品',mainId:'home',subId:'unclassified',
  price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,
  photos:kind==='source'?[photo(1),photo(2)]:[],thumbnailUrl:kind==='source'?photo(1).url:null,
  county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,
  date:ts,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null,
});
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
async function setupCase(name,width,responses=[200]) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.png'; await page.screenshot({path:join(output,file),animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
    });
    let attempts=0;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||headers.authorization||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (/^\/__qa-product-[12]\.svg$/.test(path)) {
        const fill=path.endsWith('1.svg')?'#317993':'#B6682D';
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="'+fill+'"/></svg>'});
      }
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (!u.search && (path==='/api/discovery'+sourcePath || path==='/api/discovery'+externalPath)) {
        const response=responses[attempts++];
        const status=typeof response==='number'?response:response?.status;
        if (status===undefined) {record.unexpected.push('extra product read '+path);return route.abort();}
        entry.status=status;
        const item={...(path.endsWith(id)?fixture('source',id):fixture('external',externalId)),...(response?.item||{})};
        const json=status===200?{items:[item],categories:[],counties:['臺北市'],total:1,nextCursor:null,complete:true,generatedAt:ts,counts:{listing:0,source:item.kind==='source'?1:0,external:item.kind==='external'?1:0}}
          :{errorCode:status===404?'DISCOVERY_PRODUCT_UNAVAILABLE':'DISCOVERY_UNAVAILABLE'};
        return route.fulfill({status,json});
      }
      if (path==='/api/discovery' && name==='public-product-unavailable') {
        entry.status=200;return route.fulfill({json:{items:[],categories:[],counties:[],total:0,
          nextCursor:null,complete:true,generatedAt:ts,counts:{listing:0,source:0,external:0}}});
      }
      if (path==='/api/product-interest' && /^((source|external):)[a-f0-9-]+$/.test(u.searchParams.get('keys')||'')) {
        entry.status=200;return route.fulfill({json:{capturedAt:ts,windowDays:7,items:[]}});
      }
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    return {page,context,snap,record};
}
const shown=locator=>locator.waitFor({state:'visible'});
const heading=(p,name)=>p.getByRole('heading',{name,exact:true});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const statuses=r=>r.requests.filter(x=>x.path.startsWith('/api/discovery/products/')).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===429||x.status===503)&&url===origin+x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,[200,200]);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    for (const path of [sourcePath,externalPath]) {
      await page.goto(origin+path,{timeout:90000});
      await shown(heading(page,'商品詳情'));
    }
    clean(record);assert.deepEqual(statuses(record),[200,200]);record.result='PASS';
  } finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.map(r=>typeof r==='number'?r:r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const retail={price:2000,priceType:'RETAIL_REGULAR',sourceUrl:'https://example.invalid/qa-retail',
  sourceTitle:'合成零售商',sourceProductTitle:'測試檯燈 A 型',sourcePeriod:'2026 Q4',checkedAt:'2026-11-22T12:00:00Z'};
const detail=(price,extra={})=>({status:200,item:{price,retail,...extra}});
async function checkLabel(page,path,label) {
  await page.goto(origin+path);
  await shown(heading(page,'商品詳情'));
  const trigger=button(page,label);
  await shown(trigger);
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  return trigger;
}
qa('ordinary-reference-separates-asking-price-and-evidence',390,[detail(1200)],async({page,snap,record})=>{
  const trigger=await checkLabel(page,sourcePath,'約參考原價 6 折');
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'參考原價與來源'});
  await shown(dialog);
  assert.equal(await trigger.getAttribute('aria-expanded'),'true');
  const details=dialog.getByTestId('retail-price-evidence');
  for(const text of ['商品售價 NT$ 1,200','參考原價 NT$ 2,000','新品一般售價','參考型號／規格：測試檯燈 A 型','合成零售商','原價資料期：2026 Q4 · 查核：2026/11/22']) {
    await shown(details.getByText(text,{exact:true}));
  }
  const link=details.getByRole('link',{name:'新品一般售價依據'});
  await shown(link);
  assert.equal(await link.getAttribute('href'),retail.sourceUrl);
  assert.equal(await link.getAttribute('target'),'_blank');
  assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  await snap('reference-evidence');
  await details.getByText('合成零售商',{exact:true}).click();
  await shown(dialog);
  await dialog.getByRole('button',{name:'關閉原價參考',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  assert.deepEqual(statuses(record),[200]);
});
qa('free-equal-and-above-are-distinct',980,[detail(0),detail(2000),detail(2100)],async({page,snap})=>{
  const free=await checkLabel(page,sourcePath,'免費贈送 · 查看原價參考');
  await free.click();
  const dialog=page.getByRole('dialog',{name:'參考原價與來源'});
  await shown(dialog.getByText('商品售價 NT$ 0',{exact:true}));
  await shown(dialog.getByText('參考原價 NT$ 2,000',{exact:true}));
  await snap('free-price-is-zero');
  await checkLabel(page,externalPath,'與參考原價相同');
  await checkLabel(page,sourcePath,'高於參考原價');
  await snap('above-reference');
});
qa('rounding-and-suppression-without-losing-product',390,[
  detail(1991),detail(10),detail(1200,{priceUnitVerified:false}),detail(1200,{retail:{...retail,checkedAt:'invalid'}})
],async({page,snap})=>{
  await checkLabel(page,sourcePath,'接近參考原價');
  await checkLabel(page,externalPath,'低於參考原價的 0.1 折');
  for(const path of [sourcePath,externalPath]){
    await page.goto(origin+path);
    await shown(heading(page,path===sourcePath?'合成來源檯燈':'合成外部玩具'));
    await shown(page.getByText('NT$ 1,200',{exact:true}));
    assert.equal(await page.locator('.discovery-retail-trigger').count(),0);
    assert.equal(await page.getByRole('dialog').count(),0);
  }
  await snap('invalid-dated-reference-omitted');
});
