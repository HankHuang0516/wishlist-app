import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const port = Number(process.env.QA_PORT || 4487);
assert(Number.isInteger(port) && port > 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const output = process.env.QA_EVIDENCE || join(process.cwd(), '.qa-artifacts', 'wishes-english-sort-and-card');
const ts = '2026-12-12T00:00:00.000Z';
const path='/wishes';
const user={id:71,phoneNumber:'account:71',name:'合成訪客'};
const fixtureAuth='qa-local-fixture-only';
const accountPath='/api/native-wishes/lists', detailPath=accountPath+'/1';
const list={id:1,title:'相機願望',description:null,isPublic:false,maxItems:100,_count:{items:2}};
const list2={...list,id:2,title:'書本願望',isPublic:true,_count:{items:0}};
const w1={id:4,wishlistId:1,name:'合成鏡頭',notes:'合成詳細說明',link:null,imageUrl:null,aiStatus:'COMPLETED',price:'59',currency:'TWD',aiLink:null,maxPrice:100,priceCurrency:'TWD',isHidden:false,isPurchased:false};
const w2={...w1,id:5,name:'合成書籤',notes:null,aiStatus:'SKIPPED',price:null,maxPrice:null,isHidden:true,isPurchased:true};
const listReply={status:200,body:{items:[list,list2],nextCursor:null},path:accountPath};
const detail={status:200,body:{list,items:[w1,w2],nextCursor:null},path:detailPath};
const empty={status:200,body:{items:[],nextCursor:null},path:accountPath};
const good={account:[listReply]};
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
async function setupCase(name,width,responses=good,signedIn=true) {
    const context=await browser.newContext({viewport:{width,height:820},locale:'en-US'});
    const page=await context.newPage();
    const record={name,width,sourceCommit,chromium:browser.version(),executedAt:new Date().toISOString(),requests:[],blockedExternal:[],unexpected:[],pageErrors:[],consoleErrors:[],screens:[]};
    const snap=async tag=>{ const file=name+'-'+tag+'.jpg'; await page.screenshot({path:join(output,file),type:'jpeg',quality:68,animations:'disabled'});record.screens.push(file); };
    page.on('pageerror', error=>record.pageErrors.push(error.stack || error.message));
    page.on('popup', popup=>{record.unexpected.push('unexpected new window');void popup.close().catch(()=>{});});
    page.on('console', message=>{ if (message.type()==='error') record.consoleErrors.push({text:message.text(),url:message.location().url}); });
    // Scope the block to each document's globals, not Playwright's sandboxed-frame probe.
    await context.addInitScript(({signedIn,origin,fixtureAuth,user})=>{
      Object.defineProperty(navigator,'serviceWorker',{value:undefined});
      if(window===window.top) {
        localStorage.setItem('user-locale','en-US');
        if(signedIn&&localStorage.getItem('wishlist.auth.session.v1')===null)
          localStorage.setItem('wishlist.auth.session.v1',JSON.stringify({version:1,api:origin+'/api',token:fixtureAuth,user}));
      }
    },{signedIn,origin,fixtureAuth,user});
    const pending=[...responses.account];
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()), path=u.pathname;
      if (u.origin!==origin) {record.blockedExternal.push(req.method()+' '+u.origin);return route.abort('blockedbyclient');}
      const headers=req.headers();
      if (req.method()!=='GET'||(headers.authorization && (!signedIn || headers.authorization!=='Bearer '+fixtureAuth))||headers.cookie) {
        record.unexpected.push('unexpected method or credentials: '+req.method()+' '+path);
        return route.abort('blockedbyclient');
      }
      if (path==='/analytics-frame.html') return route.fulfill({contentType:'text/html',body:'<!doctype html><title>QA analytics disabled</title>'});
      if (!path.startsWith('/api/')) return route.continue();
      const entry={method:req.method(),path,query:Object.fromEntries(u.searchParams)};
      record.requests.push(entry);
      if ((path===accountPath||path===detailPath) && headerFixture(headers)) {
        const reply=pending.shift();
        if (!reply || u.search!==(reply.search||'') || reply.path!==path) {record.unexpected.push('unexpected history read or cursor');return route.abort();}
        entry.status=reply.status;if(reply.wait)await reply.wait;
        return route.fulfill({status:reply.status,json:reply.body||{}});
      }
      if (!u.search && path==='/api/users/me' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:user});
      }
      if (!u.search && path==='/api/chat/unread' && headerFixture(headers)) {
        entry.status=200;return route.fulfill({json:{unreadCount:0}});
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
const statuses=r=>r.requests.filter(x=>x.path===accountPath||x.path===detailPath).map(x=>x.status);
function clean(record) {
  assert.deepEqual(record.unexpected,[]);
  assert.deepEqual(record.blockedExternal,[]);
  assert.deepEqual(record.pageErrors,[]);
  assert.deepEqual(record.consoleErrors.filter(({text,url})=>!record.requests.some(x=>
    (x.status===401||x.status===400||x.status===403||x.status===503)&&new URL(url).origin===origin&&new URL(url).pathname===x.path&&text.includes(String(x.status)))),[]);
}
async function warmup() {
  const {page,context,record}=await setupCase('warmup',390,good);
  warmupRecord=record;
  try {
    page.setDefaultTimeout(90000);
    await page.goto(origin+path,{timeout:90000});await shown(heading(page,'My wishes'));await shown(page.getByText('相機願望',{exact:true}).filter({visible:true}));clean(record);assert.deepEqual(statuses(record),[200]);record.result='PASS';
  } catch(e){console.error(JSON.stringify({requests:record.requests,pageErrors:record.pageErrors,unexpected:record.unexpected,consoleErrors:record.consoleErrors,page:(await page.locator('body').innerText()).slice(0,1600)}));throw e;} finally {await context.close();}
}
function qa(name,width,responses,run,signedIn=true) {
  test(name,{timeout:45000},async()=>{
    const {page,context,snap,record}=await setupCase(name,width,responses,signedIn);
    try {
      await run({page,snap,record});
      assert.deepEqual(statuses(record),responses.account.map(r=>r.status));
      clean(record);
      record.result='PASS';
    } catch (error) {
      record.result='FAIL';record.error=error.message;
      await snap('failure').catch(()=>{});throw error;
    } finally {evidence.push(record);await context.close();}
  });
}




const plain=(p,t)=>p.getByText(t,{exact:true});
const link=(p,n)=>p.getByRole('link',{name:n,exact:true});
const main=p=>p.getByRole('main');
const listA={...list,title:'B Camera'}, listB={...list2,title:'A Books'};
const lists={status:200,path:accountPath,body:{items:[listA,listB],nextCursor:null}};
const open=async p=>{await p.goto(origin+path);await shown(heading(main(p),'My wishes'));};
qa('english-guest-keeps-valid-list-but-not-duplicate-selection',390,{account:[]},async({page,snap,record})=>{
 for(const [query,next] of [['?list=1','/wishes?list=1'],['?list=1&list=2','/wishes']]){
  await page.goto(origin+path+query);
  await shown(heading(main(page),'My wishes'));
  const signin=main(page).locator('a[href^="/login?next="]');
  await shown(signin);
  const url=new URL(await signin.getAttribute('href'),origin);
  assert.equal(url.searchParams.get('next'),next);
  assert.equal(await button(main(page),'Create wishlist').count(),0);
 }
 assert.deepEqual(record.requests,[]);
 await snap('ambiguous-selection-does-not-carry-through-sign-in');
},false);

qa('english-list-sort-and-case-insensitive-filter-stay-local',980,{account:[lists]},async({page,snap,record})=>{
 await open(page);await shown(heading(main(page),listB.title));
 const sort=page.getByRole('combobox',{name:'List order',exact:true});
 const filter=page.getByRole('textbox',{name:'Search loaded lists',exact:true});
 const order=()=>main(page).getByRole('article').getByRole('heading').allTextContents();
 assert.equal(await sort.inputValue(),'newest');
 assert.deepEqual(await order(),[listB.title,listA.title]);
 await sort.selectOption({label:'Oldest first'});assert.deepEqual(await order(),[listA.title,listB.title]);
 await sort.selectOption({label:'Name'});assert.deepEqual(await order(),[listB.title,listA.title]);
 await filter.fill('b cAmErA');assert.deepEqual(await order(),[listA.title]);
 await shown(plain(main(page),'Private · 2 wishes · Limit 100 per list'));
 await snap('case-insensitive-filter');
 await filter.clear();assert.deepEqual(await order(),[listB.title,listA.title]);
 await shown(plain(main(page),'Public · 0 wishes · Limit 100 per list'));
 assert.deepEqual(statuses(record),[200]);
});

const first={...w1,name:'QA Lens',notes:'QA first line\nQA second line',link:'https://example.invalid/qa-lens'};
const other={...w2,name:'QA Bookmark'};
qa('english-private-wish-notes-and-action-visibility',390,{account:[lists,{
 ...detail,body:{list:listA,items:[first,other],nextCursor:null}
}]},async({page,snap,record})=>{
 await open(page);await button(page,'View “B Camera”').click();
 await shown(heading(main(page),first.name));
 const a=heading(main(page),first.name).locator('xpath=ancestor::article');
 const b=heading(main(page),other.name).locator('xpath=ancestor::article');
 await shown(plain(main(page),'Private list: visible only to you · 2/100'));
 const notes=a.getByText('Details and notes',{exact:true});
 assert.equal(await a.locator('details').evaluate(el=>el.open),false);
 await notes.press('Enter');
 assert.equal(await a.locator('details').evaluate(el=>el.open),true);
 assert.equal(await a.locator('details p').textContent(),first.notes);
 const reference=link(a,'Reference product link');
 await shown(reference);
 assert.equal(await reference.getAttribute('href'),'https://example.invalid/qa-lens');
 assert.equal(await reference.getAttribute('target'),'_blank');
 assert.equal(await reference.getAttribute('rel'),'noopener noreferrer');
 const nearby=link(a,'Find nearby matching items');
 assert.equal(await nearby.getAttribute('href'),'/explore?wish='+first.id);
 assert.equal(await link(b,'Find nearby matching items').count(),0);
 await shown(button(b,'Unhide wish'));await shown(button(b,'Undo completion'));
 await notes.scrollIntoViewIfNeeded();await snap('private-notes-and-reference-link');
 await button(page,'Back to lists').click();await shown(heading(main(page),listA.title));
 assert.deepEqual(statuses(record),[200,200]);
});
