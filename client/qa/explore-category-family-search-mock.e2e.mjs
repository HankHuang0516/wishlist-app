import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4532);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts/explore-category-family-search');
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
const svg = (fill) => '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="' + fill + '"/><path fill="none" stroke="#fff" stroke-width="10" d="M120 75h240v150H120zM240 225v35m-50 0h100"/></svg>';
const fixturePhoto = i => ({id: 'qa-image-' + i, url: origin+'/__qa-photo-'+i+'.svg', thumbnailUrl: origin+'/__qa-photo-'+i+'.svg'});
const item = {kind:'source',id,key,title,description:'QA 公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[fixturePhoto(1),fixturePhoto(2)],thumbnailUrl:fixturePhoto(1).thumbnailUrl,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',canonicalUrl:null,date,dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const child=(id,label,en,count=0)=>({id,label,en,count,thumbnailUrl:null});
const category=(id,label,en,children,count=0)=>({id,label,en,icon:'tag',children,count});
const categories=[
  category('electronics','電子設備','Electronics',[child('monitors','電腦螢幕','Monitors',1),child('desktops','桌上電腦','Desktop computers'), child('audio','音響耳機','Audio'), child('cameras','相機','Cameras'), child('gaming','家用遊戲機','Consoles'), child('accessories','配件','Accessories'),child('phones','行動電話','Phones'),child('tablets','觸控裝置','Tablets'),child('laptops','可攜式電腦','Laptops')],1),
  category('books','閱讀文具','Books',[child('comics','圖像小說','Manga and graphic novels'),child('children','兒童讀物','Children’s books')]),
  category('appliances','家電','Appliances',[child('kitchen','廚房家電','Kitchen appliances'),child('cleaning','清潔家電','Cleaning appliances'),child('climate','空調家電','Climate appliances')]),
  category('home','住宅用品','Home & Living',[child('furniture','家具','Furniture'),child('storage','儲物用品','Storage'),child('bedding','床上用品','Bedding')]),
  category('fashion','服飾','Fashion',[child('clothing','衣著','Clothing'),child('shoes','鞋履','Shoes'),child('bags','箱包','Bags')]),
  category('collectibles','玩具模型','Collectibles',[child('blocks','拼裝玩具','Building toys'),child('plush','軟質玩具','Soft toys')]),
  category('outdoors','野遊用品','Outdoors',[child('camping','露營','Camping')]),
  category('beauty','美妝','Beauty',[child('skincare','臉部用品','Skin care')]),
  category('pets','寵物','Pets',[child('food','主食','Food')]),
  category('kids','親子用品','Kids',[child('strollers','嬰童外出','Baby travel')])
];
function discovery(search) {
  const q = search.get('q') || '';
  const empty = (search.has('main') && search.get('main')!==item.mainId) || (search.has('sub') && search.get('sub')!==item.subId) || q === 'QA 無結果' || +(search.get('max') || '99999999') < 1200 || +(search.get('min') || '0') > 1200;
  return {items:empty?[]:[item],categories,nextCursor:null,snapshot:'qa-static',total:empty?0:1,counts:{listing:0,source:empty?0:1,external:0},counties:['臺北市'],complete:true,generatedAt:date,unknownPriceExcluded:!!(search.get('min')||search.get('max'))};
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
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg';
      await page.evaluate(async()=>{
        for(const a of document.querySelectorAll('a[href^="mailto:" i]')){
          a.textContent='Email redacted';for(const attr of ['href','title','aria-label'])a.removeAttribute(attr);
        }
        for(const field of document.querySelectorAll('input[type=email],#profile-email')){
          field.value='';field.removeAttribute('placeholder');
        }
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      assert.equal(await page.evaluate(()=>document.body.innerText.includes('@')||
        [...document.querySelectorAll('input,textarea')].some(n=>n.getClientRects().length&&((n.value||'')+(n.placeholder||'')).includes('@'))||
        Boolean(document.querySelector('a[href^="mailto:" i]'))),false,'no email in screenshot DOM');
      await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push(message.text()); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(()=>{
      if(window===window.top){
        Object.defineProperty(navigator,'serviceWorker',{value:undefined});
        localStorage.setItem('user-locale','zh-TW');
      }
    });
    const options={failSearch:false,delayFirst:false,searchDelay:null};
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
        if (options.delayFirst && !options.searchDelay) await new Promise(resolve=>{options.searchDelay=resolve;});
        if (options.failSearch) {entry.status=503;return route.fulfill({status:503,json:{errorCode:'DISCOVERY_UNAVAILABLE'}});}
        entry.status=200;return route.fulfill({status:200,json:discovery(u.searchParams)});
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

const exact=(p,text)=>p.getByText(text,{exact:true});
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const chooser=p=>p.getByRole('dialog',{name:'選擇商品分類',exact:true});
const search=p=>p.getByRole('textbox',{name:'搜尋分類',exact:true});
const labels=p=>p.locator('.category-results button > span');
async function start(page) {
 await page.goto(origin+'/explore');await shown(product(page));
 const trigger=btn(page,'所有分類');
 await trigger.click();const dialog=chooser(page);await shown(dialog);
 return {dialog,trigger};
}

const cases=[
  [
    "electronics-family-and-device-aliases",
    980,
    [
      [
        "電子產品",
        [
          "電子設備",
          "電子設備 › 電腦螢幕",
          "電子設備 › 桌上電腦",
          "電子設備 › 音響耳機",
          "電子設備 › 相機",
          "電子設備 › 家用遊戲機",
          "電子設備 › 配件",
          "電子設備 › 行動電話",
          "電子設備 › 觸控裝置",
          "電子設備 › 可攜式電腦"
        ]
      ],
      [
        "數位",
        [
          "電子設備",
          "電子設備 › 電腦螢幕",
          "電子設備 › 桌上電腦",
          "電子設備 › 音響耳機",
          "電子設備 › 相機",
          "電子設備 › 家用遊戲機",
          "電子設備 › 配件",
          "電子設備 › 行動電話",
          "電子設備 › 觸控裝置",
          "電子設備 › 可攜式電腦"
        ]
      ],
      [
        "手機",
        [
          "電子設備 › 配件",
          "電子設備 › 行動電話"
        ]
      ],
      [
        "平板電腦",
        [
          "電子設備 › 觸控裝置"
        ]
      ],
      [
        "筆電",
        [
          "電子設備 › 可攜式電腦"
        ]
      ],
      [
        "手提電腦",
        [
          "電子設備 › 可攜式電腦"
        ]
      ]
    ]
  ],
  [
    "home-fashion-and-family-aliases",
    390,
    [
      [
        "電器",
        [
          "電子設備 › 配件",
          "家電",
          "家電 › 廚房家電",
          "家電 › 清潔家電",
          "家電 › 空調家電"
        ]
      ],
      [
        "家用電器",
        [
          "家電",
          "家電 › 廚房家電",
          "家電 › 清潔家電",
          "家電 › 空調家電"
        ]
      ],
      [
        "居家",
        [
          "住宅用品",
          "住宅用品 › 家具",
          "住宅用品 › 儲物用品",
          "住宅用品 › 床上用品"
        ]
      ],
      [
        "傢俱",
        [
          "住宅用品",
          "住宅用品 › 家具",
          "住宅用品 › 儲物用品",
          "住宅用品 › 床上用品"
        ]
      ],
      [
        "穿搭",
        [
          "服飾",
          "服飾 › 衣著",
          "服飾 › 鞋履",
          "服飾 › 箱包"
        ]
      ],
      [
        "衣服",
        [
          "服飾",
          "服飾 › 衣著",
          "服飾 › 鞋履",
          "服飾 › 箱包"
        ]
      ],
      [
        "母嬰",
        [
          "親子用品",
          "親子用品 › 嬰童外出"
        ]
      ],
      [
        "小孩",
        [
          "親子用品",
          "親子用品 › 嬰童外出"
        ]
      ],
      [
        "寶寶",
        [
          "親子用品",
          "親子用品 › 嬰童外出"
        ]
      ]
    ]
  ],
  [
    "outdoors-reading-collecting-beauty-and-pet-aliases",
    390,
    [
      [
        "運動",
        [
          "野遊用品",
          "野遊用品 › 露營"
        ]
      ],
      [
        "戶外",
        [
          "野遊用品",
          "野遊用品 › 露營"
        ]
      ],
      [
        "書籍",
        [
          "閱讀文具",
          "閱讀文具 › 圖像小說",
          "閱讀文具 › 兒童讀物"
        ]
      ],
      [
        "辦公",
        [
          "閱讀文具",
          "閱讀文具 › 圖像小說",
          "閱讀文具 › 兒童讀物"
        ]
      ],
      [
        "漫畫",
        [
          "閱讀文具 › 圖像小說"
        ]
      ],
      [
        "收藏",
        [
          "玩具模型",
          "玩具模型 › 拼裝玩具",
          "玩具模型 › 軟質玩具"
        ]
      ],
      [
        "嗜好",
        [
          "玩具模型",
          "玩具模型 › 拼裝玩具",
          "玩具模型 › 軟質玩具"
        ]
      ],
      [
        "保養品",
        [
          "美妝",
          "美妝 › 臉部用品"
        ]
      ],
      [
        "化妝品",
        [
          "美妝",
          "美妝 › 臉部用品"
        ]
      ],
      [
        "毛孩",
        [
          "寵物",
          "寵物 › 主食"
        ]
      ]
    ]
  ]
];

for(const [name,width,pairs] of cases)qa(name,width,async({page,reads,snap,record})=>{
 const {dialog:d,trigger}=await start(page);
 const initial=reads().length;
 assert.equal(initial,1);
 record.localMatches=[];
 for(const [word,wanted] of pairs){
   await search(d).fill(word);
   await shown(exact(d.locator('.category-results'),wanted[0]));
   const actual=await labels(d).allTextContents();
   assert.deepEqual(actual,wanted,word);
   record.localMatches.push({word,labels:actual});
   assert.equal(reads().length,initial);
   assert.equal(query(page).size,0);
 }
 await snap('category-family-results');
 await search(d).press('Escape');
 await absent(d);
 assert(await trigger.evaluate(el=>el===document.activeElement));
});
