import {describe,it,expect,vi,afterEach,beforeEach} from 'vitest';
import {render,screen,fireEvent,cleanup,act,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import SourceLeadMapPage,{currentLead,mapPoint} from './SourceLeadMapPage';
import {makeSourceLead} from '../__tests__/fixtures/sourceLead';
const auth=vi.hoisted(()=>({token:null as string|null,user:{id:1}}));
vi.mock('../context/AuthContext',()=>({useAuth:()=>auth}));
const dates=()=>({checkedAt:new Date().toISOString(),postedEarliestAt:new Date(Date.now()-86400000).toISOString(),postedLatestAt:new Date(Date.now()-86400000).toISOString()});
const lead=(id='a')=>({...makeSourceLead(id==='a'?1:2),...dates(),title:'來源 '+id});
let originalLocale:string|null;
beforeEach(()=>{originalLocale=localStorage.getItem('user-locale');localStorage.setItem('user-locale','zh-TW')});
afterEach(()=>{auth.token=null;sessionStorage.clear();cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();vi.useRealTimers();if(originalLocale===null)localStorage.removeItem('user-locale');else localStorage.setItem('user-locale',originalLocale)});
const page=(items= [lead()],nextCursor:string|null=null)=>({ok:true,status:200,json:async()=>({enabled:true,items,nextCursor})});
// The summary the server would give for these leads, and a public backend that serves it with a paged list.
const summary=(leads=[lead()])=>{const points=new Map<string,{id:string;latitude:number;longitude:number;count:number;publicPlaceName:string|null}>();for(const l of leads){const key=l.latitude+','+l.longitude,point=points.get(key);if(point)point.count++;else points.set(key,{id:l.id,latitude:l.latitude!,longitude:l.longitude!,count:1,publicPlaceName:l.publicPlaceName});}return {ok:true,status:200,json:async()=>({enabled:true,total:leads.length,points:[...points.values()]})};};
const backend=(all=[lead()],size=25)=>vi.fn(async(url:string,_init?:RequestInit)=>{const u=new URL(url,'https://example.invalid');
 if(u.pathname.endsWith('/source-leads/map'))return summary(all);
 if(u.pathname.endsWith('/source-leads')){const bbox=u.searchParams.get('bbox')?.split(',').map(Number);const pool=bbox?all.filter(l=>l.longitude!>=bbox[0]&&l.longitude!<=bbox[2]&&l.latitude!>=bbox[1]&&l.latitude!<=bbox[3]):all;const cursor=u.searchParams.get('cursor'),start=cursor?pool.findIndex(l=>l.id===cursor)+1:0,items=pool.slice(start,start+size);return page(items,start+size<pool.length?items[items.length-1].id:null);}
 const one=all.find(l=>u.pathname.endsWith('/source-leads/'+l.id));return one?{ok:true,status:200,json:async()=>one}:{ok:false,status:404,json:async()=>({})};});
const paths=(f:{mock:{calls:unknown[][]}})=>f.mock.calls.map(call=>String(call[0]).replace(/^.*\/api/,''));
describe('existing card → contact seller → contextual Wishlist AI chat',()=>{
 it('leaves freshness to the server (no passive expiry) but rejects impossible dates; concrete WGS84 projections',()=>{expect(currentLead(lead())).toBe(true);expect(currentLead({...lead(),checkedAt:new Date(Date.now()-49*3600000).toISOString()})).toBe(true);expect(currentLead({...lead(),postedEarliestAt:new Date(Date.now()-100*86400000).toISOString()})).toBe(true);expect(currentLead({...lead(),checkedAt:new Date(Date.now()+3600000).toISOString()})).toBe(false);expect(currentLead({...lead(),postedEarliestAt:new Date(Date.now()+3600000).toISOString()})).toBe(false);const p=mapPoint(23,120.2);expect(p.x).toBeGreaterThan(0);expect(p.y).toBeGreaterThan(0);});
 it('reads every place in one summary and the list a page at a time, keeping anonymous contact behind login',async()=>{const a=lead('a'),b=lead('b'),f=backend([a,b],1);vi.stubGlobal('fetch',f);render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await screen.findByText('2 件商品，分布在 1 個地點');
  expect(paths(f)).toEqual(['/source-leads/map','/source-leads?presentation=1&photos=2&approximate=1']);expect(screen.getByText('2件')).toBeTruthy();
  expect(screen.getByRole('button',{name:'查看 '+a.title})).toBeTruthy();expect(screen.queryByRole('button',{name:'查看 '+b.title})).toBeNull();
  expect(screen.getByRole('button',{name:'聯絡賣家'})).toBeTruthy();expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'載入更多商品（已顯示 1／2 件）'}));await screen.findByRole('button',{name:'查看 '+b.title});
  expect(paths(f)[2]).toBe('/source-leads?presentation=1&photos=2&approximate=1&cursor='+a.id);expect(f).toHaveBeenCalledTimes(3);expect(screen.queryByRole('button',{name:/載入更多商品/})).toBeNull();
  expect(screen.getByText('2 件商品，分布在 1 個地點')).toBeTruthy();
  expect(f.mock.calls.every(call=>call[1]!.credentials==='omit'&&!(call[1]!.headers as Record<string,string>).Authorization&&!call[1]!.body)).toBe(true);});
 it('read failure never invents zero qualified goods',async()=>{vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false}));render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await screen.findByRole('alert');expect(screen.queryByText('0 件商品，分布在 0 個地點')).toBeNull();});
 it('a place on the map opens its first lead even when the list has not reached it',async()=>{
  const a=lead('a'),b={...lead('b'),latitude:25.04,longitude:121.55,publicPlaceName:'另一個公開地點'},f=backend([a,b],1);vi.stubGlobal('fetch',f);render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);
  await screen.findByText('2 件商品，分布在 2 個地點');expect(screen.getByRole('heading',{name:a.title})).toBeTruthy();expect(screen.queryByRole('button',{name:'查看 '+b.title})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'另一個公開地點'}));await screen.findByRole('heading',{name:b.title});
  expect(paths(f)[2]).toContain('/source-leads/map');expect(paths(f)[3]).toContain('bbox=');
  expect((screen.getByLabelText('選擇商品') as HTMLSelectElement).value).toBe(b.id);
  expect(screen.queryByRole('button',{name:'查看 '+a.title})).toBeNull();expect(screen.getByRole('button',{name:'查看 '+b.title})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'公開地點'}));await screen.findByRole('heading',{name:a.title});
  expect(screen.queryByRole('button',{name:'查看 '+b.title})).toBeNull();});
 it('a place whose lead can no longer be read keeps the listed selection and claims nothing about it',async()=>{
  const a=lead('a'),gone={...lead('b'),latitude:25.04,longitude:121.55,publicPlaceName:'已撤下的地點'},f=backend([a],25);const places=summary([a,gone]);
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>String(url).endsWith('/source-leads/map')?places:f(url,init)));render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);
  await screen.findByText('2 件商品，分布在 2 個地點');fireEvent.click(screen.getByRole('button',{name:'已撤下的地點'}));await waitFor(()=>expect(f.mock.calls.some(call=>String(call[0]).includes(gone.id))).toBe(true));
  expect(screen.queryByRole('heading',{name:gone.title})).toBeNull();expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(await screen.findByRole('button',{name:'看全部地點'}));expect(await screen.findByRole('heading',{name:a.title})).toBeTruthy();});
});

it('county illustration shows no pickup address, distance or navigation',async()=>{vi.stubGlobal('fetch',backend([{...lead('county'),county:'桃園市',district:'桃園區',locationPrecision:'COUNTY_ILLUSTRATION',publicPlaceName:'桃園市概略示意位置',publicAddress:'桃園市（概略位置，非取貨點）'}]));render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await screen.findByText('桃園市（概略位置，非取貨點）');expect(screen.getByText('地圖上的點只是大概位置，不是取貨地點。')).toBeTruthy();expect(screen.queryByRole('link',{name:/導航/})).toBeNull();expect(screen.queryByText(/距離.*公里/)).toBeNull();});

it('uses English controls and real completeness while preserving literal source content, photos, URLs and selection',async()=>{
 localStorage.setItem('user-locale','en-US');const a={...lead('a'),title:'來源 {title} $&'},b=lead('b');const f=backend([a,b]);vi.stubGlobal('fetch',f);
 const v=render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await screen.findByText('2 items in 1 places');
 expect(screen.getByRole('heading',{name:'Second-hand items near you'})).toBeTruthy();expect(screen.getByRole('button',{name:'View '+a.title})).toBeTruthy();
 expect(screen.getByText(a.summary)).toBeTruthy();expect(screen.getByText(a.publicFacts!.sourceAccessNotice)).toBeTruthy();expect(screen.getByRole('link',{name:'View original source'})).toHaveAttribute('href',a.canonicalUrl);
 expect(screen.getByText('Photo 1 of 2')).toBeTruthy();expect(document.body).not.toHaveTextContent(/imported|contact route/);
 fireEvent.click(screen.getByRole('button',{name:'Next source image'}));expect(screen.getByText('Photo 2 of 2')).toBeTruthy();
 const before=f.mock.calls.length;localStorage.setItem('user-locale','zh-TW');v.rerender(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);
 expect(screen.getByText('第 2 張，共 2 張')).toBeTruthy();expect(f).toHaveBeenCalledTimes(before);
 fireEvent.change(screen.getByLabelText('選擇商品'),{target:{value:b.id}});expect(screen.getByRole('heading',{name:b.title})).toBeTruthy();expect(screen.getByText('第 1 張，共 2 張')).toBeTruthy();expect(f).toHaveBeenCalledTimes(before);
});

it('says in plain words what the page is, shows prices in NT$ and a 0 price as a giveaway, and keeps our own notes off it',async()=>{
 const facts=(priceText:string)=>({...lead().publicFacts!,priceText,currencyStatus:'TWD'});
 const a={...lead('a'),publicFacts:facts('1200')},b={...lead('b'),publicFacts:facts('0')};vi.stubGlobal('fetch',backend([a,b]));
 render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await screen.findByRole('heading',{name:'附近二手商品地圖'});
 expect(screen.getByText('這些是別的網站上的商品，有沒有貨、在哪裡面交，請先問賣家。')).toBeVisible();
 expect(await screen.findAllByText('NT$ 1,200')).toHaveLength(2);expect(screen.getByText('免費贈送')).toBeVisible();
 expect(document.body).not.toHaveTextContent(/線索|達成率|圖文權利|收訊路由|未外送|已收錄/);
});

it('offers the next page in English and says how much of the list is shown',async()=>{
 localStorage.setItem('user-locale','en-US');vi.stubGlobal('fetch',backend([lead('a'),lead('b')],1));render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);
 expect(await screen.findByRole('button',{name:'Load more items (showing 1 of 2)'})).toBeEnabled();
});

it('pauses failed reads across timers and foreground changes, then recovers only through explicit public GET',async()=>{
 vi.useFakeTimers();let failing=true;const good=backend(),f=vi.fn(async(url:string,init?:RequestInit)=>{if(failing)throw new Error('private diagnostic fixture');return good(url,init)});vi.stubGlobal('fetch',f);
 render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await act(async()=>{});
 expect(screen.getByRole('alert')).toHaveTextContent('不代表沒有商品');expect(screen.queryByText('讀取中…')).toBeNull();expect(screen.queryByText('private diagnostic fixture')).toBeNull();
 failing=false;await act(async()=>{await vi.advanceTimersByTimeAsync(90000);document.dispatchEvent(new Event('visibilitychange'))});expect(f).toHaveBeenCalledTimes(2);
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'重新讀取商品'}))});expect(screen.getByText('1 件商品，分布在 1 個地點')).toBeTruthy();expect(screen.queryByRole('alert')).toBeNull();expect(f).toHaveBeenCalledTimes(4);
 expect(f.mock.calls.every(call=>!(call[1] as RequestInit)?.body)).toBe(true);
});

it('keeps the list current by reading again only the summary and the pages on screen',async()=>{
 vi.useFakeTimers();const all=[lead('a'),lead('b'),{...lead('b'),id:'11111111-1111-4111-8111-000000000003',title:'來源 c'}],f=backend(all,1);vi.stubGlobal('fetch',f);
 render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await act(async()=>{});expect(f).toHaveBeenCalledTimes(2);
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'載入更多商品（已顯示 1／3 件）'}))});expect(f).toHaveBeenCalledTimes(3);expect(screen.getByRole('button',{name:'載入更多商品（已顯示 2／3 件）'})).toBeTruthy();
 all[1]={...all[1],title:'來源 b 已更新'};await act(async()=>{await vi.advanceTimersByTimeAsync(30000)});
 expect(paths(f).slice(3)).toEqual(['/source-leads/map','/source-leads?presentation=1&photos=2&approximate=1','/source-leads?presentation=1&photos=2&approximate=1&cursor='+all[0].id]);
 expect(screen.getByRole('button',{name:'查看 來源 b 已更新'})).toBeTruthy();expect(screen.getByRole('button',{name:'載入更多商品（已顯示 2／3 件）'})).toBeTruthy();
});

it('rejects repeated cursors and malformed source pages without claiming partial or zero results',async()=>{
 const a=lead(),f=vi.fn(async(url:string,_init?:RequestInit)=>String(url).endsWith('/source-leads/map')?summary([a,lead('b')]):page([a],a.id));vi.stubGlobal('fetch',f);const v=render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:'載入更多商品（已顯示 1／2 件）'}));await screen.findByRole('alert');expect(f).toHaveBeenCalledTimes(3);
 expect(screen.queryByRole('heading',{name:a.title})).toBeNull();expect(screen.queryByText(/件商品，分布在/)).toBeNull();
 f.mockResolvedValue({ok:true,status:200,json:async()=>({items:[],nextCursor:null})} as never);fireEvent.click(screen.getByRole('button',{name:'重新讀取商品'}));await waitFor(()=>expect(f).toHaveBeenCalledTimes(5));expect(screen.getByRole('alert')).toBeTruthy();expect(screen.queryByText(/件商品，分布在/)).toBeNull();v.unmount();
});

it('refuses a summary whose places do not add up to its total',async()=>{
 const a=lead();vi.stubGlobal('fetch',vi.fn(async(url:string)=>String(url).endsWith('/source-leads/map')?{ok:true,status:200,json:async()=>({enabled:true,total:5,points:[{id:a.id,latitude:23,longitude:120.2,count:1,publicPlaceName:'公開地點'}]})}:page([a])));
 render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await screen.findByRole('alert');expect(screen.queryByText(/件商品，分布在/)).toBeNull();expect(screen.queryByRole('heading',{name:a.title})).toBeNull();
});

it('aborts an unfinished public read on departure and ignores its late result',async()=>{
 const pending:((value:unknown)=>void)[]=[];const f=vi.fn((_url:string,_init:RequestInit)=>new Promise(r=>{pending.push(r)}));vi.stubGlobal('fetch',f);
 const v=render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);expect(screen.getByText('讀取中…')).toBeTruthy();expect(f).toHaveBeenCalledTimes(2);const signals=f.mock.calls.map(call=>call[1].signal!);v.unmount();expect(signals.every(signal=>signal.aborted)).toBe(true);await act(async()=>{pending[0](summary());pending[1](page())});
});

it('observes Retry-After without automatically resuming when the wait expires',async()=>{
 vi.useFakeTimers();let limited=true;const good=backend(),f=vi.fn(async(url:string,init?:RequestInit)=>limited?{ok:false,status:429,headers:new Headers({'Retry-After':'2'}),json:async()=>({errorCode:'RATE_LIMIT_EXCEEDED'})}:good(url,init));vi.stubGlobal('fetch',f);
 render(<MemoryRouter><SourceLeadMapPage/></MemoryRouter>);await act(async()=>{});const button=screen.getByRole('button',{name:'重新讀取商品'});expect(button).toBeDisabled();const calls=f.mock.calls.length;
 limited=false;await act(async()=>{await vi.advanceTimersByTimeAsync(3000)});expect(button).toBeEnabled();expect(f).toHaveBeenCalledTimes(calls);await act(async()=>fireEvent.click(button));expect(screen.getByText('1 件商品，分布在 1 個地點')).toBeTruthy();
});

import { clusterMapPoints, placeCountLabels, MAP_VIEW } from '../lib/sourceLeadMap';
describe('map framing, clustering and labels (#1190)', () => {
  const place = (id: string, latitude: number, longitude: number, count: number, publicPlaceName: string) =>
    ({ id, latitude, longitude, count, publicPlaceName });
  const places = [
    place('11111111-1111-4111-8111-000000000001', 24.183, 120.627, 3372, '臺中市概略示意位置'),
    place('11111111-1111-4111-8111-000000000002', 24.075, 120.569, 275, '彰化縣概略示意位置'),
    place('11111111-1111-4111-8111-000000000003', 24.823, 120.949, 143, '新竹市概略示意位置'),
    place('11111111-1111-4111-8111-000000000004', 24.838, 120.995, 81, '新竹縣概略示意位置'),
    place('11111111-1111-4111-8111-000000000005', 25.032, 121.520, 1783, '臺北市概略示意位置'),
    place('11111111-1111-4111-8111-000000000006', 25.012, 121.458, 2754, '新北市概略示意位置'),
    place('11111111-1111-4111-8111-000000000007', 23.555, 119.592, 3, '澎湖縣概略示意位置'),
    place('11111111-1111-4111-8111-000000000008', 24.430, 118.320, 7, '金門縣概略示意位置'),
    place('11111111-1111-4111-8111-000000000009', 26.160, 119.950, 5, '連江縣概略示意位置'),
  ];
  it('keeps every place and item: clusters add up to the same totals, insets included', () => {
    const clusters = clusterMapPoints(places);
    expect(clusters.reduce((sum, c) => sum + c.count, 0)).toBe(places.reduce((sum, p) => sum + p.count, 0));
    expect(clusters.reduce((sum, c) => sum + c.items.length, 0)).toBe(places.length);
    expect(new Set(clusters.flatMap(c => c.items.map(i => i.id))).size).toBe(places.length);
    expect(clusters.find(c => c.region === 'kinmen')?.count).toBe(7);
    expect(clusters.find(c => c.region === 'matsu')?.count).toBe(5);
    for (const c of clusters) {
      expect(c.x).toBeGreaterThanOrEqual(MAP_VIEW.x); expect(c.x).toBeLessThanOrEqual(MAP_VIEW.x + MAP_VIEW.width);
      expect(c.y).toBeGreaterThanOrEqual(MAP_VIEW.y); expect(c.y).toBeLessThanOrEqual(MAP_VIEW.y + MAP_VIEW.height);
    }
    const taichung = clusters.find(c => c.items.some(i => i.publicPlaceName?.startsWith('臺中')));
    expect(taichung?.count).toBe(3372 + 275);
    const hsinchu = clusters.find(c => c.items.some(i => i.publicPlaceName?.startsWith('新竹市')));
    expect(hsinchu?.items.map(i => i.count).sort((a, b) => b - a)).toEqual([143, 81]);
  });
  it('count labels never cover each other', () => {
    const labels = placeCountLabels(clusterMapPoints(places), c => c.count.toLocaleString() + '件');
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i], b = labels[j];
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
    }
  });
  it('a merged dot lists its places and choosing one selects it like a dot; keyboard works', async () => {
    const a = { ...lead('a'), latitude: 24.823, longitude: 120.949, publicPlaceName: '新竹市概略示意位置' };
    const b = { ...lead('b'), latitude: 24.838, longitude: 120.995, publicPlaceName: '新竹縣概略示意位置' };
    vi.stubGlobal('fetch', backend([a, b]));
    render(<MemoryRouter><SourceLeadMapPage /></MemoryRouter>);
    await screen.findByText('2 件商品，分布在 2 個地點');
    const dot = screen.getByRole('button', { name: /新竹市概略示意位置等2個地點/ });
    fireEvent.keyDown(dot, { key: ' ' });
    const choice = await screen.findByRole('button', { name: /新竹縣概略示意位置/ });
    fireEvent.click(choice);
    expect(await screen.findByRole('heading', { name: b.title })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /關閉地點清單/ })).toBeNull();
  });
});

it('choosing a city filters the list to that city only (#1190 return)', async () => {
  const tc = { ...lead('a'), latitude: 24.183, longitude: 120.627, publicPlaceName: '臺中市概略示意位置', title: '臺中商品' };
  const kh = { ...lead('b'), latitude: 22.624, longitude: 120.321, publicPlaceName: '高雄市概略示意位置', title: '高雄商品' };
  const hc = { ...lead('b'), id: '11111111-1111-4111-8111-000000000009', latitude: 24.823, longitude: 120.949, publicPlaceName: '新竹市概略示意位置', title: '新竹商品', media: [], photoCompleteness: undefined };
  vi.stubGlobal('fetch', backend([kh, tc, hc]));
  render(<MemoryRouter><SourceLeadMapPage /></MemoryRouter>);
  await screen.findByText('3 件商品，分布在 3 個地點');
  expect(screen.getByRole('button', { name: '查看 高雄商品' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '臺中市概略示意位置' }));
  await screen.findByText('臺中市，共 1 件');
  expect(screen.getByRole('button', { name: '查看 臺中商品' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '查看 高雄商品' })).toBeNull();
  expect(screen.queryByRole('button', { name: '查看 新竹商品' })).toBeNull();
  expect(screen.getByRole('heading', { name: '臺中商品' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '新竹市概略示意位置' }));
  await screen.findByText('新竹市，共 1 件');
  expect(screen.getByRole('heading', { name: '新竹商品' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '查看 高雄商品' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '看全部地點' }));
  expect(await screen.findByRole('button', { name: '查看 高雄商品' })).toBeTruthy();
});

it('chosen city bar shows the short name, a grouped count and a one-line button (#1190 Mac)', async () => {
  const tc = { ...lead('a'), latitude: 24.183, longitude: 120.627, publicPlaceName: '臺中市概略示意位置', title: '臺中商品' };
  const kh = { ...lead('b'), latitude: 22.624, longitude: 120.321, publicPlaceName: '高雄市概略示意位置', title: '高雄商品' };
  const f = backend([kh, tc]);
  const places = { ok: true, status: 200, json: async () => ({ enabled: true, total: 3373, points: [
    { id: tc.id, latitude: tc.latitude, longitude: tc.longitude, count: 3372, publicPlaceName: tc.publicPlaceName },
    { id: kh.id, latitude: kh.latitude, longitude: kh.longitude, count: 1, publicPlaceName: kh.publicPlaceName },
  ] }) };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => String(url).endsWith('/source-leads/map') ? places : f(url, init)));
  render(<MemoryRouter><SourceLeadMapPage /></MemoryRouter>);
  await screen.findByText('3373 件商品，分布在 2 個地點');
  fireEvent.click(screen.getByRole('button', { name: '臺中市概略示意位置' }));
  await screen.findByText('臺中市，共 3,372 件');
  expect(screen.queryByText('臺中市概略示意位置，共 3372 件')).toBeNull();
  const all = screen.getByRole('button', { name: '看全部地點' });
  expect(all.className).toContain('flex-none');
  expect(all.className).toContain('whitespace-nowrap');
});
