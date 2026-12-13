import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4446);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'home-holiday-calendar');
const path='/';
const user={id:71,phoneNumber:'account:71',name:'合成訪客',maxFollowing:100,isPremium:false};
const fixtureAuth='qa-local-fixture-only';
const matches='/api/discovery/wish-matches', birthdays='/api/users/upcoming-birthdays';
const answer=(groups=[])=>({complete:true,generatedAt:'2020-01-01T00:00:00Z',groups});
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
    const context=await browser.newContext({viewport:{width,height:820},locale:responses.locale??'zh-TW',timezoneId:responses.timezone??'Asia/Taipei'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({origin,fixtureAuth,user,locale})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale',locale);
        if(localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{origin,fixtureAuth,user,locale:responses.locale??'zh-TW'});
    const queues=Object.fromEntries(Object.entries(responses).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,[...v]]));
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
 for(const [path,list] of Object.entries(responses).filter(([,v])=>Array.isArray(v)))assert.deepEqual(record.requests.filter(r=>r.path===path).map(r=>r.status),list.map(r=>r.status));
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
const readsFor=(n,locale='zh-TW',timezone='Asia/Taipei')=>({
 [birthdays]:Array.from({length:n},()=>ok([])),
 [matches]:Array.from({length:n},()=>ok(answer())),
 locale,timezone
});
const card=p=>p.locator('.home-reminders').locator(':scope > div').first();
const unknown='此年份僅列已核對的固定節日；農曆節日與清明日期待更新。';
async function asOf(page,instant,label,day,locale='zh-TW'){
 await page.clock.setFixedTime(new Date(instant));
 await page.goto(origin+'/?qa-calendar='+encodeURIComponent(instant));
 const c=card(page);
 await shown(plain(c,locale==='zh-TW'?'即將到來的節日':'Upcoming holiday'));
 await shown(plain(c,label));
 const text=new Intl.DateTimeFormat(locale,{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
 await shown(plain(c,text));
 return c;
}
qa('taiwan-calendar-keeps-festival-days-through-their-local-evening',390,readsFor(5),async({page,snap})=>{
 for(const [instant,label,day] of [
  ['2026-02-17T23:59:00+08:00','農曆新年 Lunar New Year','2026-02-17'],
  ['2026-04-05T23:50:00+08:00','清明節 Tomb Sweeping','2026-04-05'],
  ['2026-06-19T23:50:00+08:00','端午節 Dragon Boat','2026-06-19'],
  ['2026-09-25T23:50:00+08:00','中秋節 Moon Festival','2026-09-25'],
  ['2027-06-09T23:50:00+08:00','端午節 Dragon Boat','2027-06-09']
 ]){
  const c=await asOf(page,instant,label,day);
  assert.equal(await plain(c,unknown).count(),0);
  assert.equal(await c.locator('a, button').count(),0);
  if(day==='2026-02-17'||day==='2027-06-09'){
   await c.scrollIntoViewIfNeeded();await snap(day);
  }
 }
});
qa('unknown-taiwan-year-shows-fixed-days-and-a-calendar-warning',980,readsFor(3),async({page,snap})=>{
 const yearEnd=await asOf(page,'2027-12-31T23:55:00+08:00','元旦 New Year','2028-01-01');
 assert.equal(await plain(yearEnd,unknown).count(),0);
 const feb=await asOf(page,'2028-02-01T12:00:00+08:00','和平紀念日 Peace Day','2028-02-28');
 await shown(feb.getByRole('status').filter({hasText:unknown}));
 assert.equal(await plain(feb,'農曆新年 Lunar New Year').count(),0);
 const afterFebruary=await asOf(page,'2028-03-01T12:00:00+08:00',"兒童節 Children's Day",'2028-04-04');
 await shown(afterFebruary.getByRole('status').filter({hasText:unknown}));
 assert.equal(await plain(afterFebruary,'清明節 Tomb Sweeping').count(),0);
 await shown(page.getByRole('link',{name:'我的願望',exact:true}));
 assert.equal(await page.getByRole('link',{name:'拍照刊登好物',exact:true}).getAttribute('href'),'/sell');
 assert.equal(await page.getByRole('link',{name:'我的願望',exact:true}).getAttribute('href'),'/wishes');
 await afterFebruary.scrollIntoViewIfNeeded();await snap('only-fixed-days');
});
qa('us-calendar-keeps-local-thanksgiving-until-the-next-day',390,readsFor(2,'en-US','America/Los_Angeles'),async({page,snap})=>{
 const thanksgiving=await asOf(page,'2028-11-23T23:55:00-08:00','Thanksgiving','2028-11-23','en-US');
 assert.equal(await plain(thanksgiving,unknown).count(),0);
 await thanksgiving.scrollIntoViewIfNeeded();await snap('november-fourth-thursday');
 const next=await asOf(page,'2028-11-24T00:05:00-08:00','Christmas','2028-12-25','en-US');
 assert.equal(await plain(next,'Thanksgiving').count(),0);
});
