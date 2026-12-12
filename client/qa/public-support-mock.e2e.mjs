import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4178);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), 'qa-evidence');
const date = '2026-12-12T00:00:00.000Z';
const title = 'QA 假資料螢幕';
const id = '4aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const key = 'source:' + id;
const shareToken = 'QAabcdefghijk123456789';
const evidence = [];
const sourceCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
let browser, vite, viteLog = '', warmupRecord;
const warmDelay=Number(process.env.QA_WARMUP_DELAY_MS || 0);
assert(Number.isInteger(warmDelay) && warmDelay>=0 && warmDelay<=60000);
const warmupTimeout=90000;
const svg = (fill) => '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="' + fill + '"/><path fill="none" stroke="#fff" stroke-width="10" d="M120 75h240v150H120zM240 225v35m-50 0h100"/></svg>';
const fixturePhoto = i => ({id: 'qa-image-' + i, url: origin+'/__qa-photo-'+i+'.svg', thumbnailUrl: origin+'/__qa-photo-'+i+'.svg'});
const item = {kind:'source',id,key,title,description:'QA 公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[fixturePhoto(1),fixturePhoto(2)],thumbnailUrl:fixturePhoto(1).thumbnailUrl,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,date,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const categories = [{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null}]}];
function discovery(search) {
  const q = search.get('q') || '';
  const empty = q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200;
  return {items:empty?[]:[item],categories,nextCursor:null,snapshot:'qa-static',total:empty?0:1,counts:{listing:0,source:empty?0:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!search.get('max')};
}
before(async () => {
  await mkdir(output, {recursive:true});
  // Development render only: no env values or hooks from a user's shell are propagated.
  const env = {PATH:process.env.PATH, HOME:process.env.HOME, VITE_API_URL:origin};
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'], {env, stdio:['ignore','pipe','pipe']});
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
    const snap=async tag=>{ const file=name+'-'+tag+'.png'; await page.screenshot({path:join(output,file),animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top)localStorage.setItem('user-locale','zh-TW');
    });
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
      if (entry.credentialed) {record.unexpected.push('credentials '+path);return route.abort('blockedbyclient');}
      if (path==='/api/discovery') {
        entry.status=200;return route.fulfill({status:200,json:discovery(u.searchParams)});
      }
      if (path==='/api/shared-wishes/'+shareToken) {
        entry.status=200;
        return route.fulfill({status:200,json:{name:title,maxPrice:1200,priceCurrency:'TWD'}});
      }
      if (path==='/api/product-interest') {entry.status=200;return route.fulfill({status:200,json:{capturedAt:date,windowDays:7,items:u.searchParams.get('keys')?.split(',').filter(k=>k===key).map(productKey=>({productKey,canLike:true,likedCount:3,inquiringCount:1,inquiryKind:'PROXY',own:null})) || []}});}
      record.unexpected.push('unstubbed '+path);
      return route.abort('blockedbyclient');
    });
    page.setDefaultTimeout(9000);
    const reads=()=>record.requests.filter(x=>x.path==='/api/discovery');
    return {page,context,reads,snap,record};
}
async function warmup() {
    const started=Date.now();
    const {page,context,record}=await setupCase('warmup',390,true);
    warmupRecord=record;
    try {
      page.setDefaultTimeout(warmupTimeout);
      // Warm each tested public entry, including lazy-loaded route modules.
      for(const [route,kind,label] of [
        ['/support','heading','Wishlist.ai 支援與聯絡'],
        ['/terms','heading','使用者條款 (Terms of Use)'],
        ['/privacy','heading','隱私權政策'],
        ['/account-deletion','heading','刪除 Weesh（Wishlist.ai）帳號與相關資料'],
        ['/shared-wishes/'+shareToken,'heading',title],
        ['/explore','button',title],
      ]){
        await page.goto(origin+route,{timeout:warmupTimeout});
        await page.getByRole(kind,{name:label,exact:true}).waitFor({state:'visible'});
      }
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
  test(name,{timeout:45000},async()=>{
    const {page,context,reads,snap,record}=await setupCase(name,width);
    try {
      await scenario({page,reads,snap,record});
      assert.deepEqual(record.unexpected,[]);
      assert.deepEqual(record.pageErrors,[]);
      assert.deepEqual(record.consoleErrors,[]);
      assert.deepEqual(record.blockedExternal,[]);
      record.result='PASS';
    } catch (e) {record.result='FAIL';record.error=e.message;await snap('failure').catch(()=>{});throw e;}
    finally {evidence.push(record);await context.close();}
  });
}
const show = l => l.waitFor({state:'visible'});
const hide = l => l.waitFor({state:'hidden'});
const head = (p,n) => p.getByRole('heading',{name:n,exact:true});
const link = (p,n) => p.getByRole('link',{name:n,exact:true});
const support = 'Wishlist.ai 支援與聯絡';
const privacy = '隱私權政策';
const stayHere = async page => {
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(page.context().pages().length,1);
};
qa('public-terms-footer-return',390,async ({page,snap,record})=>{
  await page.goto(origin+'/support'); await show(head(page,support));
  const target=link(page.locator('footer'),'使用者條款');
  await target.scrollIntoViewIfNeeded();
  const scrollBefore=await page.evaluate(()=>scrollY);
  await target.click(); await page.waitForURL(origin+'/terms');
  await show(head(page,'使用者條款 (Terms of Use)')); await show(head(page,'1. 同意條款'));
  await stayHere(page); await snap('terms');
  await page.getByRole('button',{name:'返回',exact:true}).click(); await page.waitForURL(origin+'/support');
  await show(head(page,support)); await show(target);
  const scrollAfter=await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return scrollY;});
  record.scroll={before:scrollBefore,after:scrollAfter};
  await snap('back');
  assert.equal(scrollAfter,scrollBefore,'Terms Back preserves originating Support scroll');
});
qa('public-privacy-to-support-back',390,async ({page,snap,record})=>{
  await page.goto(origin+'/privacy'); await show(head(page,privacy));
  const target = link(page,'支援頁面'); await target.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(()=>scrollY);
  await snap('privacy-origin');
  await target.click(); await page.waitForURL(origin+'/support');
  await show(head(page,support)); await stayHere(page); await snap('support');
  await page.goBack(); await page.waitForURL(origin+'/privacy'); await show(head(page,privacy));
  const scrollAfter=await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return scrollY;});
  record.scroll={before:scrollBefore,after:scrollAfter};
  await snap('privacy-back');
  assert(scrollBefore>0,'test must start at a non-zero scroll position');
  assert.equal(scrollAfter,scrollBefore,'browser Back should restore prior scroll');
});
qa('public-support-to-privacy-return',1024,async ({page,snap,record})=>{
  await page.goto(origin+'/support'); await show(head(page,support));
  const target=link(page.locator('main'),privacy);
  await target.scrollIntoViewIfNeeded();
  const scrollBefore=await page.evaluate(()=>scrollY);
  await target.click(); await page.waitForURL(origin+'/privacy');
  await show(head(page,privacy)); await show(head(page,'1. 適用範圍')); await stayHere(page); await snap('privacy');
  await page.getByRole('button',{name:'返回',exact:true}).click(); await page.waitForURL(origin+'/support');
  await show(head(page,support)); await show(target);
  const scrollAfter=await page.evaluate(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return scrollY;});
  record.scroll={before:scrollBefore,after:scrollAfter};
  await snap('support-back');
  assert.equal(scrollAfter,scrollBefore,'Privacy Back preserves originating Support scroll');
});
qa('public-support-account-deletion-info',390,async ({page,snap})=>{
  await page.goto(origin+'/support'); await show(head(page,support));
  await link(page.locator('main'),'刪除帳號與資料').click(); await page.waitForURL(origin+'/account-deletion');
  await show(head(page,'刪除 Weesh（Wishlist.ai）帳號與相關資料'));
  const signIn=link(page,'登入後繼續');
  await show(signIn); assert.equal(await signIn.getAttribute('href'),'/login?next=%2Faccount-deletion');
  assert.equal(await page.getByLabel('刪除帳號的目前密碼').count(),0);
  await stayHere(page); await snap('guest-info');
  await page.goBack(); await page.waitForURL(origin+'/support'); await show(head(page,support));
});
qa('public-support-feedback-open-cancel',390,async ({page,snap})=>{
  await page.goto(origin+'/support'); await show(head(page,support));
  const open=page.getByRole('button',{name:'開啟意見回饋',exact:true}); await open.click();
  const dlg=page.getByRole('dialog'); await show(dlg); await show(dlg.locator('#feedback-content'));
  await dlg.locator('#feedback-content').fill('QA 假資料，沒有送出'); await snap('draft');
  await dlg.locator('button[aria-label]').first().click(); await hide(dlg); await show(open);
  assert.equal(new URL(page.url()).pathname,'/support'); await stayHere(page); await snap('cancelled');
});

qa('public-shared-wish-to-explore',390,async ({page,snap,reads,record})=>{
  const shared='/shared-wishes/'+shareToken;
  await page.goto(origin+shared);
  await show(head(page,title));
  await show(page.getByText('有人分享了一個願望',{exact:true}));
  await show(page.getByText(/預算.*1,200/));
  await show(link(page,'我也要許願'));
  await stayHere(page);
  await snap('wish');
  await link(page,'找找符合的商品').click();
  await page.waitForURL(u=>u.pathname==='/explore'&&u.searchParams.get('q')===title);
  await show(page.getByRole('button',{name:title,exact:true}));
  assert.equal(reads().at(-1).query.q,title);
  await stayHere(page); await snap('explore');
  await page.goBack(); await page.waitForURL(origin+shared);
  await show(head(page,title)); await show(link(page,'找找符合的商品')); await snap('back');
  assert(record.requests.some(r=>r.path==='/api'+shared && r.status===200));
});
