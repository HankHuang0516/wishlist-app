import ProductInterest from '../components/ProductInterest';
import RetailPriceNote from '../components/RetailPriceNote';
import DiscoveryProductDetail, { DiscoveryPhoto as Photo, DiscoveryProductActions } from '../components/DiscoveryProductDetail';
import OriginalSourceLink from '../components/OriginalSourceLink';
import ScamLabel from '../components/ScamLabel';
import {useEffect,useLayoutEffect,useRef,useState,lazy,Suspense} from 'react';
import {Link,useLocation,useSearchParams} from 'react-router-dom';
import {Search,SlidersHorizontal,MapPin,LayoutGrid,List,ChevronDown,ArrowUpRight,X,Sparkles,Gift,Bell} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {api,ApiFailure} from '../lib/marketplaceApi';
import {publicReadAs} from '../lib/publicRead';
import {useReportProductView} from '../lib/productView';
import {isGone,keepReading,pageWake,readAgain,readText} from '../lib/steadyRead';
import ConnectionLine from '../components/ConnectionLine';
import {useGoBack,useHistoryPanel,useLeftBehind} from '../lib/goBack';
import {marketplaceOrigin} from '../lib/marketplaceUrl';
import {productOrigin} from '../lib/sourcePlatform';
import {defaultDiscovery,productPrice,productCondition,readDiscovery,discoverySearch,discoveryRequest,parseDiscovery,isRetailSort,type DiscoveryPage,type DiscoveryProduct,type DiscoveryFilters,type DiscoveryCategory} from '../lib/discovery';
import ProductWishButton,{ProductWishProvider} from '../components/ProductWishButton';
import DiscoveryCategoryPicker from '../components/DiscoveryCategoryPicker';
import MarketplaceDialog from '../components/MarketplaceDialog';
import {GiftWatchDialog} from '../components/GiftWatchControls';
import {GIFT_ZONE,readGiftWatch} from '../lib/giftWatch';
import {getDisplayLocale} from '../utils/localization';
import './exploreDiscovery.css';
import {continueDiscoveryRange,discoveryChanged,readDiscoveryRange} from '../../../mobile/shared/discoveryRange';
const DiscoveryMap=lazy(()=>import('../components/DiscoveryMap'));
const say=(zh:string,en:string)=>getDisplayLocale().startsWith('zh')?zh:en;
const count=(n:number)=>new Intl.NumberFormat(getDisplayLocale()).format(n);
const price=(p:DiscoveryProduct)=>productPrice(p,say('價格待詢問','Ask for price'));
// Orders by the 「約參考原價 N 折」 comparison each card shows, offered in every feed and in both sort menus.
const retailSortOptions=()=><><option value="retail-ratio-asc">{say('原價折數低至高','Reference %: low to high')}</option><option value="retail-ratio-desc">{say('原價折數高至低','Reference %: high to low')}</option><option value="retail-savings-desc">{say('比原價省最多','Most saved vs. reference')}</option></>;
const condition=(p:DiscoveryProduct)=>productCondition(p);

const items=(n:number)=>count(n)+(n===1?' item':' items');
// How many there are, and where from; a kind with none is not mentioned.
const foundLine=(members:number,web:number)=>say([members?`會員刊登 ${count(members)} 件`:'',web?`網路上找到 ${count(web)} 件`:''].filter(Boolean).join('，'),
  [members?`${items(members)} listed by members`:'',web?`${items(web)} found on the web`:''].filter(Boolean).join(', '));

export default function ExploreDiscoveryPage(){return <ProductWishProvider><DiscoverySession/></ProductWishProvider>;}
function DiscoverySession(){
  const {token,user}=useAuth(),[params,setParams]=useSearchParams(),filters=readDiscovery(params.toString());
  const [selectedMapKey,setSelectedMapKey]=useState<string|null>(null);
  const [mapBounds,setMapBounds]=useState<[number,number,number,number]|null>(null);
  const mapScope=filters.mode==='map'?{bbox:mapBounds??undefined}:undefined;
  const queryKey=JSON.stringify({...filters,display:'',owner:user?.id??null,session:token??null,mapScope});
  const rangeKey=JSON.stringify({...filters,display:'',mode:'',owner:user?.id??null,session:token??null,mapBounds});
  // Back from another page of the site (a 代問, a listing) shows the same products, as far as they had been loaded, at the same
  // place, without reading them again. queryKey holds the conditions and the sign-in they were read with.
  const [left,leave]=useLeftBehind<{key:string;page:DiscoveryPage;y:number}>(),[resumed]=useState(left?.key===queryKey?left:null),resuming=useRef(!!resumed);
  const loadedRange=useRef({key:rangeKey,count:resumed?.page.items.length??0});
  if(loadedRange.current.key!==rangeKey)loadedRange.current={key:rangeKey,count:0};
  const [result,setResult]=useState<{key:string;page:DiscoveryPage}|null>(resumed),[busy,setBusy]=useState(false),[moreBusy,setMoreBusy]=useState(false),[moreError,setMoreError]=useState(''),[catchingUp,setCatchingUp]=useState(false),[error,setError]=useState(''),[connection,setConnection]=useState<''|'trouble'|'down'>(''),[refresh,setRefresh]=useState(0),[retryAt,setRetryAt]=useState(0),[clock,setClock]=useState(Date.now());
  const [search,setSearch]=useState(filters.q),[detail,setDetail]=useState<DiscoveryProduct|null>(null);
  // 篩選, 預算, 分類 and 贈物通知 are steps of their own, like an open item: Back closes the panel and stays on this list.
  const {panel,inner:shownCategory,open:openPanel,enter:enterCategory,leaveInner:leaveCategory,close:closePanel}=useHistoryPanel<'filter'|'budget'|'category'|'gift'|'stack'|'map-info'>(),filterOpen=panel==='filter',budgetOpen=panel==='budget';
  // Someone who already follows gift kinds is not shown the 贈物專區 intro panel again (Hank 2026-12-03); its safety line moves to
  // the footnote. Hidden until the setting is read, so a follower never sees it flash; a failed read shows it (its button works).
  const [giftFollowing,setGiftFollowing]=useState<boolean|null>(null),[giftVersion,setGiftVersion]=useState(0);
  useEffect(()=>{if(!token||filters.main!==GIFT_ZONE)return;let live=true;
    readGiftWatch(token).then(w=>{if(live)setGiftFollowing(w.types.length>0);},()=>{if(live)setGiftFollowing(false);});
    return()=>{live=false;};},[token,filters.main,giftVersion]);
  // Read again once 贈物通知 is closed, whichever way it was closed.
  useEffect(()=>{if(panel==='gift')return()=>setGiftVersion(v=>v+1);},[panel]);
  const giftPanel=filters.main===GIFT_ZONE&&(!token||giftFollowing===false);
  const [draft,setDraft]=useState(filters),[cpBusy,setCpBusy]=useState(false),[cpNotice,setCpNotice]=useState('');const stopMore=useRef<(()=>void)|null>(null),activeQuery=useRef(queryKey),moreGate=useRef(false);activeQuery.current=queryKey;
  const page=result?.key===queryKey?result.page:null,shown=useRef(page);shown.current=page;
  useLayoutEffect(()=>{if(resumed)window.scrollTo(0,resumed.y);return()=>leave(shown.current&&{key:activeQuery.current,page:shown.current,y:window.scrollY});},[]);
  function apply(patch:Partial<DiscoveryFilters>){setParams(discoverySearch({...filters,...patch}));}
  // Conditions chosen in a panel take the panel's own step, so Back then undoes them; nothing changed just closes the panel.
  function applyPanel(patch:Partial<DiscoveryFilters>){
    const next=discoverySearch({...filters,...patch});
    if(next.toString()===discoverySearch(filters).toString())return closePanel();
    // From a panel's second step (a phone's 子分類) both steps are taken back first, so the new conditions stand right after the
    // list they were chosen from.
    if(shownCategory!==null){afterClose.current=next;closePanel();}else setParams(next,{replace:panel!==null});
  }
  const afterClose=useRef<URLSearchParams|null>(null);
  useEffect(()=>{if(panel!==null&&panel!=='stack'||!afterClose.current)return;const next=afterClose.current;afterClose.current=null;setParams(next);},[panel]);
  // The map's one answer holds every place on it, so it may take as long as it always could; anything else gets the usual ten seconds.
  const attemptMs=filters.mode==='map'?30_000:undefined;
  useEffect(()=>setSearch(filters.q),[filters.q]);
  useEffect(()=>{if(!retryAt)return;if(retryAt<=Date.now()){setRetryAt(0);setClock(Date.now());return;}const timer=window.setInterval(()=>{setClock(Date.now());if(Date.now()>=retryAt)setRetryAt(0);},1000);return()=>window.clearInterval(timer);},[retryAt]);
  const retrySeconds=Math.max(0,Math.ceil((retryAt-clock)/1000));
  useEffect(()=>{
    if(resuming.current){resuming.current=false;return()=>stopMore.current?.();}
    stopMore.current?.();moreGate.current=false;setMoreBusy(false);setMoreError('');setCatchingUp(false);setCpBusy(false);setBusy(true);setError('');setConnection('');
    if(filters.feed==='for-you'&&!token){setBusy(false);setResult(null);return;}
    let live=true;
    const stop=keepReading(get=>readDiscoveryRange(async cursor=>parseDiscovery(await get(signal=>publicReadAs<unknown>(token,discoveryRequest(filters,cursor,mapScope),{signal})),filters.mode==='map'),filters.mode==='map'?0:loadedRange.current.count,()=>!live),{
      done:data=>{loadedRange.current.count=Math.max(loadedRange.current.count,data.items.length);setResult({key:queryKey,page:data});setError('');setBusy(false);setConnection('');},
      failed:e=>{const limited=e instanceof ApiFailure&&e.status===429;setRetryAt(limited?Date.now()+(e.retryAfterMs||60000):0);setClock(Date.now());setError(limited?say('目前瀏覽較頻繁，請稍候再讀取，搜尋條件會保留。','Please wait before reading again. Your filters are preserved.'):say('暫時無法讀取商品。請重新讀取，搜尋條件會保留。','Products could not be read. Retry with your filters preserved.'));setBusy(false);setConnection('');},
      trouble:()=>setConnection('trouble'),
      down:()=>{setError('');setBusy(false);setConnection('down');},
    },pageWake,attemptMs);
    return()=>{live=false;stop();stopMore.current?.();};
  },[queryKey,refresh]);
  function more(){
    if(!page?.nextCursor||moreGate.current||retryAt>Date.now())return;moreGate.current=true;setMoreBusy(true);setMoreError('');stopMore.current?.();
    const from=page,start=page.nextCursor,key=queryKey;let live=true;const gone=()=>!live;
    const settle=()=>{moreGate.current=false;setMoreBusy(false);setCatchingUp(false);};
    const stop=keepReading(async get=>{
      const read=async(cursor:string,limit='')=>parseDiscovery(await get(signal=>publicReadAs<unknown>(token,discoveryRequest(filters,cursor,mapScope)+limit,{signal})),filters.mode==='map');
      try{const data=await read(start);if(data.snapshot!==from.snapshot)throw Error('Discovery range changed');if(filters.mode==='map'&&(data.nextCursor===start||data.items.some(p=>from.items.some(old=>old.key===p.key))))throw Error();return {...data,items:[...from.items,...data.items.filter(p=>!from.items.some(old=>old.key===p.key))]};}
      // Products changed since the list was read: it is read again up to here and goes on by itself, 60 at a time.
      catch(e){if(gone()||filters.mode==='map'||!discoveryChanged(e))throw e;setCatchingUp(true);return continueDiscoveryRange(cursor=>read(cursor,'&limit=60'),from,gone);}
    },{
      done:next=>{loadedRange.current.count=next.items.length;setResult({key,page:next});setMoreError('');setConnection('');settle();},
      failed:e=>{if(e instanceof ApiFailure&&e.status===429){setRetryAt(Date.now()+(e.retryAfterMs||60000));setClock(Date.now());}setConnection('');setMoreError(discoveryChanged(e)?say('商品一直在更新，還沒讀到下一頁。上面的商品都還在。','Products keep changing, so the next page was not read. The products above are still here.'):say('下一頁沒有讀到，上面的商品都還在。','The next page could not be read. The products above are still here.'));settle();},
      trouble:()=>setConnection('trouble'),
      down:()=>{setConnection('');setMoreError(readText('kept'));settle();},
    },pageWake,attemptMs);
    stopMore.current=()=>{live=false;stop();};
  }
  // The product list reads its next page by itself once the visitor scrolls near its end, the way the button does. Only
  // after a successful read: an error or a rate-limit wait leaves it to the visitor's own retry. The map keeps the button.
  const loadMoreAnchor=useRef<HTMLDivElement>(null),moreRef=useRef(more);moreRef.current=more;
  const autoMore=filters.mode==='list'&&!!page?.nextCursor&&!busy&&!moreBusy&&!error&&!moreError&&connection!=='down'&&retrySeconds===0;
  useEffect(()=>{
    const anchor=loadMoreAnchor.current;
    if(!autoMore||!anchor||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))moreRef.current();},{rootMargin:'0px 0px 600px 0px'});
    observer.observe(anchor);return()=>observer.disconnect();
  },[autoMore,page?.items.length]);
  // 高CP激推 in the filter drawer: how many picks each category holds under the drawer's other conditions, so the
  // category lists and the apply button can say it before the visitor applies. The loaded page answers when it is the
  // comparison feed under the same conditions (its facets count the picks); otherwise one read of that feed, without a
  // category, answers for every category. Shown only for the product list: a map area narrows what it shows.
  const cpScope=JSON.stringify({q:draft.q,source:draft.source,condition:draft.condition,county:draft.county,min:draft.min,max:draft.max,owner:user?.id??null,session:token??null});
  const loadedCpScope=JSON.stringify({q:filters.q,source:filters.source,condition:filters.condition,county:filters.county,min:filters.min,max:filters.max,owner:user?.id??null,session:token??null});
  const [cpFacets,setCpFacets]=useState<{scope:string;categories:DiscoveryCategory[]}|null>(null);
  const cpWanted=filterOpen&&draft.feed==='cp'&&filters.mode==='list',cpFromPage=filters.feed==='cp'&&!!page&&cpScope===loadedCpScope;
  useEffect(()=>{
    if(!cpWanted||cpFromPage||cpFacets?.scope===cpScope)return;
    const c=new AbortController(),scope=cpScope,timer=window.setTimeout(()=>{
      const path=discoveryRequest({...defaultDiscovery,q:draft.q,source:draft.source,condition:draft.condition,county:draft.county,min:draft.min,max:draft.max,feed:'cp',sort:'cp'})+'&limit=1';
      void publicReadAs<unknown>(token,path,{signal:c.signal}).then(raw=>{if(!c.signal.aborted)setCpFacets({scope,categories:parseDiscovery(raw).categories});}).catch(()=>{/* Without the counts the drawer reads as before. */});
    },300);
    return()=>{window.clearTimeout(timer);c.abort();};
  },[cpWanted,cpFromPage,cpScope]);
  const cpCategories=!cpWanted?null:cpFromPage?page!.categories:cpFacets?.scope===cpScope?cpFacets.categories:null;
  const cpParent=cpCategories?.find(c=>c.id===draft.main);
  const cpCount=!cpCategories?undefined:draft.sub?cpParent?.children.find(c=>c.id===draft.sub)?.count:draft.main?cpParent?.count:cpCategories.reduce((n,c)=>n+c.count,0);
  const withCpCount=(label:string,n?:number)=>n===undefined?label:say(`${label}（${count(n)}）`,`${label} (${count(n)})`);
  async function runCp(){
    if(!token||cpBusy)return;const owner=token,key=queryKey;setCpBusy(true);setCpNotice('');
    const body=Object.fromEntries(new URLSearchParams(discoveryRequest(filters,'',mapScope).split('?')[1]));
    try{const r=await api<{state:string;evaluated:number;reason?:string}>(owner,'/discovery/cp-evaluations',{method:'POST',body:JSON.stringify(body)});if(activeQuery.current!==key)return;setCpNotice(r.reason==='INSUFFICIENT_RETAIL_PRICE_EVIDENCE'?say('新品原價或相同規格的資料尚未齊備，暫不提供比較。','There is insufficient evidence for a comparison.'):say(`已完成 ${r.evaluated} 件商品的比較，資料不足的商品暫不提供比較。`,`${r.evaluated} products assessed. Items without sufficient evidence remain uncompared.`));setRefresh(n=>n+1);}
    catch(e){if(activeQuery.current===key)setCpNotice(e instanceof ApiFailure&&e.status===429?say('本次核對額度已用完，請稍後再試；可繼續查看既有比較資料。','Evaluation capacity is reached. Try later; existing comparisons remain available.'):say('這次核對結果尚未確認，請稍後再讀取既有資料。','This check is unconfirmed. Refresh existing comparison evidence later.'));}
    finally{if(activeQuery.current===key)setCpBusy(false);}
  }
  const selected=page?.categories.find(c=>c.id===filters.main),selectedChild=selected?.children.find(c=>c.id===filters.sub);
  const activeCount=[filters.main,filters.source!=='all'?filters.source:'',filters.condition,filters.county,filters.min,filters.max].filter(Boolean).length;
  const title=filters.feed==='for-you'?say('為你挑選','Picked for you'):filters.feed==='cp'?say('高CP激推','High value picks'):selectedChild?say(selectedChild.label,selectedChild.en):selected?say(selected.label,selected.en):say('最新上架','Fresh finds');
  // The open item is an address of its own (open=<key>), one step after the list: the browser's Back closes it and shows the list
  // where it was, and Back from its 代問 or chat shows it again over the same search (返回是回到上一步, Hank 2026-12-03).
  // openedHere marks a step taken from the list, so 關閉 takes that same step back and leaves nothing behind in the history. An
  // item whose address was opened directly has no list before it: Back leaves the way the visitor came, 關閉 puts the list in its place.
  const openKey=params.get('open'),openedHere=(useLocation().state as {openedHere?:boolean}|null)?.openedHere===true;
  const listSearch=new URLSearchParams(params);listSearch.delete('open');const goBack=useGoBack('/explore?'+listSearch);
  // What the address says once the last step has landed, so a second click before that does not take a second step.
  const heading=useRef(openKey);useEffect(()=>{heading.current=openKey;},[openKey]);
  function openProduct(p:DiscoveryProduct){
    if(heading.current===p.key)return;const fromList=heading.current===null;heading.current=p.key;setDetail(p);
    setParams(prev=>{const next=new URLSearchParams(prev);next.set('open',p.key);return next;},{replace:!fromList,state:{openedHere:fromList||openedHere}});
  }
  function closeProduct(){if(heading.current===null)return;heading.current=null;if(openedHere)goBack();else setParams(listSearch,{replace:true});}
  // The open item may be one the page did not read (a map stack's, or past the loaded list): it is then read by itself.
  useEffect(()=>{if(!openKey||detail?.key===openKey||!page)return;const item=page.items.find(p=>p.key===openKey);if(item)setDetail(item);},[openKey,page]);
  // An open= item the page did not read (a map stack's, or past the loaded list) is read by itself, once per item: reading more of
  // the list does not send it again. A failed read says so and can be tried again.
  const openInPage=!!openKey&&!!page?.items.some(p=>p.key===openKey),pageSettled=!!page||!!error||connection==='down',detailRef=useRef(detail);detailRef.current=detail;
  const [openRead,setOpenRead]=useState<{key:string;say:string;attempt:number}|null>(null);
  const openAttempt=openRead?.key===openKey?openRead.attempt:0;
  useEffect(()=>{if(!openKey||openInPage||!pageSettled||detailRef.current?.key===openKey)return;
    const [kind,id]=openKey.split(':');if(!['listing','source','external'].includes(kind)||!/^[0-9a-f-]{36}$/i.test(id??''))return;
    const tell=(text:string)=>setOpenRead({key:openKey,say:text,attempt:openAttempt});tell('');
    return keepReading(async get=>{const found=parseDiscovery(await get(signal=>publicReadAs<unknown>(token,`/discovery/products/${kind}/${id}`,{signal}))).items[0];if(found?.key!==openKey)throw Error('Other product');return found;},{
      done:found=>{tell('');setDetail(found);},
      failed:e=>tell(isGone(e)?readText('gone'):e instanceof ApiFailure&&e.status===429?say('請求暫時受限，請稍後再讀取；不代表商品已停止公開。','Requests are limited for now. Try again later; the item may still be public.'):readText('unreadable')),
      trouble:()=>tell(readText('reconnecting')),
      down:()=>tell(readText('fresh')),
    },pageWake);},[openKey,openInPage,pageSettled,openAttempt,token]);
  const openIssue=openKey&&openRead?.key===openKey&&detail?.key!==openKey&&!openInPage?openRead.say:'';
  // 商品瀏覽次數: one report when the detail dialog is actually showing this product.
  useReportProductView(detail?.kind,detail?.id,!!detail&&detail.key===openKey);
  // An opened map stack is a step too: Back collapses it and stays on the map, one more Back leaves the map. Collapsing it any
  // other way takes the same step back. A step whose stack is gone (after a reload, or back from another page) is taken back by itself.
  const [stackOpen,setStackOpen]=useState(false);
  useEffect(()=>{if(stackOpen)openPanel('stack');},[stackOpen]);
  useEffect(()=>{if(panel==='stack'&&!stackOpen&&!afterClose.current)closePanel();},[panel,stackOpen]);
  // One map stack's products, a batch at a time, under the same conditions as the map.
  const loadStack=async(places:[number,number][],cursor:string,wanted:AbortSignal)=>parseDiscovery(await readAgain(signal=>publicReadAs<unknown>(token,discoveryRequest(filters,cursor,{bbox:mapScope?.bbox,at:places}),{signal}),wanted),true);
  return <section className={'explore-discovery '+(filters.mode==='map'?'in-map':'')} aria-label={say('探索商品','Explore products')}>
    <ConnectionLine text={connection==='trouble'?readText('reconnecting'):connection==='down'&&page?readText('keptLine'):''}/>
    <div className="discovery-heading"><div><p className="discovery-eyebrow">FIND YOUR NEXT LITTLE JOY</p><h1>{filters.mode==='map'?say('探索地圖','Explore map'):say('探索','Explore')}<span className="discovery-title-dot">.</span></h1></div><button className="discovery-map-link" aria-pressed={filters.mode==='map'} onClick={()=>apply({mode:filters.mode==='map'?'list':'map'})}><MapPin size={17}/>{filters.mode==='map'?say('商品列表','Product list'):say('探索地圖','Explore map')}<ArrowUpRight size={14}/></button></div>
    {filters.mode==='list'&&<p className="discovery-intro">{say('大家在賣、在送的二手好物，看到喜歡的，可以請 Wishlist AI 幫你代問。','Second-hand finds people are selling or giving away. See one you like? Wishlist AI can ask the seller for you.')}</p>}
    <form className="discovery-search-row" onSubmit={e=>{e.preventDefault();apply({q:search.trim()});}}><label className="discovery-search"><Search size={21}/><input aria-label={say('搜尋商品或品牌','Search products or brands')} placeholder={say('搜尋商品或品牌','Search products or brands')} value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" aria-label={say('清除搜尋','Clear search')} onClick={()=>{setSearch('');apply({q:''});}}><X size={17}/></button>}<button className="discovery-search-submit" type="submit">{say('搜尋','Search')}</button></label><button type="button" className="discovery-filter-icon" aria-label={say('篩選商品','Filter products')} onClick={()=>{setDraft(filters);openPanel('filter');}}><SlidersHorizontal size={20}/>{activeCount>0&&<b>{activeCount}</b>}</button></form>
    <nav hidden={filters.mode==='map'} className="discovery-tabs" aria-label={say('探索動態','Explore feeds')}>{[['for-you',say('你會想要','For you')],['latest',say('最新上架','New arrivals')],['cp',say('高CP激推','High value')]].map(([id,label])=><button key={id} aria-current={filters.feed===id?'page':undefined} className={filters.feed===id?'active':''} onClick={()=>apply({feed:id,sort:id==='for-you'?'recommended':id==='cp'?'cp':'newest'})}>{id==='cp'&&<Sparkles size={15}/>} {label}</button>)}</nav>
    <div className="discovery-toolbar"><div className="discovery-toolbar-filters"><DiscoveryCategoryPicker categories={page?.categories??result?.page.categories??[]} main={filters.main} sub={filters.sub} open={panel==='category'} inner={shownCategory} onOpen={()=>openPanel('category')} onEnter={enterCategory} onLeaveInner={leaveCategory} onClose={closePanel} onChange={(main,sub)=>applyPanel({main,sub,...(main&&filters.feed==='for-you'&&page?.total===0?{feed:'latest',sort:'newest'}:{})})} storageKey={'wishlist-category-recents:'+marketplaceOrigin()+':'+(user?.id??'guest')}/>
      <button className={'discovery-filter '+(filters.min||filters.max?'is-selected':'')} onClick={()=>{setDraft(filters);openPanel('budget');}}>{filters.min||filters.max?`NT$ ${filters.min||'0'}–${filters.max||'∞'}`:say('預算','Budget')}<ChevronDown size={14}/></button>
      <label className={'discovery-filter discovery-area '+(filters.county?'is-selected':'')}><span className="sr-only">{say('地區','Area')}</span><select aria-label={say('地區','Area')} value={filters.county} onChange={e=>apply({county:e.target.value})}><option value="">{say('所有地區','All areas')}</option>{(page?.counties??[]).map(c=><option key={c}>{c}</option>)}</select><ChevronDown size={14}/></label>
    </div><div className="discovery-view-controls"><label className="discovery-sort"><span className="sr-only">{say('排序','Sort')}</span><select aria-label={say('排序','Sort')} value={filters.sort} onChange={e=>apply({sort:e.target.value})}><>{filters.feed==='for-you'&&<option value="recommended">{say('願望相關優先','Best wish match')}</option>}{filters.feed==='cp'&&<option value="cp">{say('比較結果優先','Comparison picks first')}</option>}<option value="newest">{say('最新優先','Newest first')}</option></><option value="price-asc">{say('價格低至高','Price: low to high')}</option><option value="price-desc">{say('價格高至低','Price: high to low')}</option>{retailSortOptions()}</select><ChevronDown size={13}/></label><div className="discovery-display"><button aria-label={say('格狀顯示','Grid view')} aria-pressed={filters.display==='grid'} onClick={()=>apply({display:'grid'})}><LayoutGrid size={18}/></button><button aria-label={say('列表顯示','List view')} aria-pressed={filters.display==='list'} onClick={()=>apply({display:'list'})}><List size={20}/></button></div></div></div>
    <div className="discovery-results-heading"><div><h2>{title}</h2><p aria-live="polite">{busy?say('正在尋找好物…','Finding good things…'):page?foundLine(page.counts.listing,page.counts.source+page.counts.external):''}</p>{isRetailSort(filters.sort)&&<p className="discovery-sort-note">{filters.sort==='retail-savings-desc'?say('已查到參考原價的商品依省下金額排在前面，沒有參考原價的商品排在最後。','Items with a reference price come first, by amount saved; items without one are listed last.'):say('已查到參考原價的商品依折數排在前面，沒有參考原價的商品排在最後。','Items with a reference price come first, by % of that price; items without one are listed last.')}</p>}</div>{activeCount>0&&<button className="discovery-reset" onClick={()=>setParams(discoverySearch({...defaultDiscovery,q:filters.q,feed:filters.feed,display:filters.display,mode:filters.mode}))}>{say('清除篩選','Clear filters')}<X size={13}/></button>}</div>
    {giftPanel&&filters.mode==='list'&&<div className="discovery-gift-panel"><div className="tx"><b><Gift size={18} aria-hidden="true"/>{say('免費贈送的好物都在這裡','Everything here is given away for free')}</b>{say('依商品類型分類。關注想要的類型，有新的贈物就通知你，也可以讓 Wishlist 立刻統一幫你代問。','Sorted by kind. Follow the kinds you want to be told about new ones, and let Wishlist ask the giver for you right away.')}<br/>{say('請在公開地點面交，不要先付運費或提供個人資料給不認識的人。','Meet in a public place, and never pay a fee first or give personal details to strangers.')}</div>{token?<button onClick={()=>openPanel('gift')}><Bell size={16} aria-hidden="true"/>{say('關注贈物通知','Follow giveaways')}</button>:<Link to={'/login?next='+encodeURIComponent('/explore?main='+GIFT_ZONE)}><Bell size={16} aria-hidden="true"/>{say('登入後關注贈物通知','Sign in to follow giveaways')}</Link>}</div>}
    {openIssue&&<div className="discovery-status" role="alert"><p>{openIssue}</p><button onClick={()=>setOpenRead(r=>r&&{key:r.key,say:'',attempt:r.attempt+1})}>{say('重新讀取','Refresh')}</button><button onClick={closeProduct}>{say('關閉','Close')}</button></div>}
    {error&&<div className="discovery-status" role="alert"><p>{error}</p><button disabled={retrySeconds>0||busy} onClick={()=>setRefresh(n=>n+1)}>{retrySeconds>0?say(`請等候 ${retrySeconds} 秒`,`Wait ${retrySeconds}s`):say('重新讀取','Refresh')}</button>{page?.nextCursor&&<button onClick={more} disabled={moreBusy||retrySeconds>0}>{say('重試下一頁','Retry next page')}</button>}</div>}
    {connection==='down'&&!page&&<div className="discovery-status" role="alert"><p>{readText('fresh')}</p><button onClick={()=>setRefresh(n=>n+1)}>{say('重新讀取','Refresh')}</button></div>}
    {busy&&!page&&<div className="discovery-grid" aria-busy="true">{Array.from({length:8},(_,i)=><div key={i} className="discovery-skeleton"><div/><span/><span/></div>)}</div>}
    {!busy&&filters.feed==='for-you'&&!token&&<div className="discovery-empty"><Sparkles size={30}/><h3>{say('從你的願望開始','Start with your wishes')}</h3><p>{say('登入後，依你的願望名稱與購買上限推薦商品。','Sign in for picks matching your wishes and budget.')}</p><Link to="/login">{say('登入 Wishlist','Sign in')}</Link></div>}
    {!busy&&filters.feed==='cp'&&page&&<div className="discovery-cp-panel"><div><Sparkles size={20}/><strong>{say('看懂價格，再決定','Understand the price before deciding')}</strong></div><p>{say('折數以商品售價與同型號／規格的參考原價計算。點擊商品的折數，即可查看原價、來源與查核時間。參考原價可能是上市建議售價，不代表目前最低新品價；品況與庫存仍需向賣家確認。','The comparison uses the asking price and a same-model/specification reference price. Select the price comparison to see the original price, source and check date. The reference may be launch MSRP rather than today’s lowest new price. Confirm condition and availability with the seller.')}</p>{page.cpStatus?.pending?token?<button disabled={cpBusy||!page.cpStatus.providerConfigured} onClick={()=>void runCp()}>{cpBusy?say('正在核對比較依據…','Checking comparison evidence…'):say('核對這批商品的比較依據','Check this batch’s evidence')}</button>:<Link to="/login">{say('登入以核對比較依據','Sign in to check evidence')}</Link>:<p>{page.total?say('以下商品已有可核對的比較資料。','These items have attributable comparison evidence.'):say('目前資料不足以提供可靠比較，可調整分類或稍後再來。','Current evidence is insufficient for reliable comparisons. Try another category or return later.')}</p>}{page.cpStatus?.assessments&&page.cpStatus.assessments.length>0&&<details className="discovery-cp-records"><summary>{say('查看核對紀錄','View comparison records')}</summary>{page.cpStatus.assessments.map(a=><div key={a.key}><strong>{a.title}</strong>{!a.retail&&<span>{say('尚無可核對原價','No attributable original price')}</span>}<RetailPriceNote retail={a.retail} conversion={a.conversion}/><small>{new Date(a.evaluatedAt).toLocaleString(getDisplayLocale())}</small></div>)}</details>}{cpNotice&&<p role="status">{cpNotice}</p>}{page.cpStatus&&!page.cpStatus.providerConfigured&&<p>{say('比較資料暫時無法更新，既有有效依據仍可查看。','Comparison updates are unavailable; existing valid evidence remains visible.')}</p>}</div>}
    {!busy&&filters.feed!=='cp'&&page?.total===0&&<div className="discovery-empty"><Search size={30}/><h3>{filters.feed==='for-you'?say('還沒遇到符合願望的商品','No wish matches yet'):say('換個條件，再找找','Try another search')}</h3><p>{filters.feed==='for-you'?say('先選上方感興趣的分類逛逛；加入商品與預算後，個人推薦會依真實願望更新。','Choose a category above to browse your interests. Add wishes and budgets to guide your personal recommendations.'):say('目前沒有符合全部條件的商品，可調整預算或分類。','No products match all filters. Try another budget or category.')}</p>{filters.feed==='for-you'?<Link to="/wishes">{say('編輯我的願望','Edit my wishes')}</Link>:<button onClick={()=>setParams(new URLSearchParams())}>{say('看看全部商品','Browse all products')}</button>}</div>}
    {page&&filters.mode==='list'&&<div className={'discovery-grid '+(filters.display==='list'?'as-list':'')} data-testid="discovery-products">{page.items.map(p=><article key={p.key} className="discovery-card" data-product-key={p.key}>
      <div className="discovery-photo"><button className="discovery-open-photo" onClick={()=>openProduct(p)} aria-label={say('查看商品：','View product: ')+p.title}><Photo src={p.thumbnailUrl} title={p.title}/></button><ProductWishButton product={p}/>{p.photos.length>1&&<span className="discovery-photo-count">{p.photos.length} {say('張','photos')}</span>}</div>
      <div className="discovery-card-body"><p className="discovery-card-category">{productOrigin(p)}</p><button className="discovery-product-title" onClick={()=>openProduct(p)}><span>{p.title}</span></button>{p.scamCaseUrl&&<ScamLabel url={p.scamCaseUrl}/>}<strong className="discovery-price">{price(p)}</strong><RetailPriceNote retail={p.retail??p.cp?.retail} currentPrice={p.price} currency={p.currency} unitVerified={p.priceUnitVerified}/><p className="discovery-card-meta">{condition(p)}{p.county?' · '+p.county:''}</p><ProductInterest kind={p.kind} id={p.id} compact/>{p.match&&<p className="discovery-match"><Sparkles size={12}/>{p.match.reasons.includes('BUDGET')?say('符合你的願望與預算','Matches your wish & budget'):say('符合你的願望','Matches your wish')}</p>}{p.kind!=='listing'&&p.canonicalUrl&&<div className="mt-2"><OriginalSourceLink url={p.canonicalUrl} compact /></div>}</div>
    </article>)}</div>}
    {filters.mode==='map'&&<>{mapBounds&&<div className="discovery-map-scope"><button className="discovery-reset" onClick={()=>setMapBounds(null)}>{say('清除地圖範圍','Clear map area')}</button></div>}{page&&<Suspense fallback={<p aria-busy="true">{say('正在載入地圖…','Loading map…')}</p>}><DiscoveryMap page={page} loadStack={loadStack} stepped={panel!==null||!!openKey} onExpanded={setStackOpen} info={panel==='map-info'} onInfo={open=>open?openPanel('map-info'):closePanel()} onStale={()=>setRefresh(n=>n+1)} onList={()=>apply({mode:'list'})} initialSelection={selectedMapKey} onSelection={setSelectedMapKey} onOpen={openProduct} onSearchBounds={setMapBounds}/></Suspense>}</>}
    {page?.nextCursor&&filters.mode!=='map'&&<div ref={loadMoreAnchor} className="discovery-load-more"><button disabled={moreBusy||retrySeconds>0} onClick={more}>{moreBusy?say('讀取中…','Loading…'):say('探索更多商品','Discover more')}</button><span>{say(`已顯示 ${count(page.items.length)} / ${count(page.total)}`,`${count(page.items.length)} of ${count(page.total)} shown`)}</span>
      {catchingUp&&<p role="status" className="discovery-more-note">{say('商品有更新，正在重新整理…','Products changed. Refreshing…')}</p>}
      {moreError&&<div className="discovery-status" role="alert"><p>{moreError}</p><button disabled={retrySeconds>0||busy} onClick={()=>setRefresh(n=>n+1)}>{retrySeconds>0?say(`請等候 ${retrySeconds} 秒`,`Wait ${retrySeconds}s`):say('重新讀取','Refresh')}</button><button onClick={more} disabled={moreBusy||retrySeconds>0}>{say('重試下一頁','Retry next page')}</button></div>}</div>}
    {page&&<p className="discovery-footnote">{say('網路上找到的商品，還有沒有貨、狀況和怎麼交易，請跟原賣家確認。','For items found on the web, check availability, condition and terms with the original seller.')}{filters.main===GIFT_ZONE&&!giftPanel&&say(' 贈物請在公開地點面交，不要先付運費或提供個人資料給不認識的人。',' Meet givers in a public place, and never pay a fee first or give personal details to strangers.')}{page.unknownPriceExcluded&&say(' 設了預算，只會列出寫明台幣價格的商品。',' With a budget set, only items with a stated TWD price are listed.')}</p>}
    {(filterOpen||budgetOpen)&&<MarketplaceDialog title={budgetOpen?say('設定預算','Set budget'):say('篩選商品','Filter products')} closeLabel={say('關閉','Close')} onClose={closePanel}>
      <form className="discovery-filter-form" onSubmit={e=>{e.preventDefault();applyPanel({min:draft.min,max:draft.max,...(filterOpen?{main:draft.main,sub:draft.sub,source:draft.source,condition:draft.condition,county:draft.county,feed:draft.feed,sort:draft.feed===filters.feed?draft.sort:draft.feed==='for-you'?'recommended':draft.feed==='cp'?'cp':'newest'}:{})});}}>
        <p>{say('預算範圍（NT$）','Budget range (NT$)')}</p><div className="discovery-budget-inputs"><label>{say('最低價格','Minimum')}<input inputMode="decimal" type="number" min="0" max="99999999" step="0.01" value={draft.min} onChange={e=>setDraft(d=>({...d,min:e.target.value}))}/></label><span>—</span><label>{say('最高價格','Maximum')}<input inputMode="decimal" type="number" min={draft.min||'0'} max="99999999" step="0.01" value={draft.max} onChange={e=>setDraft(d=>({...d,max:e.target.value}))}/></label></div>
        <div className="discovery-budget-presets">{[['','1000',say('千元以下','Under 1,000')],['1000','5000','1,000–5,000'],['5000','','5,000+']].map(([min,max,label])=><button type="button" key={label} onClick={()=>setDraft(d=>({...d,min,max}))}>{label}</button>)}<button type="button" onClick={()=>setDraft(d=>({...d,min:'',max:''}))}>{say('不限','Any price')}</button></div>
        {filterOpen&&<><label>{say('主分類','Category')}<select value={draft.main} onChange={e=>setDraft(d=>({...d,main:e.target.value,sub:''}))}><option value="">{say('所有分類','All categories')}</option>{(page?.categories??result?.page.categories??[]).map(c=><option key={c.id} value={c.id}>{withCpCount(say(c.label,c.en),cpCategories?.find(x=>x.id===c.id)?.count)}</option>)}</select></label>{draft.main&&<label>{say('子分類','Subcategory')}<select value={draft.sub} onChange={e=>setDraft(d=>({...d,sub:e.target.value}))}><option value="">{say('全部子分類','All subcategories')}</option>{(page?.categories??result?.page.categories??[]).find(c=>c.id===draft.main)?.children.map(c=><option key={c.id} value={c.id}>{withCpCount(say(c.label,c.en),cpParent?.children.find(x=>x.id===c.id)?.count)}</option>)}</select></label>}<label>{say('排序','Sort')}<select value={draft.sort} onChange={e=>setDraft(d=>({...d,sort:e.target.value}))}><option value="newest">{say('最新優先','Newest first')}</option><option value="price-asc">{say('價格低至高','Price: low to high')}</option><option value="price-desc">{say('價格高至低','Price: high to low')}</option>{retailSortOptions()}{draft.feed==='for-you'&&<option value="recommended">{say('願望相關優先','Best wish match')}</option>}{draft.feed==='cp'&&<option value="cp">{say('比較結果優先','Comparison picks first')}</option>}</select></label><label>{say('瀏覽內容','Browse feed')}<select value={draft.feed} onChange={e=>setDraft(d=>({...d,feed:e.target.value,sort:e.target.value==='for-you'?'recommended':e.target.value==='cp'?'cp':'newest'}))}><option value="latest">{say('最新上架','New arrivals')}</option><option value="for-you">{say('為你推薦','For you')}</option><option value="cp">{say('高CP激推','High value')}</option></select></label><label>{say('商品來源','Source')}<select value={draft.source} onChange={e=>setDraft(d=>({...d,source:e.target.value}))}><option value="all">{say('全部來源','All sources')}</option><option value="listing">{say('會員刊登','Member listings')}</option><option value="source">{say('網路上找到的','Found on the web')}</option><option value="external">{say('合作網站','Partner sites')}</option></select></label><label>{say('商品狀況','Condition')}<select value={draft.condition} onChange={e=>setDraft(d=>({...d,condition:e.target.value}))}><option value="">{say('所有狀況','All conditions')}</option><option value="NEW">{say('全新','New')}</option><option value="USED">{say('二手','Used')}</option><option value="UNKNOWN">{say('新舊未確認','Condition not confirmed')}</option></select></label><label>{say('地區','Area')}<select value={draft.county} onChange={e=>setDraft(d=>({...d,county:e.target.value}))}><option value="">{say('所有地區','All areas')}</option>{page?.counties.map(c=><option key={c}>{c}</option>)}</select></label></>}
        <p className="discovery-footnote">{filterOpen?say('沒有價格或新舊還沒確認的，用價格或狀況篩選時不會列出來。','Items with no price, or whose condition is not confirmed, are left out when you filter by it.'):say('賣家沒寫價格的，設了預算就不會列出來。','Items without a stated price are left out when you set a budget.')}</p><button className="discovery-primary" type="submit">{cpCount!==undefined?say(`套用條件（${count(cpCount)} 件）`,`Apply filters (${count(cpCount)} ${cpCount===1?'item':'items'})`):say('套用條件','Apply filters')}</button>
      </form>
    </MarketplaceDialog>}
    {panel==='gift'&&token&&<GiftWatchDialog token={token} preset={filters.sub} onClose={closePanel}/>}
    {detail && detail.key===openKey && <MarketplaceDialog wide title={say('商品詳情', 'Item details')} closeLabel={say('關閉', 'Close')} onClose={closeProduct} footer={<DiscoveryProductActions item={detail} />}><DiscoveryProductDetail key={detail.key} item={detail} /></MarketplaceDialog>}
  </section>;
}
