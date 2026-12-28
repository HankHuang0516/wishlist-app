import {useEffect,useState} from 'react';
import {act,fireEvent,render,screen,within,waitFor} from '@testing-library/react';
import {Link,MemoryRouter,Route,Routes,useLocation,useNavigate} from 'react-router-dom';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {AuthContext} from '../context/AuthContext';
import ExploreDiscoveryPage from './ExploreDiscoveryPage';
vi.mock('../components/DiscoveryMap',()=>({default:({page,onSearchBounds,loadStack,onStale,onOpen,stepped,onExpanded,info,onInfo}:any)=>{
 // Stands in for the real map's opened stack: it says when it opens or collapses, and collapses when `stepped` turns false.
 // Like the real map, only an open stack collapses: on a busy computer the first effects can run after the first click, and must not undo it.
 const [open,setOpen]=useState(false);useEffect(()=>onExpanded(open),[open]);useEffect(()=>()=>onExpanded(false),[]);useEffect(()=>{if(!stepped&&open)setOpen(false);},[stepped]);
 return <div data-testid="shared-discovery-map"><output data-testid="map-stack">{open?'攤開':'收合'}{info?'＋說明':''}</output><button onClick={()=>setOpen(true)}>合成攤開</button><button onClick={()=>setOpen(false)}>合成收合</button><button onClick={()=>onInfo(true)}>合成說明</button><button onClick={()=>onInfo(false)}>合成關閉說明</button><button onClick={()=>onOpen(page.items[0])}>合成詳情</button><button onClick={onStale}>合成位置到期</button>{page.items.map((p:any)=><span key={p.key}>{p.title}</span>)}<button onClick={()=>onSearchBounds([120,22,121,24])}>查詢合成範圍</button><button onClick={()=>void loadStack([[120.236,23],[121.5,25.05]],'s1',new AbortController().signal).catch(()=>{})}>讀取合成堆</button></div>;}}));
import {ApiFailure} from '../lib/marketplaceApi';
import {isLegacyExplore,readDiscovery} from '../lib/discovery';
import DiscoveryCategoryPicker from '../components/DiscoveryCategoryPicker';
import {GiftWatchDialog} from '../components/GiftWatchControls';
const {publicApi,api}=vi.hoisted(()=>({publicApi:vi.fn(),api:vi.fn()}));
vi.mock('../lib/marketplaceApi',async original=>({...await original<typeof import('../lib/marketplaceApi')>(),publicApi,api}));
const auth={token:'fixture',user:{id:42,phoneNumber:'synthetic'},isAuthenticated:true,login:vi.fn(),logout:vi.fn(),refreshUser:vi.fn()};
const p={kind:'source',id:'ab427730-60af-40c4-b568-37170d93e605',key:'source:ab427730-60af-40c4-b568-37170d93e605',title:'BenQ 合成螢幕',description:'公開來源參考',mainId:'electronics',subId:'monitors',price:1200,priceText:'1200',currency:'TWD',priceUnitVerified:true,photos:[{id:'a',url:'https://example.invalid/a',thumbnailUrl:'https://example.invalid/a'},{id:'b',url:'https://example.invalid/b',thumbnailUrl:'https://example.invalid/b'}],thumbnailUrl:null,county:'臺北市',district:null,condition:'UNKNOWN',stockStatus:'UNKNOWN',canonicalUrl:'https://example.invalid/product',date:'2026-10-24T00:00:00Z',dateBasis:'SOURCE_POST_RANGE',dateEarliest:null};
const categories=[{id:'electronics',label:'3C數位',en:'Electronics',icon:'monitor',count:1,children:[{id:'monitors',label:'電腦螢幕',en:'Monitors',count:1,thumbnailUrl:null}]}];
const page={items:[p],categories,nextCursor:null,snapshot:'fixed',total:1,counts:{listing:0,source:1,external:0},counties:['臺北市'],complete:true,generatedAt:'2026-10-24T00:00:00Z',unknownPriceExcluded:false};
function Location(){return <output data-testid="location">{useLocation().search}</output>;}
function view(path='/explore'){return <MemoryRouter initialEntries={[path]}><AuthContext.Provider value={auth}><ExploreDiscoveryPage/><Location/></AuthContext.Provider></MemoryRouter>;}
beforeEach(()=>{localStorage.clear();localStorage.setItem('user-locale','zh-TW');publicApi.mockReset().mockResolvedValue(page);api.mockReset().mockImplementation(async(_token,path,options)=>path.startsWith('/discovery')?publicApi(path,options):{lists:[],saved:[]});});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();localStorage.clear();});
it('applies a subcategory, closes the picker, records recents, and restores URL filters',async()=>{
 render(view('/explore?max=1500&sort=price-asc'));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'所有分類'}));await screen.findByRole('dialog');
 fireEvent.change(screen.getByRole('textbox',{name:'搜尋分類'}),{target:{value:'螢幕'}});
 fireEvent.click(screen.getByRole('button',{name:/3C數位 › 電腦螢幕/}));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 await waitFor(()=>expect(publicApi.mock.calls.at(-1)?.[0]).toContain('sub=monitors'));
 expect(screen.getByTestId('location').textContent).toContain('max=1500');
 expect(screen.getByTestId('location').textContent).toContain('sort=price-asc');
 expect(screen.getByRole('button',{name:'3C數位 › 電腦螢幕'})).toHaveAttribute('aria-expanded','false');
 fireEvent.click(screen.getByRole('button',{name:'清除分類'}));await waitFor(()=>expect(screen.getByTestId('location').textContent).not.toContain('main='));
});
it('shows positive public counts, original photos and a safe contact route',async()=>{
 render(view());await screen.findByText('網路上找到 1 件');expect(screen.queryByText(/會員刊登 0 件/)).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'查看商品：BenQ 合成螢幕'}));const dialog=await screen.findByRole('dialog');expect(dialog).toHaveTextContent('價格、還有沒有貨、怎麼交易，請跟原賣家確認。');expect(dialog.textContent!.match(/確認/g)).toHaveLength(2);
 fireEvent.click(screen.getByRole('button',{name:'下一張照片'}));expect(dialog).toHaveTextContent('2 / 2');
 expect(screen.getAllByRole('link',{name:'到原網站看'}).at(-1)).toHaveAttribute('href','https://example.invalid/product');
 expect(screen.getByRole('link',{name:'請 Wishlist AI 代問'})).toHaveAttribute('href','/chat?source='+p.id);
});
it('rejects a stale response after switching category or account',async()=>{
 let old!:(v:unknown)=>void;publicApi.mockImplementationOnce(()=>new Promise(resolve=>{old=resolve;})).mockResolvedValue(page);
 render(view());fireEvent.change(screen.getByRole('combobox',{name:'地區'}),{target:{value:''}});
 fireEvent.click(screen.getByRole('button',{name:'你會想要'}));api.mockResolvedValue(page);
 await act(async()=>old({...page,items:[{...p,title:'過時商品'}]}));expect(screen.queryByText('過時商品')).not.toBeInTheDocument();
});
it('preserves loaded products on next-page errors and retries without duplicates',async()=>{
 publicApi.mockResolvedValueOnce({...page,nextCursor:'next'}).mockRejectedValueOnce(Error()).mockResolvedValue({...page,items:[p,{...p,id:'second',key:'source:second',title:'第二商品'}]});
 render(view());await screen.findByText('BenQ 合成螢幕');fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));await screen.findByRole('alert');expect(screen.getByText('BenQ 合成螢幕')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'重試下一頁'}));await screen.findByText('第二商品');expect(screen.getAllByText('BenQ 合成螢幕')).toHaveLength(1);
});
const named=(n:string)=>({...p,id:n,key:'source:'+n,title:'商品'+n}),titles=()=>screen.getAllByRole('button',{name:/^查看商品：商品/}).map(b=>b.getAttribute('aria-label')!.slice(7));
const changedResults=()=>new ApiFailure('changed',409,'DISCOVERY_RESULTS_CHANGED');
it('goes on by itself when products change before the next batch, and leaves what is shown where it is',async()=>{
 publicApi.mockImplementation(async(path:string)=>{const cursor=new URLSearchParams(path.split('?')[1]).get('cursor');
  if(cursor==='old')throw changedResults();
  // 新 was listed and 乙 changed since; the same read answers the range again.
  if(cursor==='fresh')return {...page,items:[named('丙'),named('丁')],snapshot:'two',total:5};
  return publicApi.mock.calls.length===1?{...page,items:[named('甲'),named('乙')],nextCursor:'old',snapshot:'one',total:4}:{...page,items:[named('新'),named('甲'),{...named('乙'),price:900}],nextCursor:'fresh',snapshot:'two',total:5};});
 render(view());await screen.findByText('商品甲');fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));
 await screen.findByText('商品新');expect(titles()).toEqual(['甲','乙','新']);expect(screen.getByText('NT$ 900')).toBeVisible();expect(screen.queryByRole('alert')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));await screen.findByText('商品丁');expect(titles()).toEqual(['甲','乙','新','丙','丁']);
});
it('says so next to the button, not at the top, when products keep changing',async()=>{
 vi.useFakeTimers({shouldAdvanceTime:true,advanceTimeDelta:200});
 publicApi.mockImplementation(async(path:string)=>{if(path.includes('cursor='))throw changedResults();return {...page,items:[named('甲')],nextCursor:'old',total:4};});
 const {container}=render(view());await screen.findByText('商品甲');fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));
 expect(await screen.findByText('商品有更新，正在重新整理…')).toBeVisible();
 const alert=await screen.findByRole('alert',undefined,{timeout:4000});expect(container.querySelector('.discovery-load-more')).toContainElement(alert);expect(alert).toHaveTextContent('上面的商品都還在');
 expect(screen.getAllByRole('button',{name:'重試下一頁'})).toHaveLength(1);expect(titles()).toEqual(['甲']);
});
it('reads the catalogue, its next page and the drawer’s counts as a visitor when the server no longer accepts the stored sign-in',async()=>{
 const cpCategories=[{...categories[0],count:5,children:[{...categories[0].children[0],count:2}]}];
 // Whatever carries the sign-in is refused; the same read without it is answered.
 api.mockImplementation(async(_token:string,path:string)=>{if(path.startsWith('/discovery'))throw new ApiFailure('Invalid token',401,'INVALID_TOKEN');return {lists:[],saved:[]};});
 publicApi.mockImplementation(async(path:string)=>path.startsWith('/discovery/cp')?{...page,categories:cpCategories,total:5}:path.includes('cursor=next')?{...page,items:[p,{...p,id:'second',key:'source:second',title:'第二商品'}]}:{...page,nextCursor:'next'});
 render(view());await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));await screen.findByText('第二商品');
 fireEvent.click(screen.getByRole('button',{name:'篩選商品'}));const dialog=await screen.findByRole('dialog');
 fireEvent.change(within(dialog).getByRole('combobox',{name:'瀏覽內容'}),{target:{value:'cp'}});
 expect(await within(dialog).findByRole('button',{name:'套用條件（5 件）'})).toBeInTheDocument();
 // Each of the three reads went out with the sign-in first, and was then made again without it, for the same thing.
 const refused=api.mock.calls.filter(c=>c[0]==='fixture'&&c[1].startsWith('/discovery')).map(c=>c[1]);
 expect(refused).toEqual(['/discovery?','/discovery?cursor=next','/discovery/cp?sort=cp&limit=1']);
 expect(publicApi.mock.calls.map(c=>c[0])).toEqual(refused);
 expect(screen.queryByText(/暫時無法讀取商品/)).not.toBeInTheDocument();
});
it('reads CP results without triggering AI and evaluates only after an explicit owner action',async()=>{
 publicApi.mockResolvedValue({...page,items:[],total:0,counts:{listing:0,source:0,external:0},cpStatus:{evaluated:0,scored:0,pending:3,providerConfigured:true,threshold:75}});
 api.mockImplementation(async(_token,path,o)=>path==='/product-wishes'?{lists:[],saved:[]}:o?.method==='POST'?{state:'COMPLETE',evaluated:3}:publicApi(path,o));
 render(view('/explore?feed=cp&main=electronics'));
 await screen.findByRole('button',{name:'核對這批商品的比較依據'});expect(api.mock.calls.some(c=>c[2]?.method==='POST')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'核對這批商品的比較依據'}));await screen.findByText('已完成 3 件商品的比較，資料不足的商品暫不提供比較。');
 const post=api.mock.calls.find(c=>c[2]?.method==='POST');expect(post?.[1]).toBe('/discovery/cp-evaluations');expect(JSON.parse(post?.[2].body)).toMatchObject({main:'electronics'});expect(post?.[2].body).not.toMatch(/user|token|wish|display|feed/);
});

it('does not change the submenu when the pointer only crosses another parent on its way to a child',()=>{
 vi.useFakeTimers();
 const home={id:'home',label:'家具家居',en:'Home',icon:'home',count:1,children:[{id:'storage',label:'收納整理',en:'Storage',count:1,thumbnailUrl:null}]};
 render(<DiscoveryCategoryPicker open inner={null} onEnter={vi.fn()} onLeaveInner={vi.fn()} categories={[...categories,home]} main="" sub="" onOpen={vi.fn()} onClose={vi.fn()} onChange={vi.fn()} storageKey="synthetic-recents"/>);
 const parent=screen.getByRole('button',{name:'家具家居',exact:true});fireEvent.mouseEnter(parent);fireEvent.mouseLeave(parent);act(()=>vi.advanceTimersByTime(250));
 expect(screen.getByText('電腦螢幕')).toBeInTheDocument();expect(screen.queryByText('收納整理')).not.toBeInTheDocument();
 fireEvent.mouseEnter(parent);act(()=>vi.advanceTimersByTime(250));expect(screen.getByText('收納整理')).toBeInTheDocument();
 vi.useRealTimers();
});

it('preserves legacy filter deep links and restores the new feed sort explicitly',()=>{
 for(const search of ['?brand=Sony','?category=electronics','?minPrice=10','?delivery=SHIPPING','?view=map','?source=11111111-1111-4111-8111-111111111111'])expect(isLegacyExplore(search)).toBe(true);
 expect(isLegacyExplore('?main=electronics&sub=monitors&source=source')).toBe(false);
 expect(readDiscovery('?feed=for-you').sort).toBe('recommended');expect(readDiscovery('?feed=cp').sort).toBe('cp');expect(readDiscovery('?feed=for-you&sort=price-asc').sort).toBe('price-asc');
});

it('offers the reference-price orders in every feed and asks the server for them, with a note that uncompared items come last',async()=>{
 for(const feed of ['latest','for-you','cp'])for(const sort of ['retail-ratio-asc','retail-ratio-desc','retail-savings-desc']){
  expect(readDiscovery('?feed='+feed+'&sort='+sort).sort).toBe(sort);
 }
 expect(readDiscovery('?sort=retail-ratio').sort).toBe('newest');expect(readDiscovery('?sort=oldest').sort).toBe('newest');
 render(view());await screen.findByText('BenQ 合成螢幕');
 const toolbar=screen.getByRole('combobox',{name:'排序'});
 expect(within(toolbar).getAllByRole('option').map(o=>o.textContent)).toEqual(['最新優先','價格低至高','價格高至低','原價折數低至高','原價折數高至低','比原價省最多']);
 expect(screen.queryByText(/沒有參考原價的商品排在最後/)).not.toBeInTheDocument();
 fireEvent.change(toolbar,{target:{value:'retail-ratio-asc'}});
 await waitFor(()=>expect(publicApi.mock.calls.at(-1)?.[0]).toBe('/discovery?sort=retail-ratio-asc'));
 expect(screen.getByTestId('location').textContent).toBe('?sort=retail-ratio-asc');
 expect(await screen.findByText('已查到參考原價的商品依折數排在前面，沒有參考原價的商品排在最後。')).toBeInTheDocument();
 fireEvent.change(screen.getByRole('combobox',{name:'排序'}),{target:{value:'retail-savings-desc'}});
 await waitFor(()=>expect(publicApi.mock.calls.at(-1)?.[0]).toBe('/discovery?sort=retail-savings-desc'));
 expect(await screen.findByText('已查到參考原價的商品依省下金額排在前面，沒有參考原價的商品排在最後。')).toBeInTheDocument();
 // The filter drawer offers the same orders and keeps the chosen one.
 fireEvent.click(screen.getByRole('button',{name:'篩選商品'}));
 const drawerSort=within(await screen.findByRole('dialog')).getByRole('combobox',{name:'排序'});
 expect(drawerSort).toHaveValue('retail-savings-desc');
 expect(within(drawerSort).getAllByRole('option').map(o=>o.textContent)).toEqual(['最新優先','價格低至高','價格高至低','原價折數低至高','原價折數高至低','比原價省最多']);
});
it('keeps the feed’s own order first and adds the reference-price orders in the comparison feed',async()=>{
 render(view('/explore?feed=cp'));await screen.findByText('BenQ 合成螢幕');
 expect(within(screen.getByRole('combobox',{name:'排序'})).getAllByRole('option').map(o=>o.textContent)).toEqual(['比較結果優先','最新優先','價格低至高','價格高至低','原價折數低至高','原價折數高至低','比原價省最多']);
 fireEvent.change(screen.getByRole('combobox',{name:'排序'}),{target:{value:'retail-ratio-desc'}});
 await waitFor(()=>expect(publicApi.mock.calls.at(-1)?.[0]).toBe('/discovery/cp?sort=retail-ratio-desc'));
});

it('reads the next page by itself when the list end scrolls near, but not after a failed read or on the map',async()=>{
 type Watcher={callback:IntersectionObserverCallback;options?:IntersectionObserverInit;target?:Element;live:boolean};const watchers:Watcher[]=[];
 vi.stubGlobal('IntersectionObserver',class{state:Watcher;constructor(callback:IntersectionObserverCallback,options?:IntersectionObserverInit){this.state={callback,options,live:true};watchers.push(this.state);}observe(target:Element){this.state.target=target;}disconnect(){this.state.live=false;}unobserve(){}takeRecords(){return [];}});
 const near=()=>act(()=>{for(const w of watchers.filter(w=>w.live&&w.target))w.callback([{isIntersecting:true,target:w.target!} as IntersectionObserverEntry],{} as IntersectionObserver);});
 const second={...p,id:'0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',key:'source:0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',title:'第二商品'},third={...second,id:'7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f',key:'source:7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f',title:'第三商品'};
 // The map has no page to load more of: one read gives every place of the result, and a stack reads its own products.
 publicApi.mockResolvedValueOnce({...page,items:[{...p,mapLocation:{coordinates:[120.236,23],precision:'PUBLIC_MEETING_POINT'}}],total:3,counts:{listing:0,source:3,external:0},nextCursor:'m1',mapTotals:{located:1,unmapped:2},mapPoints:[{coordinates:[120.236,23],count:1,previews:[]}]});
 const map=render(view('/explore?mode=map'));await screen.findByTestId('shared-discovery-map');expect(screen.queryByRole('button',{name:'探索更多商品'})).toBeNull();
 expect(publicApi.mock.calls.at(-1)?.[0]).toContain('limit=1');
 expect(watchers.some(w=>w.live&&w.target)).toBe(false);map.unmount();
 publicApi.mockResolvedValueOnce({...page,total:3,nextCursor:'c1'}).mockResolvedValueOnce({...page,items:[second],total:3,nextCursor:'c2'}).mockRejectedValueOnce(Error()).mockResolvedValue({...page,items:[third],total:3,nextCursor:null});
 render(view());await screen.findByText('BenQ 合成螢幕');
 await waitFor(()=>expect(watchers.filter(w=>w.live)[0]?.options?.rootMargin).toBe('0px 0px 600px 0px'));
 expect(watchers.filter(w=>w.live).every(w=>w.target?.classList.contains('discovery-load-more'))).toBe(true);
 await near();await screen.findByText('第二商品');
 expect(publicApi.mock.calls.at(-1)?.[0]).toContain('cursor=c1');
 // The third read fails: the list keeps what it has and waits for the visitor instead of reading again by itself.
 await near();await screen.findByRole('alert');const calls=publicApi.mock.calls.length;
 await near();await near();expect(publicApi.mock.calls.length).toBe(calls);
 fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));await screen.findByText('第三商品');
 expect(screen.queryByRole('button',{name:'探索更多商品'})).not.toBeInTheDocument();
 vi.unstubAllGlobals();
});
it('in the filter drawer, counts the high-value picks of each category and on the apply button',async()=>{
 const cpCategories=[{...categories[0],count:5,children:[{...categories[0].children[0],count:2}]}];
 publicApi.mockImplementation(async(path:string)=>path.startsWith('/discovery/cp')?{...page,categories:cpCategories,total:path.includes('limit=1')?5:1}:page);
 render(view());await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'篩選商品'}));const dialog=await screen.findByRole('dialog');
 expect(within(dialog).getByRole('button',{name:'套用條件'})).toBeInTheDocument();
 // Choosing 高CP激推 reads that feed once, without a category, and every list and the button follow the drawer's choice.
 fireEvent.change(within(dialog).getByRole('combobox',{name:'瀏覽內容'}),{target:{value:'cp'}});
 expect(await within(dialog).findByRole('button',{name:'套用條件（5 件）'})).toBeInTheDocument();
 expect(publicApi.mock.calls.filter(c=>c[0].startsWith('/discovery/cp')).map(c=>c[0])).toEqual(['/discovery/cp?sort=cp&limit=1']);
 expect(within(within(dialog).getByRole('combobox',{name:'主分類'})).getByRole('option',{name:'3C數位（5）'})).toBeInTheDocument();
 fireEvent.change(within(dialog).getByRole('combobox',{name:'主分類'}),{target:{value:'electronics'}});
 fireEvent.change(within(dialog).getByRole('combobox',{name:'子分類'}),{target:{value:'monitors'}});
 expect(within(within(dialog).getByRole('combobox',{name:'子分類'})).getByRole('option',{name:'電腦螢幕（2）'})).toBeInTheDocument();
 expect(within(dialog).getByRole('button',{name:'套用條件（2 件）'})).toBeInTheDocument();
 // Another condition is another scope: the count waits for its own read.
 fireEvent.change(within(dialog).getByRole('combobox',{name:'商品狀況'}),{target:{value:'USED'}});
 expect(within(dialog).getByRole('button',{name:'套用條件'})).toBeInTheDocument();
 await waitFor(()=>expect(publicApi.mock.calls.at(-1)?.[0]).toBe('/discovery/cp?condition=USED&sort=cp&limit=1'));
 expect(await within(dialog).findByRole('button',{name:'套用條件（2 件）'})).toBeInTheDocument();
 // Back to 最新上架: no counts.
 fireEvent.change(within(dialog).getByRole('combobox',{name:'瀏覽內容'}),{target:{value:'latest'}});
 expect(within(dialog).getByRole('button',{name:'套用條件'})).toBeInTheDocument();
 expect(within(within(dialog).getByRole('combobox',{name:'主分類'})).getByRole('option',{name:'3C數位'})).toBeInTheDocument();
});
it('on the high-value feed itself, the loaded page’s counts answer the drawer without another read',async()=>{
 publicApi.mockResolvedValue({...page,categories:[{...categories[0],count:4,children:[{...categories[0].children[0],count:4}]}],total:4});
 render(view('/explore?feed=cp'));await screen.findByText('BenQ 合成螢幕');const reads=publicApi.mock.calls.length;
 fireEvent.click(screen.getByRole('button',{name:'篩選商品'}));const dialog=await screen.findByRole('dialog');
 expect(within(dialog).getByRole('button',{name:'套用條件（4 件）'})).toBeInTheDocument();
 await new Promise(resolve=>setTimeout(resolve,400));expect(publicApi.mock.calls.length).toBe(reads);
 // The budget dialog is not the filter drawer and keeps its plain button.
 fireEvent.click(within(dialog).getByRole('button',{name:'關閉'}));fireEvent.click(screen.getByRole('button',{name:'預算'}));
 expect(within(await screen.findByRole('dialog')).getByRole('button',{name:'套用條件'})).toBeInTheDocument();
});
it('lets a first-time user browse an interest category when no wishes match, without creating a wish',async()=>{
 api.mockImplementation(async(_token,path,options)=>path.startsWith('/discovery/for-you')?{...page,items:[],total:0,counts:{listing:0,source:0,external:0},categories:categories.map(c=>({...c,count:0,children:c.children.map(s=>({...s,count:0}))}))}:path.startsWith('/discovery')?publicApi(path,options):{lists:[],saved:[]});
 render(view('/explore?feed=for-you'));
 await screen.findByText('還沒遇到符合願望的商品');
 fireEvent.click(screen.getByRole('button',{name:'所有分類'}));
 fireEvent.change(screen.getByRole('textbox',{name:'搜尋分類'}),{target:{value:'顯示器'}});
 fireEvent.click(screen.getByRole('button',{name:'3C數位 › 電腦螢幕'}));
 await screen.findByText('BenQ 合成螢幕');
 expect(screen.getByTestId('location')).toHaveTextContent('main=electronics');
 expect(screen.getByTestId('location')).not.toHaveTextContent('feed=for-you');
 expect(api.mock.calls.some(c=>c[2]?.method==='POST')).toBe(false);
});

it('keeps a 429 inside the page, disables repeated retries, then allows one explicit retry',async()=>{
 vi.useFakeTimers();publicApi.mockRejectedValueOnce(new ApiFailure('limited',429,'RATE_LIMIT_EXCEEDED',50));
 await act(async()=>{render(view('/explore?main=electronics'));});
 const button=screen.getByRole('button',{name:/請等候/});expect(button).toBeDisabled();fireEvent.click(button);expect(publicApi).toHaveBeenCalledTimes(1);
 await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
 const retry=screen.getByRole('button',{name:'重新讀取'});await act(async()=>{fireEvent.click(retry);});
 expect(screen.getByText('網路上找到 1 件')).toBeInTheDocument();expect(screen.getByTestId('location')).toHaveTextContent('main=electronics');expect(publicApi).toHaveBeenCalledTimes(2);
});

it('shows same-model original-new price and deterministic savings with an attributable source',async()=>{
 const retail={price:4990,priceType:'MANUFACTURER_MSRP',sourceUrl:'https://images.samsung.com/is/content/samsung/assets/tw/downloads/2025-ses-apr-event-guidelines.pdf',sourceTitle:'Synthetic original price',sourcePeriod:'2025-04',checkedAt:'2026-10-24T00:00:00Z'};
 publicApi.mockResolvedValue({...page,items:[{...p,title:'Samsung Galaxy Buds3',price:2500,cp:{score:80,confidence:'MEDIUM',reasons:[],limitations:[],basis:[],model:'synthetic',evaluatedAt:'2026-10-24T00:00:00Z',dimensions:null,retail,conversion:{originalPrice:4990,priceRatio:5,savingsPercent:49.9,pricePoints:20}}}],cpStatus:{evaluated:1,scored:1,pending:0,providerConfigured:true,threshold:75}});
 render(view('/explore?feed=cp'));const badge=await screen.findByText('約參考原價 5 折');expect(screen.getByRole('button',{name:'高CP激推',exact:true})).toHaveAttribute('aria-current','page');expect(screen.getByRole('heading',{name:'高CP激推',exact:true})).toBeVisible();expect(screen.queryByRole('button',{name:'原價比較',exact:true})).not.toBeInTheDocument();expect(screen.queryByText(/AI CP|CP 分數|價差 40/)).not.toBeInTheDocument();expect(screen.queryByText('NT$ 4,990')).not.toBeInTheDocument();
 // The note closes itself in an effect when it first appears. A click that lands before that effect has run is
 // undone by it, which no person can do but a test can: let what the first paint left pending run first.
 await act(async()=>{});
 fireEvent.click(badge);expect(screen.getByText('NT$ 4,990')).toBeVisible();expect(screen.getByRole('link',{name:'原廠建議售價依據'})).toHaveAttribute('href',retail.sourceUrl);expect(api.mock.calls.some(c=>c[2]?.method==='POST')).toBe(false);
});
it.each([['zh-TW','看原文','到 Facebook 看原文','請 Wishlist AI 代問'],['en-US','View post','View post on Facebook','Ask Wishlist AI to inquire']])('keeps the exact FB original on the card and, under the photos, in the item in %s without starting an inquiry',async(locale,short,original,inquire)=>{
 localStorage.setItem('user-locale',locale);
 const url='https://www.facebook.com/groups/254672985639737/posts/1775766086863745';
 publicApi.mockResolvedValue({...page,items:[{...p,canonicalUrl:url}]});render(view());
 const cardLink=await screen.findByRole('link',{name:short});expect(cardLink.closest('article')).toHaveTextContent('Facebook');expect(cardLink).toHaveAttribute('href',url);expect(cardLink).toHaveAttribute('target','_blank');expect(cardLink).toHaveAttribute('rel','noopener noreferrer');
 fireEvent.click(screen.getByRole('button',{name:locale==='zh-TW'?'查看商品：BenQ 合成螢幕':'View product: BenQ 合成螢幕'}));
 const dialog=await screen.findByRole('dialog');const link=within(dialog).getByRole('link',{name:original});
 expect(link).toHaveAttribute('href',url);expect(link.compareDocumentPosition(within(dialog).getAllByRole('img')[0]) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
 expect(within(dialog).getByRole('link',{name:inquire})).toHaveAttribute('href','/chat?source='+p.id);
 expect(api.mock.calls.some(c=>c[2]?.method==='POST')).toBe(false);
 fireEvent.click(within(dialog).getByRole('button',{name:locale==='zh-TW'?'關閉':'Close'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps every shared filter bidirectionally between map and list and searches bounds only on an explicit action',async()=>{
 const mapPage={...page,mapTotals:{located:1,unmapped:0},mapPoints:[{coordinates:[120.236,23],count:1,previews:[]}],items:[{...p,mapLocation:{coordinates:[120.236,23],precision:'PUBLIC_MEETING_POINT'}}]};
 publicApi.mockImplementation(async(path:string)=>path.includes('presentation=map')?mapPage:page);
 render(view('/explore?q=BenQ&main=electronics&sub=monitors&county='+encodeURIComponent('臺北市')+'&source=source&condition=UNKNOWN&min=0&max=1500&sort=price-asc&display=list'));
 await screen.findByText('BenQ 合成螢幕');fireEvent.click(screen.getByRole('button',{name:'探索地圖'}));
 await screen.findByTestId('shared-discovery-map');
 let params=new URLSearchParams(publicApi.mock.calls.at(-1)![0].split('?')[1]);
 for(const [key,value]of Object.entries({presentation:'map',q:'BenQ',main:'electronics',sub:'monitors',county:'臺北市',source:'source',condition:'UNKNOWN',min:'0',max:'1500',sort:'price-asc'}))expect(params.get(key)).toBe(value);
 expect(params.has('bbox')).toBe(false);fireEvent.click(screen.getByRole('button',{name:'查詢合成範圍'}));
 await waitFor(()=>expect(publicApi.mock.calls.at(-1)![0]).toContain('bbox=120%2C22%2C121%2C24'));
 // A stack reads its own places under the same conditions, 60 at a time.
 fireEvent.click(screen.getByRole('button',{name:'讀取合成堆'}));await waitFor(()=>expect(publicApi.mock.calls.at(-1)![0]).toContain('at='));
 params=new URLSearchParams(publicApi.mock.calls.at(-1)![0].split('?')[1]);
 expect(params.get('at')).toBe('120.236,23;121.5,25.05');expect(params.get('bbox')).toBe('120,22,121,24');expect(params.get('limit')).toBe('60');expect(params.get('cursor')).toBe('s1');expect(params.get('q')).toBe('BenQ');expect(params.get('presentation')).toBe('map');
 fireEvent.click(screen.getByRole('button',{name:'商品列表',exact:true}));await waitFor(()=>expect(screen.queryByTestId('shared-discovery-map')).not.toBeInTheDocument());
 params=new URLSearchParams(publicApi.mock.calls.at(-1)![0].split('?')[1]);
 expect(params.has('presentation')).toBe(false);expect(params.get('condition')).toBe('UNKNOWN');expect(params.get('sub')).toBe('monitors');expect(params.get('max')).toBe('1500');
});
const giftWatch=(types:string[])=>({types,email:false,emailAvailable:false,pushDevices:1,updatedAt:null,autoAsk:false});
const withGiftWatch=(types:string[])=>api.mockImplementation(async(_token,path,options)=>path.startsWith('/discovery')?publicApi(path,options):path.startsWith('/notifications/gift-watch')?giftWatch(types):{lists:[],saved:[]});
it('hides the 贈物專區 intro once gift kinds are followed and keeps its safety line in the footnote',async()=>{
 withGiftWatch(['home']);render(view('/explore?main=gifts'));await screen.findByText('BenQ 合成螢幕');
 expect(await screen.findByText(/贈物請在公開地點面交/)).toBeInTheDocument();
 expect(screen.queryByText('免費贈送的好物都在這裡')).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/關注贈物通知/})).not.toBeInTheDocument();
});
it('shows the 贈物專區 intro to someone who follows no gift kind',async()=>{
 withGiftWatch([]);render(view('/explore?main=gifts'));await screen.findByText('BenQ 合成螢幕');
 expect(await screen.findByText('免費贈送的好物都在這裡')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/關注贈物通知/})).toBeInTheDocument();
 expect(screen.queryByText(/贈物請在公開地點面交/)).not.toBeInTheDocument();
});
it('keeps the open item in the address, so coming back from its 代問 shows it again over the same search',async()=>{
 render(view('/explore?max=1500'));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'查看商品：BenQ 合成螢幕'}));await screen.findByRole('dialog');
 expect(screen.getByTestId('location').textContent).toContain('open='+encodeURIComponent(p.key));expect(screen.getByTestId('location').textContent).toContain('max=1500');
 fireEvent.click(screen.getByRole('button',{name:'關閉'}));await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 expect(screen.getByTestId('location').textContent).not.toContain('open=');expect(screen.getByTestId('location').textContent).toContain('max=1500');
});
it('opens the item named in the address when the list arrives (the way back from its chat)',async()=>{
 render(view('/explore?max=1500&open='+encodeURIComponent(p.key)));
 const dialog=await screen.findByRole('dialog');expect(dialog).toHaveTextContent('BenQ 合成螢幕');
 expect(publicApi.mock.calls.every(c=>!String(c[0]).includes('open='))).toBe(true);
});

it('opens an item named in the address that the page itself did not read',async()=>{
 const other={...p,id:'0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',key:'source:0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',title:'地圖堆裡的商品'};
 publicApi.mockImplementation(async(path:string)=>path.startsWith('/discovery/products/')?{...page,items:[other],total:1,counts:{listing:0,source:1,external:0},nextCursor:null}:{...page,items:[{...p,mapLocation:null}],mapTotals:{located:0,unmapped:page.total},mapPoints:[]});
 render(view('/explore?mode=map&open='+encodeURIComponent(other.key)));
 expect(await screen.findAllByText('地圖堆裡的商品')).not.toHaveLength(0);
 expect(publicApi.mock.calls.map(c=>c[0])).toContain('/discovery/products/source/0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11');
});
it('reads an address item once, says when it cannot, and reads the map places again when one leaves the map',async()=>{
 const other={...p,id:'0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',key:'source:0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',title:'地圖堆裡的商品'};let fail=true;
 publicApi.mockImplementation(async(path:string)=>{if(path.startsWith('/discovery/products/')){if(fail){fail=false;throw new ApiFailure('gone',404,'NOT_FOUND');}return {...page,items:[other],total:1,counts:{listing:0,source:1,external:0},nextCursor:null};}
  return {...page,items:[{...p,mapLocation:null}],mapTotals:{located:0,unmapped:page.total},mapPoints:[]};});
 render(view('/explore?mode=map&open='+encodeURIComponent(other.key)));
 expect(await screen.findByText('網址裡的商品沒有讀到，可能已下架或暫時無法讀取。')).toBeVisible();
 const own=()=>publicApi.mock.calls.filter(c=>String(c[0]).startsWith('/discovery/products/')).length;expect(own()).toBe(1);
 const reads=()=>publicApi.mock.calls.filter(c=>String(c[0]).startsWith('/discovery?')).length,before=reads();
 fireEvent.click(screen.getByRole('button',{name:'合成位置到期'}));await waitFor(()=>expect(reads()).toBe(before+1));expect(own()).toBe(1);
 fireEvent.click(screen.getByRole('button',{name:'重試'}));expect(await screen.findAllByText('地圖堆裡的商品')).not.toHaveLength(0);expect(own()).toBe(2);
 expect(screen.queryByText('網址裡的商品沒有讀到，可能已下架或暫時無法讀取。')).toBeNull();
});

// 返回一律回到上一動 (Hank): the browser's own Back, as a visitor meets it. The catalogue is the second page of this tab, so
// leaving it shows as another address.
const second={...p,id:'0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',key:'source:0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11',title:'第二商品'};
function Browser(){const go=useNavigate(),at=useLocation();return <><button onClick={()=>go(-1)}>瀏覽器返回</button><button onClick={()=>go(1)}>瀏覽器前進</button><output data-testid="address">{at.pathname+at.search}</output></>;}
function tab(entries:(string|{pathname:string;search:string;state:unknown})[],index=entries.length-1){return <MemoryRouter initialEntries={entries} initialIndex={index}><AuthContext.Provider value={auth}><Browser/><Routes><Route path="/explore" element={<ExploreDiscoveryPage/>}/><Route path="/chat" element={<Link to="/">代問畫面</Link>}/><Route path="*" element={<p>別的頁面</p>}/></Routes></AuthContext.Provider></MemoryRouter>;}
const address=()=>screen.getByTestId('address').textContent,back=()=>fireEvent.click(screen.getByText('瀏覽器返回')),forward=()=>fireEvent.click(screen.getByText('瀏覽器前進'));
const openCard=(title:string)=>fireEvent.click(screen.getByRole('button',{name:'查看商品：'+title}));
const openAddress=(key:string)=>'/explore?max=1500&open='+encodeURIComponent(key);
it('Back closes the open item and keeps the list as it was; a second Back leaves',async()=>{
 render(tab(['/before','/explore?max=1500']));await screen.findByText('BenQ 合成螢幕');const reads=publicApi.mock.calls.length;
 openCard('BenQ 合成螢幕');expect(await screen.findByRole('dialog')).toHaveTextContent('BenQ 合成螢幕');
 back();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(address()).toBe('/explore?max=1500');expect(screen.getByText('BenQ 合成螢幕')).toBeVisible();
 forward();expect(await screen.findByRole('dialog')).toHaveTextContent('BenQ 合成螢幕');
 back();expect(publicApi.mock.calls.length).toBe(reads);
 back();expect(address()).toBe('/before');
});
it('關閉 is the same step as Back, so closing leaves nothing extra to go back through',async()=>{
 publicApi.mockResolvedValue({...page,items:[p,second],total:2});
 render(tab(['/before','/explore']));await screen.findByText('第二商品');
 for(const title of ['BenQ 合成螢幕','第二商品']){openCard(title);fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'關閉'}));await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());expect(address()).toBe('/explore');}
 back();expect(address()).toBe('/before');
});
it('a double click opens one step, and a double click on 關閉 takes one step back',async()=>{
 render(tab(['/before','/explore']));await screen.findByText('BenQ 合成螢幕');
 const card=screen.getByRole('button',{name:'查看商品：BenQ 合成螢幕'});act(()=>{card.click();card.click();});
 const close=within(await screen.findByRole('dialog')).getByRole('button',{name:'關閉'});act(()=>{close.click();close.click();});
 await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());expect(address()).toBe('/explore');
 back();expect(address()).toBe('/before');
});
it('goes back from the 代問 to the item, then to the same loaded list, without reading it again',async()=>{
 const scrolled=vi.spyOn(window,'scrollTo').mockImplementation(()=>undefined);
 publicApi.mockResolvedValueOnce({...page,total:2,nextCursor:'next'}).mockResolvedValue({...page,items:[second],total:2});
 render(tab(['/before','/explore?max=1500']));await screen.findByText('BenQ 合成螢幕');fireEvent.click(screen.getByRole('button',{name:'探索更多商品'}));await screen.findByText('第二商品');
 const reads=publicApi.mock.calls.length;Object.defineProperty(window,'scrollY',{value:1234,configurable:true});
 openCard('第二商品');fireEvent.click(within(await screen.findByRole('dialog')).getByRole('link',{name:'請 Wishlist AI 代問'}));expect(screen.getByText('代問畫面')).toBeVisible();
 Object.defineProperty(window,'scrollY',{value:0,configurable:true});
 back();expect(await screen.findByRole('dialog')).toHaveTextContent('第二商品');expect(address()).toBe(openAddress(second.key));expect(scrolled).toHaveBeenLastCalledWith(0,1234);
 back();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(screen.getByText('BenQ 合成螢幕')).toBeVisible();expect(screen.getByText('第二商品')).toBeVisible();
 expect(publicApi.mock.calls.length).toBe(reads);
 back();expect(address()).toBe('/before');
});
it('an address opened directly goes back to where the visitor came from; 關閉 shows the list in its place',async()=>{
 const direct=render(tab(['/before',openAddress(p.key)]));await screen.findByRole('dialog');back();expect(address()).toBe('/before');direct.unmount();
 render(tab(['/before',openAddress(p.key)]));fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'關閉'}));
 await waitFor(()=>expect(address()).toBe('/explore?max=1500'));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 back();expect(address()).toBe('/before');
});
it('after a reload of an item opened from the list, Back and 關閉 still go to that list',async()=>{
 const item={pathname:'/explore',search:openAddress(p.key).slice(8),state:{openedHere:true}};
 const reloaded=render(tab(['/before','/explore?max=1500',item]));await screen.findByRole('dialog');back();expect(address()).toBe('/explore?max=1500');expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(await screen.findByText('BenQ 合成螢幕')).toBeVisible();reloaded.unmount();
 render(tab(['/before','/explore?max=1500',item]));fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'關閉'}));
 await waitFor(()=>expect(address()).toBe('/explore?max=1500'));back();expect(address()).toBe('/before');
});
// An opened stack of the 探索地圖 is a step of its own: Back collapses it first, then leaves the map for what was there before.
const mapPage={...page,items:[{...p,mapLocation:{coordinates:[121.5,25],precision:'PUBLIC_MEETING_POINT'}}],mapTotals:{located:1,unmapped:0},mapPoints:[{coordinates:[121.5,25],count:1,previews:[]}]};
const stack=()=>screen.getByTestId('map-stack').textContent;
it('Back collapses an opened map stack, then returns to the list, then leaves',async()=>{
 publicApi.mockResolvedValue(mapPage);render(tab(['/before','/explore']));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:/探索地圖/}));await screen.findByTestId('map-stack');
 fireEvent.click(screen.getByText('合成攤開'));expect(stack()).toBe('攤開');
 back();await waitFor(()=>expect(stack()).toBe('收合'));expect(address()).toBe('/explore?mode=map');
 back();expect(address()).toBe('/explore');expect(await screen.findByRole('button',{name:'查看商品：BenQ 合成螢幕'})).toBeInTheDocument();
 back();expect(address()).toBe('/before');
});
it('collapsing a stack by hand takes the same step back, however often stacks are opened, on a map opened directly too',async()=>{
 publicApi.mockResolvedValue(mapPage);render(tab(['/before','/explore?mode=map']));await screen.findByTestId('map-stack');
 for(let n=0;n<3;n++){fireEvent.click(screen.getByText('合成攤開'));expect(stack()).toBe('攤開');fireEvent.click(screen.getByText('合成收合'));await waitFor(()=>expect(stack()).toBe('收合'));}
 expect(address()).toBe('/explore?mode=map');back();expect(address()).toBe('/before');
});
it('Back from an item opened out of a stack shows the stack still open, and 篩選 over it closes back to it',async()=>{
 publicApi.mockResolvedValue(mapPage);render(tab(['/before','/explore?mode=map']));await screen.findByTestId('map-stack');
 fireEvent.click(screen.getByText('合成攤開'));fireEvent.click(screen.getByText('合成詳情'));await screen.findByRole('dialog');expect(stack()).toBe('攤開');
 back();await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());expect(stack()).toBe('攤開');
 fireEvent.click(screen.getByRole('button',{name:'篩選商品'}));await screen.findByRole('dialog');back();await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());expect(stack()).toBe('攤開');
 back();await waitFor(()=>expect(stack()).toBe('收合'));back();expect(address()).toBe('/before');
});
it('the map information is a step over the stack',async()=>{
 publicApi.mockResolvedValue(mapPage);render(tab(['/before','/explore?mode=map']));await screen.findByTestId('map-stack');
 fireEvent.click(screen.getByText('合成攤開'));fireEvent.click(screen.getByText('合成說明'));expect(stack()).toBe('攤開＋說明');
 back();await waitFor(()=>expect(stack()).toBe('攤開'));
 fireEvent.click(screen.getByText('合成說明'));fireEvent.click(screen.getByText('合成關閉說明'));await waitFor(()=>expect(stack()).toBe('攤開'));
 back();await waitFor(()=>expect(stack()).toBe('收合'));back();expect(address()).toBe('/before');
});
it('a stack that is gone after a reload, or after a new map read, leaves no empty step to go back through',async()=>{
 publicApi.mockResolvedValue(mapPage);
 const reloaded=render(tab(['/before','/explore?mode=map',{pathname:'/explore',search:'?mode=map',state:{panel:'stack'}}]));await screen.findByTestId('map-stack');expect(stack()).toBe('收合');back();expect(address()).toBe('/before');reloaded.unmount();
 render(tab(['/before','/explore?mode=map']));await screen.findByTestId('map-stack');fireEvent.click(screen.getByText('合成攤開'));fireEvent.click(screen.getByText('查詢合成範圍'));
 await waitFor(()=>expect(screen.getByTestId('map-stack').textContent).toBe('收合'));expect(screen.getByRole('button',{name:/清除地圖範圍/})).toBeInTheDocument();back();expect(address()).toBe('/before');
});
it('a category chosen over an opened stack is applied',async()=>{
 publicApi.mockResolvedValue(mapPage);render(tab(['/before','/explore?mode=map']));await screen.findByTestId('map-stack');fireEvent.click(screen.getByText('合成攤開'));
 fireEvent.click(screen.getByRole('button',{name:'所有分類'}));await screen.findByRole('dialog');fireEvent.change(screen.getByRole('textbox',{name:'搜尋分類'}),{target:{value:'螢幕'}});fireEvent.click(screen.getByRole('button',{name:/3C數位 › 電腦螢幕/}));
 await waitFor(()=>expect(address()).toContain('sub=monitors'));await waitFor(()=>expect(stack()).toBe('收合'));
 back();await waitFor(()=>expect(address()).toBe('/explore?mode=map'));await waitFor(()=>expect(stack()).toBe('收合'));back();expect(address()).toBe('/before');
});
it('opening the catalogue again from a link reads it afresh from the top',async()=>{
 const scrolled=vi.spyOn(window,'scrollTo').mockImplementation(()=>undefined);
 function Nav(){return <Link to="/explore">探索連結</Link>;}
 render(<MemoryRouter initialEntries={['/explore']}><AuthContext.Provider value={auth}><Nav/><Browser/><Link to="/chat">離開</Link><Routes><Route path="/explore" element={<ExploreDiscoveryPage/>}/><Route path="*" element={<p>別的頁面</p>}/></Routes></AuthContext.Provider></MemoryRouter>);
 await screen.findByText('BenQ 合成螢幕');const reads=publicApi.mock.calls.length;
 fireEvent.click(screen.getByText('離開'));await screen.findByText('別的頁面');fireEvent.click(screen.getByText('探索連結'));await screen.findByText('BenQ 合成螢幕');
 expect(publicApi.mock.calls.length).toBe(reads+1);expect(scrolled).not.toHaveBeenCalled();
});
it.each([['zh-TW','大家在賣、在送的二手好物，看到喜歡的，可以請 Wishlist AI 幫你代問。','網路上找到 12,345 件','已顯示 1 / 12,345'],['en-US','Second-hand finds people are selling or giving away. See one you like? Wishlist AI can ask the seller for you.','12,345 items found on the web','1 of 12,345 shown']])('says what the page is and separates thousands in %s',async(locale,intro,count,shown)=>{
 localStorage.setItem('user-locale',locale);publicApi.mockResolvedValue({...page,total:12345,counts:{listing:0,source:12345,external:0},nextCursor:'next'});
 render(view());expect(await screen.findByText(count)).toBeInTheDocument();expect(screen.getByText(shown)).toBeInTheDocument();expect(screen.getByText(intro)).toBeInTheDocument();
});

// The panels over the list are steps of their own too (返回是回到上一動): Back closes 篩選, 預算, 分類 and 贈物通知 and stays on the list.
const panels:[string,string|RegExp][]=[['篩選商品','篩選商品'],['預算','設定預算'],['所有分類','選擇商品分類']];
it.each(panels)('Back closes the %s panel and stays on the same list; a second Back leaves',async(trigger,title)=>{
 render(tab(['/before','/explore?max=1500']));await screen.findByText('BenQ 合成螢幕');const reads=publicApi.mock.calls.length;
 const button=()=>screen.getByRole('button',{name:trigger==='預算'?/^NT\$ 0–1500/:trigger});
 fireEvent.click(button());expect(await screen.findByRole('dialog',{name:title})).toBeVisible();expect(address()).toBe('/explore?max=1500');
 back();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(address()).toBe('/explore?max=1500');expect(screen.getByText('BenQ 合成螢幕')).toBeVisible();
 forward();expect(await screen.findByRole('dialog',{name:title})).toBeVisible();back();
 // Closing it by hand, twice over, is the same single step.
 fireEvent.click(button());const close=within(await screen.findByRole('dialog')).getByRole('button',{name:/^關閉/});act(()=>{close.click();close.click();});await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 fireEvent.click(button());fireEvent.keyDown(await screen.findByRole('dialog'),{key:'Escape'});await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 expect(publicApi.mock.calls.length).toBe(reads);
 back();expect(address()).toBe('/before');
});
it('Back closes 贈物通知 and shows what was followed there',async()=>{
 withGiftWatch([]);render(tab(['/before','/explore?main=gifts']));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(await screen.findByRole('button',{name:/關注贈物通知/}));await screen.findByRole('dialog',{name:'贈物通知'});
 withGiftWatch(['home']);back();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(address()).toBe('/explore?main=gifts');
 await waitFor(()=>expect(screen.queryByText('免費贈送的好物都在這裡')).not.toBeInTheDocument());
 back();expect(address()).toBe('/before');
});
it('conditions applied in a panel take its step: Back undoes them, then leaves',async()=>{
 render(tab(['/before','/explore']));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'預算'}));fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'千元以下'}));fireEvent.click(screen.getByRole('button',{name:'套用條件'}));
 await waitFor(()=>expect(address()).toBe('/explore?max=1000'));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'所有分類'}));fireEvent.change(await screen.findByRole('textbox',{name:'搜尋分類'}),{target:{value:'螢幕'}});fireEvent.click(screen.getByRole('button',{name:/3C數位 › 電腦螢幕/}));
 await waitFor(()=>expect(address()).toContain('sub=monitors'));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 back();expect(address()).toBe('/explore?max=1000');expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 back();expect(address()).toBe('/explore');back();expect(address()).toBe('/before');
});
it('applying a panel with nothing changed only closes it',async()=>{
 render(tab(['/before','/explore?max=1500']));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'篩選商品'}));await screen.findByRole('dialog');fireEvent.click(screen.getByRole('button',{name:'套用條件'}));
 await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());expect(address()).toBe('/explore?max=1500');back();expect(address()).toBe('/before');
});
it.each([
 ['zh-TW','COLLECTED','收錄日期：2026/10/24'],['zh-TW','SOURCE_POST_RANGE','原貼文大約在 2026/10/20 到 2026/10/24 之間發布'],['zh-TW','PUBLISHED','刊登日期：2026/10/24'],
 ['en-US','COLLECTED','Added on: 10/24/2026'],['en-US','SOURCE_POST_RANGE','Originally posted between 10/20/2026 and 10/24/2026'],['en-US','PUBLISHED','Listed on: 10/24/2026'],
])('shows an item as its name, photos, then price and source, in plain words (%s %s)',async(locale,dateBasis,date)=>{
 localStorage.setItem('user-locale',locale);const url='https://shopee.tw/x-i.1.2';
 publicApi.mockResolvedValue({...page,items:[{...p,canonicalUrl:url,dateBasis,date:'2026-10-24T04:00:00Z',dateEarliest:'2026-10-20T04:00:00Z',description:'固定售價、單一規格，購買按鈕可見，未獨立驗貨。。照片為賣家提供的本件實拍。'}]});
 render(view('/explore?open='+encodeURIComponent(p.key)));const dialog=await screen.findByRole('dialog');
 expect(dialog).toHaveTextContent(date);expect(dialog).toHaveTextContent('固定售價、單一規格。照片為賣家提供的本件實拍。');expect(dialog).not.toHaveTextContent(/驗貨|按鈕可見|。。|時間依據|Date basis|https?:/);
 const order=[within(dialog).getByRole('heading',{name:'BenQ 合成螢幕'}),within(dialog).getAllByRole('img')[0],within(dialog).getByText('NT$ 1,200'),within(dialog).getByRole('link',{name:locale==='zh-TW'?'到蝦皮看原賣場':'View listing on Shopee'})];
 for(let i=1;i<order.length;i++)expect(order[i-1].compareDocumentPosition(order[i])&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(order[3]).toHaveAttribute('href',url);
});

it('says who to confirm with once, no English condition is left over, and a post of a known day has one date',async()=>{
 publicApi.mockResolvedValue({...page,items:[{...p,dateBasis:'SOURCE_POST_RANGE',date:'2026-10-24T04:02:00Z',dateEarliest:'2026-10-24T04:00:00Z',description:'旋轉拍賣商品，標價350元。Used；二手八成新，有使用痕跡。。商品所在地僅為來源標示；面交與庫存須至原賣場確認。'}]});
 render(view('/explore?open='+encodeURIComponent(p.key)));const dialog=await screen.findByRole('dialog');
 expect(dialog).toHaveTextContent('原貼文在 2026/10/24 發布');expect(dialog).toHaveTextContent('標價350元。二手八成新，有使用痕跡。');expect(dialog).not.toHaveTextContent(/Used|來源標示|原賣場確認/);
 expect(dialog.textContent!.match(/賣家確認/g)).toHaveLength(1);
});
it.each(['listing','external'])('a %s says who to confirm with once too',async kind=>{
 const own={...p,kind,key:kind+':'+p.id,id:p.id,detailPath:'/listings/1',canonicalUrl:kind==='listing'?null:p.canonicalUrl};publicApi.mockResolvedValue({...page,items:[own]});
 render(view('/explore?open='+encodeURIComponent(own.key)));expect((await screen.findByRole('dialog')).textContent!.match(/賣家確認/g)).toHaveLength(1);
});

// Half a phone wide: the button says only what opens, and the line above the name says where the item is from.
it.each([
 ['zh-TW','https://shopee.tw/x-i.1.2','蝦皮','看原賣場'],['zh-TW','https://tw.carousell.com/p/x-1','旋轉拍賣','看原賣場'],['zh-TW','https://www.ruten.com.tw/item/1/','露天','看原賣場'],
 ['zh-TW','https://www.threads.com/@a/post/b','Threads','看原文'],['zh-TW','https://www.dcard.tw/f/x/p/1','Dcard','看原文'],['zh-TW','https://example.invalid/x','其他網站','看原文'],
 ['en-US','https://tw.carousell.com/p/x-1','Carousell','View listing'],['en-US','https://example.invalid/x','Another site','View post'],
])('a card names its source and has a short button (%s %s)',async(locale,url,site,label)=>{
 localStorage.setItem('user-locale',locale);publicApi.mockResolvedValue({...page,items:[{...p,canonicalUrl:url}]});render(view());
 const link=await screen.findByRole('link',{name:label}),card=link.closest('article')!;expect(link).toHaveAttribute('href',url);expect(link.firstElementChild).toHaveClass('whitespace-nowrap');
 expect(card.querySelector('.discovery-card-category')).toHaveTextContent(new RegExp('^'+site+'$'));expect(card).not.toHaveTextContent(/庫存待確認|Stock unconfirmed/);
});
it.each([
 ['zh-TW',{listing:1,source:79290,external:3},'會員刊登 1 件，網路上找到 79,293 件'],['zh-TW',{listing:2,source:0,external:0},'會員刊登 2 件'],
 ['en-US',{listing:1,source:79293,external:0},'1 item listed by members, 79,293 items found on the web'],
])('counts what members listed and what was found on the web (%s %j)',async(locale,counts,line)=>{
 localStorage.setItem('user-locale',locale);publicApi.mockResolvedValue({...page,counts,total:Object.values(counts).reduce((a,b)=>a+b,0)});render(view());
 expect(await screen.findByText(line)).toBeInTheDocument();
});
it.each([
 ['zh-TW','篩選商品','預算','賣家沒寫價格或狀況的，用價格或狀況篩選時不會列出來。','賣家沒寫價格的，設了預算就不會列出來。'],
 ['en-US','Filter products','Budget','Items whose seller did not state a price or condition are left out when you filter by it.','Items without a stated price are left out when you set a budget.'],
])('says in plain words what a filter leaves out (%s)',async(locale,filter,budget,both,priceOnly)=>{
 localStorage.setItem('user-locale',locale);render(view());await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:filter}));const dialog=await screen.findByRole('dialog');expect(dialog).toHaveTextContent(both);expect(dialog).not.toHaveTextContent(/明示|公開來源|stated\)/);
 fireEvent.keyDown(dialog,{key:'Escape'});await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 fireEvent.click(screen.getByRole('button',{name:budget}));expect(await screen.findByRole('dialog')).toHaveTextContent(priceOnly);
});

// On a phone the subcategories cover the main categories, so they are a step of their own: Back shows the main categories again.
const phone=(on:boolean)=>{vi.stubGlobal('matchMedia',(query:string)=>({matches:on&&query.includes('700px'),addEventListener(){},removeEventListener(){}}));};
const childShown=()=>screen.getByRole('dialog').querySelector('.category-columns')!.classList.contains('mobile-child');
const openChild=async()=>{fireEvent.click(screen.getByRole('button',{name:'所有分類'}));fireEvent.click(within(await screen.findByRole('dialog')).getAllByRole('button',{name:/^3C數位/})[0]);await waitFor(()=>expect(childShown()).toBe(true));};
it('Back from a phone’s 子分類 shows the main categories, then the list, then leaves',async()=>{
 phone(true);render(tab(['/before','/explore?max=1500']));await screen.findByText('BenQ 合成螢幕');const reads=publicApi.mock.calls.length;
 await openChild();back();expect(childShown()).toBe(false);expect(address()).toBe('/explore?max=1500');
 forward();expect(childShown()).toBe(true);
 // The window's own 返回 is the same step, also when pressed twice.
 const own=within(screen.getByRole('dialog')).getByRole('button',{name:'返回'});act(()=>{own.click();own.click();});await waitFor(()=>expect(childShown()).toBe(false));
 back();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(address()).toBe('/explore?max=1500');expect(publicApi.mock.calls.length).toBe(reads);
 // Closing it from there takes both steps back.
 await openChild();const close=within(screen.getByRole('dialog')).getByRole('button',{name:'關閉分類'});act(()=>{close.click();close.click();});await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 back();expect(address()).toBe('/before');
});
it('a 子分類 chosen on a phone stands right after the list it was chosen from',async()=>{
 phone(true);render(tab(['/before','/explore?max=1500']));await screen.findByText('BenQ 合成螢幕');
 await openChild();fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:/^電腦螢幕/}));
 await waitFor(()=>expect(address()).toContain('sub=monitors'));expect(address()).toContain('max=1500');expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 back();expect(address()).toBe('/explore?max=1500');expect(screen.queryByRole('dialog')).not.toBeInTheDocument();back();expect(address()).toBe('/before');
});
it('on a wide screen both columns are shown, so a main category is not a step',async()=>{
 phone(false);render(tab(['/before','/explore']));await screen.findByText('BenQ 合成螢幕');
 fireEvent.click(screen.getByRole('button',{name:'所有分類'}));fireEvent.click(within(await screen.findByRole('dialog')).getAllByRole('button',{name:/^3C數位/})[0]);
 back();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(address()).toBe('/explore');back();expect(address()).toBe('/before');
});
it('贈物通知 offers to stop only to someone who follows something',async()=>{
 withGiftWatch([]);render(view('/explore?main=gifts'));fireEvent.click(await screen.findByRole('button',{name:/關注贈物通知/}));
 const dialog=await screen.findByRole('dialog',{name:'贈物通知'});expect(await within(dialog).findByRole('button',{name:'儲存贈物通知'})).toBeDisabled();
 expect(within(dialog).queryByRole('button',{name:'停止贈物通知'})).not.toBeInTheDocument();
 // The cover starts at the top of the screen whatever spacing the page around it gives its children.
 expect(dialog.parentElement!.style.margin).toBe('0px');
});
it('stops 贈物通知 once every followed kind is taken off',async()=>{
 withGiftWatch(['home']);render(<GiftWatchDialog token="fixture" onClose={vi.fn()}/>);
 fireEvent.click(await screen.findByRole('button',{name:'家具家居'}));expect(screen.getByRole('button',{name:'停止贈物通知'})).toBeEnabled();
});
