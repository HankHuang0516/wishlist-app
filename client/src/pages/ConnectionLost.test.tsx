import {act,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter,Route,Routes} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {AuthContext} from '../context/AuthContext';
import ExploreDiscoveryPage from './ExploreDiscoveryPage';
import PublicProductPage from './PublicProductPage';
import PublicListingPage from './PublicListingPage';
import {makeListing} from '../__tests__/fixtures/marketplace';
import {OfflineLine} from '../components/ConnectionLine';
import {api as send} from '../lib/marketplaceApi';

// The real request code runs here; only the network itself is replaced.
const uuid='12345678-1234-4234-8234-000000000001',other='12345678-1234-4234-8234-000000000002';
const item=(id:string,title:string)=>({kind:'source',id,key:'source:'+id,title,description:'',mainId:'electronics',subId:'monitors',price:900,priceText:'NT$ 900',currency:'TWD',priceUnitVerified:true,thumbnailUrl:null,photos:[],county:'臺南市',district:'',condition:'USED',sourceLabel:'公開來源',stockStatus:'UNCONFIRMED',date:'2026-11-11T00:00:00Z',dateBasis:'PUBLISHED',dateEarliest:null,canonicalUrl:'https://example.com/a'});
const list=(...items:ReturnType<typeof item>[])=>({items,total:items.length,nextCursor:null as string|null,snapshot:'a'.repeat(64),complete:true,generatedAt:'2026-11-11T00:00:00Z',unknownPriceExcluded:false,counts:{listing:0,source:items.length,external:0},categories:[],counties:['臺南市']});
const listing=()=>({...makeListing('二手檯燈'),id:uuid,version:1});
const say=(status:number,body:unknown={})=>new Response(JSON.stringify(body),{status});
const offline=()=>{throw new TypeError('Failed to fetch');};
let network:(path:string)=>Response|Promise<Response>,asked:string[];
const guest={token:null,user:null,isAuthenticated:false,login:vi.fn(),logout:vi.fn(),refreshUser:vi.fn()};
const view=(path:string)=><MemoryRouter initialEntries={[path]}><AuthContext.Provider value={guest as never}><Routes><Route path="/explore" element={<ExploreDiscoveryPage/>}/><Route path="/products/:kind/:id" element={<PublicProductPage/>}/><Route path="/listings/:id" element={<PublicListingPage/>}/></Routes></AuthContext.Provider></MemoryRouter>;
const pass=(ms=0)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
const reads=(part:string)=>asked.filter(p=>p.includes(part)).length;
beforeEach(()=>{vi.useFakeTimers();localStorage.clear();localStorage.setItem('user-locale','zh-TW');asked=[];network=()=>say(200,list(item(uuid,'藍色檯燈')));
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{const path=String(url).replace(/^.*\/api(?=\/)/,'');if(!/^\/(discovery|listings)\b/.test(path))return say(200,{});asked.push(path);return network(path);}));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();localStorage.clear();});

const lost='連線不穩，正在重新連線',kept='現在連不上，商品還在。連線恢復後會自動更新',fresh='現在連不上，連線恢復後會自動載入',gone='這件商品已下架或不再公開',unreadable='這件商品現在讀不到';
const area=(value:string)=>fireEvent.change(screen.getByRole('combobox',{name:'地區'}),{target:{value}});

describe('the product list',()=>{
 it('recovers by itself after a time-out, and after 502',async()=>{
  let tries=0;network=()=>++tries===1?new Promise<Response>(()=>{}):tries===2?say(502):say(200,list(item(uuid,'藍色檯燈')));
  render(view('/explore'));await pass(10_000);expect(screen.getByText(lost)).toBeInTheDocument();await pass(1_000);await pass(3_000);
  expect(screen.getByText('藍色檯燈')).toBeInTheDocument();expect(screen.queryByText(lost)).toBeNull();expect(tries).toBe(3);
 });
 it('keeps what is shown, says so, and catches up when the browser is online again',async()=>{
  network=()=>say(200,{...list(item(uuid,'藍色檯燈')),total:2,counts:{listing:0,source:2,external:0},nextCursor:'next'});
  render(view('/explore'));await pass();network=offline;fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));await pass(12_000);
  expect(screen.getByText('藍色檯燈')).toBeInTheDocument();expect(screen.getByText(kept)).toBeInTheDocument();
  network=()=>say(200,{...list(item(other,'木頭書架')),total:2,counts:{listing:0,source:2,external:0}});
  await act(async()=>{window.dispatchEvent(new Event('online'));await vi.advanceTimersByTimeAsync(0);});
  expect(screen.getByText('木頭書架')).toBeInTheDocument();expect(screen.getByText('藍色檯燈')).toBeInTheDocument();expect(screen.queryByText(kept)).toBeNull();
 });
 it('never shows the earlier list, or「沒有」, for other conditions; back on the first ones it is still there',async()=>{
  render(view('/explore'));await pass();network=offline;area('臺南市');await pass(12_000);
  expect(screen.queryByText('藍色檯燈')).toBeNull();expect(screen.getByRole('alert')).toHaveTextContent(fresh);expect(screen.queryByText('換個條件，再找找')).toBeNull();
  area('');await pass(12_000);expect(screen.getByText('藍色檯燈')).toBeInTheDocument();expect(screen.getByRole('status')).toHaveTextContent(kept);
  network=()=>say(200,list());await pass(30_000);expect(screen.getByText('換個條件，再找找')).toBeInTheDocument();
 });
 it('drops the tries and the late answer of earlier conditions',async()=>{
  let late!:(r:Response)=>void;network=()=>new Promise<Response>(r=>{late=r;});render(view('/explore'));await pass();const old=late;
  network=()=>say(200,list(item(other,'木頭書架')));area('');fireEvent.click(screen.getByRole('button',{name:/高CP激推/}));await pass();
  old(say(200,list(item(uuid,'過時商品'))));await pass(60_000);expect(screen.queryByText('過時商品')).toBeNull();expect(screen.getByText('木頭書架')).toBeInTheDocument();expect(asked).toHaveLength(2);
 });
});
describe.each([['an item in the address of the list','/explore?open='+encodeURIComponent('source:'+uuid)],['a product page','/products/source/'+uuid],['a listing page','/listings/'+uuid]])('%s',(_name,path)=>{
 const own=path.startsWith('/listings')?'/listings/':'/discovery/products/';
 const one=(answer:()=>Response)=>{network=p=>p.includes(own)?answer():say(200,list(item(other,'木頭書架')));};
 it('opens by itself once the connection is back, and is never called taken down before that',async()=>{
  one(offline);render(view(path));await pass();expect(screen.getByText(lost)).toBeInTheDocument();await pass(12_000);expect(screen.getByText(fresh)).toBeInTheDocument();expect(document.body.textContent).not.toMatch(/下架|停止/);
  one(()=>say(200,own==='/listings/'?listing():list(item(uuid,'二手檯燈'))));await pass(30_000);expect(screen.getAllByText('二手檯燈').length).toBeGreaterThan(0);expect(screen.queryByText(fresh)).toBeNull();
 });
 it.each([[404,gone,1],[410,gone,1],[500,unreadable,4]])('after %i it says %s and asks no more than it should',async(status,words,times)=>{
  one(()=>say(status));render(view(path));await pass();await pass(60_000);expect(screen.getByText(words)).toBeInTheDocument();expect(reads(own)).toBe(times);
 });
 it('opens by itself when a later try after a server error works',async()=>{
  one(()=>say(500));render(view(path));await pass();await pass();expect(screen.getByText(unreadable)).toBeInTheDocument();
  one(()=>say(200,own==='/listings/'?listing():list(item(uuid,'二手檯燈'))));await pass(1_000);expect(screen.getAllByText('二手檯燈').length).toBeGreaterThan(0);expect(screen.queryByText(unreadable)).toBeNull();
 });
 it('says the same in English',async()=>{
  localStorage.setItem('user-locale','en-US');one(offline);render(view(path));await pass();await pass(12_000);expect(screen.getByText('Can’t connect. This will load when you’re back online')).toBeInTheDocument();
 });
});
it('a listing being read again stays on the page while the connection is down, and leaves only when it is gone',async()=>{
 network=()=>say(200,listing());render(view('/listings/'+uuid));await pass();const again=()=>fireEvent.click(screen.getByRole('button',{name:'重新載入商品'}));
 network=offline;again();await pass(12_000);expect(screen.getByRole('heading',{name:'二手檯燈'})).toBeInTheDocument();expect(screen.getByText(kept)).toBeInTheDocument();
 network=()=>say(500);await pass(30_000);expect(screen.getByRole('heading',{name:'二手檯燈'})).toBeInTheDocument();expect(screen.getByText(unreadable)).toBeInTheDocument();
 network=()=>say(404);again();await pass();expect(screen.getByRole('heading',{name:gone})).toBeInTheDocument();expect(screen.queryByText('二手檯燈')).toBeNull();
});
it('any page says it is offline in one small line, and leaves it to a page that says more',async()=>{
 const net=vi.spyOn(navigator,'onLine','get').mockReturnValue(true),go=(on:boolean)=>act(async()=>{net.mockReturnValue(on);window.dispatchEvent(new Event(on?'online':'offline'));await vi.advanceTimersByTimeAsync(0);});
 const page=render(<OfflineLine/>);expect(screen.queryByRole('status')).toBeNull();await go(false);expect(screen.getByText('現在沒有網路')).toBeInTheDocument();await go(true);expect(screen.queryByText('現在沒有網路')).toBeNull();page.unmount();
 network=()=>say(200,listing());render(<><OfflineLine/>{view('/listings/'+uuid)}</>);await pass();network=offline;await go(false);expect(screen.getByText('現在沒有網路')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'重新載入商品'}));await pass(12_000);expect(screen.getByText(kept)).toBeInTheDocument();expect(screen.queryByText('現在沒有網路')).toBeNull();net.mockRestore();
});
it('a change is sent once, whatever happens to it',async()=>{
 const sent=vi.fn();vi.stubGlobal('fetch',async()=>{sent();return offline();});
 for(const method of ['POST','PUT','PATCH','DELETE'])await send('fixture','/product-interest',{method,body:'{}'}).catch(()=>undefined);
 await pass(120_000);expect(sent).toHaveBeenCalledTimes(4);
});
// Last: this wait is kept for the whole page, so every read after it would wait too.
it('the list waits as the server says on 429',async()=>{
 network=()=>new Response('{"errorCode":"RATE_LIMIT_EXCEEDED"}',{status:429,headers:{'Retry-After':'90'}});render(view('/explore'));await pass(60_000);
 expect(asked).toHaveLength(1);expect(screen.getByRole('button',{name:/請等候/})).toBeDisabled();
});
