import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4444);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'home-birthday-boundaries');
const path='/';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const matches='/api/discovery/wish-matches', birthdays='/api/users/upcoming-birthdays';
function product(n,title,price,budget){
 const id='00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 return {kind:'source',id,key:'source:'+id,title,description:'合成商品說明',mainId:'electronics',subId:'monitors',price,priceText:String(price),
 currency:'TWD',priceUnitVerified:true,photos:[],thumbnailUrl:null,county:'臺北市',district:null,condition:'USED',stockStatus:'UNKNOWN',
 canonicalUrl:'https://example.invalid/'+id,detailPath:'/listings/'+id,sourceLabel:'公開來源',date:'2020-01-01T00:00:00Z',dateBasis:'SOURCE_POST_RANGE',dateEarliest:null,
 match:{wishItemId:1,reasons:budget?['NAME','BUDGET']:['NAME'],score:budget?100:80}};
}
const group=(id,name,items,total=items.length,maxPrice=null)=>({wish:{id,name,maxPrice,priceCurrency:'TWD',wishlist:{id:2,title:'合成願望清單'}},total,items});
const answer=(groups=[])=>({complete:true,generatedAt:'2020-01-01T00:00:00Z',groups});
const pair=answer([group(1,'合成顯示器願望',[product(5,'合成商品一',900,true),product(6,'合成商品二',1200,false)],3,1000),group(2,'合成未配對願望',[])]);
const birthday={id:72,name:null,nicknames:'合成暱稱好友',avatarUrl:null,birthday:'2000-12-24T00:00:00.000Z',nextBirthday:'2026-12-24T00:00:00.000Z'};
const ok=(body)=>({status:200,body});
const defaults={ [matches]:[ok(answer())],[birthdays]:[ok([])] };
const reads={ '/api/users/me':user, '/api/chat/unread':{unreadCount:0} };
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
async function setupCase(name,width,responses=defaults) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'zh-TW',timezoneId:'America/Los_Angeles'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','zh-TW');
        if(localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{origin,fixtureAuth,user});
    const queues=Object.fromEntries(Object.entries(responses).map(([k,v])=>[k,[...v]]));
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && headers.authorization!=='Bearer '+fixtureAuth)||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if (!u.search && path==='/api/source-leads/summary'&&!headers.authorization){
        entry.status=200;return route.fulfill({json:{enabled:true,count:0}});
      }
      const reply=!u.search&&headerFixture(headers)&&queues[path]?.shift();
      if(reply){
        entry.status=reply.status;if(reply.gate)await reply.gate;
        return route.fulfill({status:reply.status,json:reply.body});
      }
      if (!u.search && headerFixture(headers) && Object.hasOwn(reads,path)) {
        entry.status=200;return route.fulfill({json:reads[path]});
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
function assertReads(record,responses) {
 for(const [path,list] of Object.entries(responses))assert.deepEqual(record.requests.filter(r=>r.path===path).map(r=>r.status),list.map(r=>r.status));
 for(const path of [...Object.keys(reads),'/api/source-leads/summary'])assert(record.requests.some(r=>r.path===path));
}
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===404||x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'歡迎回來。'));await shown(heading(page,'先留下你的第一個願望'));await shown(page.getByText('近期沒有好友生日。',{exact:true}));clean(record);assertReads(record,defaults);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses);
    try {
      await run({page,snap,record});
      assertReads(record,responses);
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}
const plain=(p,t)=>p.getByText(t,{exact:true});
const noBirthdays='近期沒有好友生日。';
const first='先留下你的第一個願望';
const reminder=p=>p.getByRole('region',{name:'即將到來的好友生日',exact:true});
const publicLink=(scope,name)=>scope.getByRole('link',{name,exact:true});
const leap={...birthday,id:92,name:null,nicknames:null,birthday:'2000-02-29T00:00:00.000Z',nextBirthday:'2027-03-01T00:00:00.000Z'};
const withBirthdays=list=>({...defaults,[birthdays]:list.map(ok)});
const dayText=raw=>new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(raw));
qa('leap-day-fallback-is-march-first-even-in-western-timezone',390,withBirthdays([[leap]]),async({page,snap})=>{
 await page.goto(origin);
 const r=reminder(page);await shown(r);
 assert.equal(await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),'America/Los_Angeles');
 await shown(plain(r,'未設定顯示名稱'));
 await shown(plain(r,'生日：'+dayText(leap.nextBirthday)));
 assert.equal(await publicLink(r,'查看未設定顯示名稱的公開資料').getAttribute('href'),'/users/92/profile');
 assert.equal(await publicLink(r,'查看未設定顯示名稱的公開願望').getAttribute('href'),'/users/92/wishlists');
 await r.scrollIntoViewIfNeeded();await snap('march-first');
});
qa('invalid-and-duplicate-birthday-data-are-not-empty-or-partially-rendered',390,
 withBirthdays([[{...leap,nextBirthday:'2027-02-28T00:00:00.000Z'}],[birthday,birthday],[birthday]]),async({page,snap})=>{
 await page.goto(origin);
 const failure=page.getByRole('alert').filter({hasText:'好友生日無法載入或核對，不代表沒有生日提醒。'});
 const retry=button(page,'重試好友生日');
 const verifyFailure=async()=>{
  await shown(failure);
  assert.equal(await plain(page,noBirthdays).count(),0);
  assert.equal(await reminder(page).count(),0);
  assert.equal(await plain(page,'合成暱稱好友').count(),0);
 };
 await verifyFailure();
 await failure.scrollIntoViewIfNeeded();await snap('invalid-occurrence');
 const received=page.waitForResponse(r=>new URL(r.url()).pathname===birthdays);
 await retry.click();await received;await verifyFailure();
 await failure.scrollIntoViewIfNeeded();await snap('duplicate-rejected');
 await retry.click();await shown(plain(reminder(page),'合成暱稱好友').first());
 assert.equal(await failure.count(),0);
 assert.equal(await publicLink(reminder(page),'查看合成暱稱好友的公開願望').count(),1);
});
const people=Array.from({length:6},(_,i)=>({...birthday,id:101+i,name:'合成生日好友 '+(i+1),nicknames:null}));
qa('long-birthday-list-scrolls-inside-and-keeps-profile-and-wish-targets-distinct',980,withBirthdays([people]),async({page,snap})=>{
 await page.goto(origin);
 const r=reminder(page);await shown(r);
 assert.equal(await r.getAttribute('tabindex'),'0');
 assert(await r.evaluate(el=>el.scrollHeight>el.clientHeight));
 await r.scrollIntoViewIfNeeded();
 await r.focus();
 assert(await r.evaluate(el=>document.activeElement===el));
 const before=await page.evaluate(()=>scrollY);
 await page.keyboard.press('End');
 await page.waitForFunction(()=>{const x=document.querySelector('[aria-label="即將到來的好友生日"]');return x&&x.scrollTop+x.clientHeight>=x.scrollHeight-2;});
 assert.equal(await page.evaluate(()=>scrollY),before);
 const profile=publicLink(r,'查看合成生日好友 6的公開資料'),wishes=publicLink(r,'查看合成生日好友 6的公開願望');
 assert.equal(await profile.getAttribute('href'),'/users/106/profile');
 assert.equal(await wishes.getAttribute('href'),'/users/106/wishlists');
 for(const link of [profile,wishes]){
  const box=await link.boundingBox();assert(box&&box.width>=44&&box.height>=44);
 }
 assert.equal(await r.getByRole('link').count(),12);
 await snap('last-row-keyboard');
});
