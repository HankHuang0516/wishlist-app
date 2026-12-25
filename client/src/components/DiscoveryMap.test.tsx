import {act,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import DiscoveryMap from './DiscoveryMap';
import type {DiscoveryPage,DiscoveryProduct} from '../lib/discovery';
import {ApiFailure} from '../lib/marketplaceApi';
const mocks=vi.hoisted(()=>({maps:[] as any[],fail:false}));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url',()=>({default:'/synthetic-map-worker.js'}));
vi.mock('maplibre-gl',()=>({setWorkerUrl:vi.fn(),NavigationControl:class{},Map:class{
 handlers:Record<string,()=>void>={};constructor(){if(mocks.fail)throw Error('No WebGL');mocks.maps.push(this);}
 on=(name:string,handler:()=>void)=>{this.handlers[name]=handler;};addControl=vi.fn();fitBounds=vi.fn();resize=vi.fn(()=>{this.handlers.movestart?.();this.handlers.move?.();});remove=vi.fn();
 project=vi.fn(()=>({x:120,y:150}));getBounds=()=>({getWest:()=>120,getSouth:()=>22,getEast:()=>121,getNorth:()=>24});
}}));
vi.mock('./ProductWishButton',()=>({default:()=> <button>真正願望流程由其端到端測試驗證</button>}));
vi.mock('./ProductInterest',()=>({default:()=>null}));
const oldAnimate=Element.prototype.animate;
beforeEach(()=>{
 localStorage.setItem('user-locale','zh-TW');mocks.maps=[];mocks.fail=false;
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
 Element.prototype.animate=vi.fn(()=>({finished:new Promise(()=>{}),pause:vi.fn(),play:vi.fn(),cancel:vi.fn()} as unknown as Animation));
});
afterEach(()=>{vi.useRealTimers();Element.prototype.animate=oldAnimate;vi.unstubAllGlobals();vi.restoreAllMocks();localStorage.clear();});
const items=Array.from({length:36},(_,i)=>({kind:'source',id:String(i),key:'source:'+i,title:'合成地圖商品 '+i,mainId:'main'+i%4,subId:'a',price:500,currency:'TWD',priceText:'500',priceUnitVerified:true,thumbnailUrl:'https://example.invalid/'+i,photos:[],county:'臺南市',district:'永康區',sourceLabel:'公開測試來源',mapLocation:{coordinates:[120.236+i/1000,23],precision:'PUBLIC_MEETING_POINT'}} as DiscoveryProduct));
const categories=Array.from({length:4},(_,i)=>({id:'main'+i,label:'分類 '+i,en:'Category '+i,children:[{id:'a',label:'商品',en:'Items'}]}));
// The map read carries one product and every place of the result; a stack's products come from loadStack.
const page={items:items.slice(0,1),categories,total:36,mapTotals:{located:36,unmapped:0},mapPoints:items.map(p=>({coordinates:p.mapLocation!.coordinates,count:1,previews:[p.thumbnailUrl!]})),nextCursor:null,snapshot:'s1'} as unknown as DiscoveryPage;
const at=(places:[number,number][])=>items.filter(p=>places.some(c=>c[0]===p.mapLocation!.coordinates[0]&&c[1]===p.mapLocation!.coordinates[1]));
const stackPage=(found:DiscoveryProduct[],nextCursor:string|null=null,total=found.length)=>({...page,items:found,total,mapTotals:{located:total,unmapped:0},nextCursor}) as DiscoveryPage;
let load:ReturnType<typeof vi.fn>;
beforeEach(()=>{load=vi.fn(async(places:[number,number][])=>stackPage(at(places)));});
const flush=()=>act(async()=>{});
const enter=()=>act(()=>mocks.maps[0].handlers.load());
const expand=async()=>{fireEvent.click(screen.getByRole('button',{name:'展開附近 36 件商品'}));await flush();};
it('starts collapsed, explicitly expands all36 members, and opens details only after a separate action',async()=>{
 const search=vi.fn(),open=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={open} onSearchBounds={search} initialSelection={items[0].key}/>);
 enter();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);expect(view.container.querySelector('.discovery-map-preview')).toBeNull();expect(Element.prototype.animate).not.toHaveBeenCalled();
 await expand();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 for(const p of items){fireEvent.click(screen.getByRole('button',{name:'選取商品：'+p.title,exact:true}));expect(view.container.querySelector('.discovery-map-preview strong')).toHaveTextContent(p.title);expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);}
 expect(open).not.toHaveBeenCalled();expect(search).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'查看商品詳情'}));expect(open).toHaveBeenCalledExactlyOnceWith(items[35]);
 act(()=>{mocks.maps[0].handlers.movestart();mocks.maps[0].handlers.move();});expect(search).not.toHaveBeenCalled();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);
 fireEvent.click(screen.getByRole('button',{name:'搜尋目前地圖範圍'}));expect(search).toHaveBeenCalledExactlyOnceWith([120,22,121,24]);
 expect(items[35].mapLocation!.coordinates).toEqual([120.271,23]);
});
it('offers the unchanged filtered list if WebGL cannot start, without auto-expanding products',async()=>{
 mocks.fail=true;const list=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()} onList={list}/>);
 expect(screen.getByRole('alert')).toHaveTextContent('目前無法啟動地圖底圖');expect(screen.getByRole('button',{name:'搜尋目前地圖範圍'})).toBeDisabled();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);expect(screen.getByText('地圖上 36 件商品')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'返回同條件商品列表'}));expect(list).toHaveBeenCalledOnce();
});
it('retains every expanded member and offers photo retry after an image fails',async()=>{
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 fireEvent.error(view.container.querySelector('.discovery-map-thumbnail img')!);expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 fireEvent.click(screen.getByRole('button',{name:'選取商品：合成地圖商品 0',exact:true}));expect(screen.getByRole('button',{name:'重新載入這張照片'})).toBeVisible();
});
it('respects reduced motion on both expansion and collapse, with no automatic search',async()=>{
 vi.stubGlobal('matchMedia',()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
 const search=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={search}/>);enter();await expand();
 expect(Element.prototype.animate).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'收合商品'}));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);await expand();
 fireEvent.click(screen.getByRole('button',{name:'來源與排列說明'}));expect(screen.getByRole('button',{name:'慢速重播排列'})).toBeDisabled();fireEvent(window,new Event('resize'));expect(search).not.toHaveBeenCalled();
});
it('keeps the real count and explicit recovery while tile loading never settles',async()=>{
 vi.useFakeTimers();const search=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={search}/>);
 expect(screen.getAllByRole('status').some(p=>p.textContent?.includes('底圖載入中'))).toBe(true);
 act(()=>vi.advanceTimersByTime(15000));expect(screen.getByRole('alert')).toHaveTextContent('底圖尚未完整載入');
 expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);expect(screen.getByText('地圖上 36 件商品')).toBeVisible();expect(search).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'重新載入底圖'}));expect(mocks.maps).toHaveLength(2);expect(search).not.toHaveBeenCalled();
});
it('animates collapse on blank tap, ignores a drag, and never opens details from either gesture',async()=>{
 vi.useFakeTimers();vi.stubGlobal('PointerEvent',MouseEvent);const open=vi.fn(),search=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={open} onSearchBounds={search}/>);enter();await expand();
 const canvas=view.container.querySelector('.discovery-map-canvas')!;
 fireEvent.pointerDown(canvas,{clientX:10,clientY:10});fireEvent.pointerUp(canvas,{clientX:10,clientY:80});act(()=>vi.advanceTimersByTime(300));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 fireEvent.pointerDown(canvas,{clientX:10,clientY:400});fireEvent.pointerUp(canvas,{clientX:11,clientY:400});expect(screen.getByRole('button',{name:'收合商品'})).toBeDisabled();expect(Element.prototype.animate).toHaveBeenCalled();act(()=>vi.advanceTimersByTime(280));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);expect(screen.getByRole('button',{name:'展開附近 36 件商品'})).toBeVisible();expect(open).not.toHaveBeenCalled();expect(search).not.toHaveBeenCalled();
});
it('expands only the chosen geographic stack and clears it when query data changes',async()=>{
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);
 mocks.maps[0].project.mockImplementation((coordinates:number[])=>({x:coordinates[0]<120.254?80:280,y:150}));enter();
 expect(screen.getAllByRole('button',{name:'展開附近 18 件商品'})).toHaveLength(2);fireEvent.click(screen.getAllByRole('button',{name:'展開附近 18 件商品'})[0]);await flush();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(18);
 const changed={...page,mapPoints:page.mapPoints!.slice(1),mapTotals:{located:35,unmapped:0}};view.rerender(<DiscoveryMap loadStack={load as any} page={changed} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);expect(view.container.querySelector('.discovery-map-preview')).toBeNull();
});
it('supports Escape and explicit collapse without a delayed animation reopening the stack',async()=>{
 vi.useFakeTimers();const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();fireEvent.keyDown(window,{key:'Escape'});act(()=>vi.advanceTimersByTime(300));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);await expand();fireEvent.click(screen.getByRole('button',{name:'收合商品'}));act(()=>vi.advanceTimersByTime(4000));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);
});

it('allows explicit stacks after real style readiness while truthfully reporting incomplete tiles, without reopening on late load',async()=>{
 vi.useFakeTimers();const search=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={search}/>);act(()=>mocks.maps[0].handlers['style.load']());expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);await expand();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 act(()=>vi.advanceTimersByTime(15000));expect(screen.getByRole('alert')).toHaveTextContent('底圖尚未完整載入');expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);act(()=>mocks.maps[0].handlers.load());expect(screen.queryByRole('alert')).toBeNull();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);expect(search).not.toHaveBeenCalled();expect(mocks.maps[0].fitBounds).toHaveBeenCalledTimes(1);
});

it('does not collapse after a cancelled touch gesture or a secondary-button click',async()=>{
 vi.stubGlobal('PointerEvent',MouseEvent);const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();const canvas=view.container.querySelector('.discovery-map-canvas')!;
 fireEvent.pointerDown(canvas,{clientX:20,clientY:400});fireEvent.pointerCancel(canvas);fireEvent.pointerUp(canvas,{clientX:20,clientY:400});expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 fireEvent.pointerDown(canvas,{button:2,clientX:20,clientY:400});fireEvent.pointerUp(canvas,{button:2,clientX:20,clientY:400});expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
});

it('counts every placed product of the result and points to the list for the ones without an area',async()=>{
 const list=vi.fn(),whole={...page,total:40,mapTotals:{located:36,unmapped:4},mapPoints:[{coordinates:[120.236,23],count:30,previews:['https://example.invalid/a']},{coordinates:[120.237,23],count:6,previews:[]}]} as unknown as DiscoveryPage;
 render(<DiscoveryMap loadStack={load as any} page={whole} onOpen={vi.fn()} onSearchBounds={vi.fn()} onList={list}/>);enter();
 expect(screen.getByText('地圖上 36 件商品')).toBeVisible();expect(screen.getByText(/另有 4 件沒有公開位置/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'展開附近 36 件商品'}));await flush();
 expect(load).toHaveBeenCalledExactlyOnceWith([[120.236,23],[120.237,23]],'',expect.any(AbortSignal));
 fireEvent.click(screen.getByRole('button',{name:'在商品列表查看'}));expect(list).toHaveBeenCalledOnce();
});
it('reads a large stack in batches below the ones already arranged, and recovers from a failed batch',async()=>{
 const first=items.slice(0,20),rest=items.slice(20);let fail=true;
 load=vi.fn(async(_places:[number,number][],cursor:string)=>{if(!cursor)return stackPage(first,'next',36);if(fail){fail=false;throw Error('offline');}return stackPage(rest,null,36);});
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(20);expect(screen.getAllByRole('status').some(p=>p.textContent?.includes('此堆 36 件，已載入 20 件'))).toBe(true);
 const before=new Map([...view.container.querySelectorAll<HTMLElement>('.discovery-map-thumbnail')].map(t=>[t.dataset.productKey,t.style.transform]));
 fireEvent.click(screen.getByRole('button',{name:'載入此堆更多（20 / 36）'}));await flush();
 expect(screen.getByRole('alert')).toHaveTextContent('這一堆的商品沒有讀到');expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(20);
 fireEvent.click(screen.getByRole('button',{name:'重試'}));await flush();
 expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);expect(screen.getByText('第 21–36 件')).toBeInTheDocument();
 expect(load).toHaveBeenLastCalledWith(expect.any(Array),'next',expect.any(AbortSignal));
 // The first batch keeps its arrangement; the second is added below it.
 for(const [key,transform] of before)expect(view.container.querySelector<HTMLElement>(`[data-product-key="${key}"]`)!.style.transform).toBe(transform);
 expect(screen.queryByRole('button',{name:/載入此堆更多/})).toBeNull();expect(screen.getAllByRole('status').some(p=>p.textContent?.includes('此堆 36 件 · 點地圖空白處收合'))).toBe(true);
});
it('drops a stack answer that arrives after the result changed',async()=>{
 let answer:(p:DiscoveryPage)=>void=()=>{};load=vi.fn(()=>new Promise<DiscoveryPage>(r=>{answer=r;}));
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 expect(screen.getAllByRole('status').some(p=>p.textContent?.includes('正在載入'))).toBe(true);
 view.rerender(<DiscoveryMap loadStack={load as any} page={{...page,mapPoints:page.mapPoints!.slice(1),mapTotals:{located:35,unmapped:0}} as DiscoveryPage} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);
 const signal=load.mock.calls[0][2] as AbortSignal;expect(signal.aborted).toBe(true);
 await act(async()=>answer(stackPage(items)));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);
});
it('reads a stack again after its first batch failed',async()=>{
 let fail=true;load=vi.fn(async(places:[number,number][])=>{if(fail){fail=false;throw Error('offline');}return stackPage(at(places));});
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 expect(screen.getByRole('alert')).toHaveTextContent('這一堆的商品沒有讀到');expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);
 fireEvent.click(screen.getByRole('button',{name:'重試'}));await flush();
 expect(load).toHaveBeenCalledTimes(2);expect(load).toHaveBeenLastCalledWith(expect.any(Array),'',expect.any(AbortSignal));
 expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);expect(screen.queryByRole('alert')).toBeNull();
});
it('reads a stack again from the start when it changed while it was read, and never reads on from the old cursor',async()=>{
 const first=items.slice(0,20),rest=items.slice(20);let reply:'snapshot'|'409'|'ok'='snapshot';
 load=vi.fn(async(_p:[number,number][],cursor:string)=>{if(!cursor)return stackPage(first,'next',36);if(reply==='409')throw new ApiFailure('changed',409,'DISCOVERY_RESULTS_CHANGED');return reply==='snapshot'?{...stackPage(rest,null,36),snapshot:'s2'}:stackPage(rest,null,36);});
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 for(const kind of ['snapshot','409'] as const){
  reply=kind;fireEvent.click(screen.getByRole('button',{name:'載入此堆更多（20 / 36）'}));await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('這一堆的商品剛有更新，請重新載入這一堆。');expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(20);
  const calls=load.mock.calls.length;fireEvent.scroll(view.container.querySelector('.discovery-map-canvas-scroll')!);await flush();expect(load).toHaveBeenCalledTimes(calls);
  fireEvent.click(screen.getByRole('button',{name:'重新載入這一堆'}));await flush();
  expect(load).toHaveBeenLastCalledWith(expect.any(Array),'',expect.any(AbortSignal));expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(20);expect(screen.queryByRole('alert')).toBeNull();
 }
 reply='ok';fireEvent.click(screen.getByRole('button',{name:'載入此堆更多（20 / 36）'}));await flush();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
});
it('stops a stack read when the stack starts closing',async()=>{
 const first=items.slice(0,20);let signal:AbortSignal|undefined;
 load=vi.fn((_p:[number,number][],cursor:string,s:AbortSignal)=>cursor?(signal=s,new Promise<DiscoveryPage>(()=>{})):Promise.resolve(stackPage(first,'next',36)));
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 fireEvent.click(screen.getByRole('button',{name:'載入此堆更多（20 / 36）'}));await flush();expect(signal?.aborted).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'收合商品'}));await flush();expect(signal?.aborted).toBe(true);expect(view.container.querySelectorAll('.discovery-map-thumbnail').length).toBeLessThanOrEqual(20);
});
it('reads the places again when a shown place leaves the map, but only once no stack is open',async()=>{
 const stale=vi.fn(),view=render(<DiscoveryMap loadStack={load as any} page={page} onStale={stale} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();await expand();
 view.rerender(<DiscoveryMap loadStack={load as any} page={{...page,mapPointsUntil:new Date(Date.now()-5000).toISOString()}} onStale={stale} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);
 await act(()=>new Promise(r=>setTimeout(r,30)));expect(stale).not.toHaveBeenCalled();expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 act(()=>{mocks.maps[0].handlers.movestart();});await flush();expect(stale).toHaveBeenCalledOnce();
});
it('tells an empty result apart from a result without public locations',()=>{
 const none={...page,items:[],total:0,counts:{listing:0,source:0,external:0},mapTotals:{located:0,unmapped:0},mapPoints:[]} as unknown as DiscoveryPage;
 const view=render(<DiscoveryMap loadStack={load as any} page={none} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();expect(screen.getByText('沒有符合條件的商品。')).toBeVisible();
 view.rerender(<DiscoveryMap loadStack={load as any} page={{...none,total:3,mapTotals:{located:0,unmapped:3}}} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);
 expect(screen.getByText(/符合條件的商品都沒有公開位置/)).toBeVisible();expect(screen.getByText(/另有 3 件沒有公開位置/)).toBeVisible();
});
it('collapses when Back takes its step away, and says when a stack opens or collapses',async()=>{
 vi.useFakeTimers();const expanded=vi.fn(),props={loadStack:load as any,page,onOpen:vi.fn(),onSearchBounds:vi.fn(),onExpanded:expanded};
 const view=render(<DiscoveryMap {...props} stepped={false}/>);enter();await expand();expect(expanded).toHaveBeenLastCalledWith(true);
 view.rerender(<DiscoveryMap {...props} stepped/>);expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(36);
 view.rerender(<DiscoveryMap {...props} stepped={false}/>);expect(expanded).toHaveBeenLastCalledWith(false);act(()=>vi.advanceTimersByTime(300));
 expect(view.container.querySelectorAll('.discovery-map-thumbnail')).toHaveLength(0);expect(screen.getByRole('button',{name:'展開附近 36 件商品'})).toBeVisible();
});
it('移動地圖 says the map can be dragged, until it is dragged or a stack is opened',async()=>{
 vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
 const view=render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();const note=()=>view.container.querySelector('.discovery-map-note')!.textContent;
 fireEvent.click(screen.getByRole('button',{name:'移動地圖'}));expect(note()).toBe('現在可以用手指拖曳地圖');
 act(()=>mocks.maps[0].handlers.dragstart());expect(note()).toContain('點縮圖堆展開商品');
 fireEvent.click(screen.getByRole('button',{name:'移動地圖'}));await expand();expect(note()).toContain('此堆 36 件');fireEvent.click(screen.getByRole('button',{name:'移動地圖'}));expect(note()).toBe('現在可以用手指拖曳地圖');
});
it('explains the map in plain words',()=>{
 render(<DiscoveryMap loadStack={load as any} page={page} onOpen={vi.fn()} onSearchBounds={vi.fn()}/>);enter();fireEvent.click(screen.getByRole('button',{name:'來源與排列說明'}));
 const dialog=screen.getByRole('dialog');expect(dialog).toHaveTextContent('點一疊照片，會攤開那裡的商品；點空白處收回。');expect(dialog).toHaveTextContent('藍線會指到它的大概位置，不是賣家地址。');expect(dialog).toHaveTextContent('按「搜尋目前地圖範圍」才會重新找。');
 for(const old of ['預設收合','位移','重排','代表照'])expect(dialog).not.toHaveTextContent(old);
});
