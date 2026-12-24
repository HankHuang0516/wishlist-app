import {useEffect,useMemo,useRef,useState} from 'react';
import {Map as MapLibreMap,setWorkerUrl} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {libertyZhHantStyle} from '../lib/libertyZhHantStyle';
import {discoveryMapLayout} from '../lib/discoveryMapLayout';
import {discoveryMapStacks,type MapStack} from '../lib/discoveryMapStacks';
import {productPrice,MAP_STACK_POINTS,type DiscoveryPage,type DiscoveryProduct} from '../lib/discovery';
import {getDisplayLocale} from '../utils/localization';
import {ApiFailure} from '../lib/marketplaceApi';
import {DiscoveryPhoto} from './DiscoveryProductDetail';
import ProductWishButton from './ProductWishButton';
import ProductInterest from './ProductInterest';
import RetailPriceNote from './RetailPriceNote';
import MarketplaceDialog from './MarketplaceDialog';
import ScamLabel from './ScamLabel';
import './DiscoveryMap.css';
setWorkerUrl(workerUrl);
const say=(zh:string,en:string)=>getDisplayLocale().startsWith('zh')?zh:en;
type Bounds=[number,number,number,number];
type Stack=MapStack&{count:number;previews:string[];places:[number,number][]};
// One opened stack: its products in the batches they were read in. Each batch keeps its own arrangement, so reading the next
// batch adds below and never moves a thumbnail the visitor is looking at.
// stale: the stack changed while it was read (a 409, another snapshot, a cursor that does not move); it is read again from the start.
type Pile={stack:string;batches:DiscoveryProduct[][];total:number;nextCursor:string|null;snapshot:string;busy:boolean;stale:boolean;error:string};
const fmt=(n:number)=>n.toLocaleString('en-US');
const inView=(node:{x:number;y:number;size:number},scroller:Element|null|undefined)=>!scroller||scroller.clientHeight===0||node.x+node.size>=scroller.scrollLeft&&node.x<=scroller.scrollLeft+scroller.clientWidth&&node.y+node.size>=scroller.scrollTop&&node.y<=scroller.scrollTop+scroller.clientHeight;
const visible=(p:DiscoveryProduct,now:number)=>!!p.mapLocation&&(!p.mapLocation.visibleUntil||Date.parse(p.mapLocation.visibleUntil)>now);

export default function DiscoveryMap({page,loadStack,onOpen,onSearchBounds,onSelection,onList,onStale}:{page:DiscoveryPage;loadStack:(places:[number,number][],cursor:string,signal:AbortSignal)=>Promise<DiscoveryPage>;onOpen:(p:DiscoveryProduct)=>void;onSearchBounds:(bounds:Bounds)=>void;initialSelection?:string|null;onSelection?:(key:string|null)=>void;onList?:()=>void;onStale?:()=>void}){
 const frame=useRef<HTMLDivElement>(null),surface=useRef<HTMLDivElement>(null),mapRef=useRef<MapLibreMap|null>(null),latest=useRef(page);latest.current=page;
 const blankStart=useRef<{x:number;y:number;id:number}|null>(null);
 const tiles=useRef(new Map<string,HTMLButtonElement>()),animations=useRef<Animation[]>([]),motionSequence=useRef(0),preview=useRef<HTMLDivElement>(null);
 const [info,setInfo]=useState(false),[width,setWidth]=useState(320),[frameHeight,setFrameHeight]=useState(480),[fontScale,setFontScale]=useState(1),[ready,setReady]=useState(false),[mapIssue,setMapIssue]=useState(''),[attempt,setAttempt]=useState(0);
 const [selected,setSelected]=useState<string|null>(null),[point,setPoint]=useState<[number,number]|null>(null),[now,setNow]=useState(Date.now()),[reduced,setReduced]=useState(false),[paused,setPaused]=useState(false),[animating,setAnimating]=useState(false),[slow,setSlow]=useState(false),[replay,setReplay]=useState(0),[photoAttempts,setPhotoAttempts]=useState<Record<string,number>>({});
 const [stacks,setStacks]=useState<Stack[]>([]),[active,setActive]=useState<Stack|null>(null),[closing,setClosing]=useState(false),[pile,setPile]=useState<Pile|null>(null);
 const activeRef=useRef(active);activeRef.current=active;const collapseFrom=useRef(new Map<string,string>()),pileRead=useRef<AbortController|null>(null),pileRef=useRef(pile);pileRef.current=pile;
 // Every product of the result that has a place is on the map: mapPoints counts them by place. Only an opened stack reads products.
 const points=page.mapPoints??[],locatedTotal=page.mapTotals?.located??0,unmappedTotal=page.mapTotals?.unmapped??0;
 const catalog=page.categories.map(c=>({...c,label:say(c.label,c.en),children:c.children.map(s=>({...s,label:say(s.label,s.en)}))}));
 const batches=active&&pile?.stack===active.key?pile.batches.map(b=>b.filter(p=>visible(p,now))):[],expanded=batches.flat();
 const pileTotal=active&&pile?.stack===active.key?pile.total:active?.count??0,pileMore=!!(active&&pile?.stack===active.key&&pile.nextCursor);
 const layout=useMemo(()=>{
  const nodes:ReturnType<typeof discoveryMapLayout>['nodes']=[],headings:ReturnType<typeof discoveryMapLayout>['headings']=[],boxes:ReturnType<typeof discoveryMapLayout>['boxes']=[],labels:{key:string;y:number;label:string}[]=[];
  let top=0,canvasWidth=Math.max(280,Math.floor(width)),first='[]',read=0;
  batches.forEach((batch,index)=>{
   if(index){labels.push({key:'batch:'+index,y:top+4,label:say(`第 ${fmt(read+1)}–${fmt(read+batch.length)} 件`,`Items ${fmt(read+1)}–${fmt(read+batch.length)}`)});top+=32*Math.max(1,fontScale);}
   const part=discoveryMapLayout(batch,catalog,width,fontScale),bottom=Math.max(0,...part.boxes.map(b=>b.y+b.height))+4;canvasWidth=part.width;
   if(!index)first=JSON.stringify(part.nodes);
   nodes.push(...part.nodes.map(n=>({...n,y:n.y+top})));headings.push(...part.headings.map(h=>({...h,key:index+':'+h.key,y:h.y+top})));boxes.push(...part.boxes.map(b=>({...b,key:index+':'+b.key,y:b.y+top})));
   top+=bottom;read+=batch.length;
  });
  return {width:canvasWidth,height:Math.max(420,top+4),nodes,headings,boxes,labels,first};
 },[JSON.stringify(batches.map(b=>b.map(p=>[p.key,p.mainId,p.subId]))),JSON.stringify(catalog),width,fontScale]);
 const signature=layout.first,selectedItem=expanded.find(p=>p.key===selected);
 const selectedRef=useRef(selectedItem);selectedRef.current=selectedItem;
 const positions=useMemo(()=>new Map(layout.nodes.map(n=>[n.key,n])),[layout]);
 const stop=()=>{motionSequence.current++;animations.current.forEach(a=>a.cancel());animations.current=[];setPaused(false);setAnimating(false);};
 const clear=()=>{stop();pileRead.current?.abort();pileRead.current=null;setPile(null);setActive(null);setClosing(false);setSelected(null);setPoint(null);};
 const collapse=(immediate=false)=>{if(immediate||reduced){clear();return;}if(activeRef.current){pileRead.current?.abort();pileRead.current=null;setPile(p=>p?.busy?{...p,busy:false}:p);const scroller=frame.current?.querySelector('.discovery-map-canvas-scroll');collapseFrom.current=new Map([...tiles.current].filter(([key])=>{const node=positions.get(key);return !!node&&inView(node,scroller);}).map(([key,element])=>[key,getComputedStyle(element).transform]));setSelected(null);setPoint(null);setClosing(true);}};
 const refreshStacks=()=>{const m=mapRef.current;if(!m)return;const all=latest.current.mapPoints??[],byKey=new Map(all.map(p=>[p.coordinates.join(','),p]));
  setStacks(discoveryMapStacks(all.map(p=>{const xy=m.project(p.coordinates);return {key:p.coordinates.join(','),x:xy.x,y:xy.y,coordinates:p.coordinates};})).map(stack=>{
   const members=stack.keys.map(k=>byKey.get(k)!).sort((a,b)=>b.count-a.count);
   return {...stack,count:members.reduce((n,p)=>n+p.count,0),previews:members.flatMap(p=>p.previews).slice(0,3),places:members.map(p=>p.coordinates)};
  }));};
 const project=()=>{refreshStacks();const p=selectedRef.current,m=mapRef.current;if(!p?.mapLocation||!m){setPoint(null);return;}const xy=m.project(p.mapLocation.coordinates);setPoint([xy.x,xy.y]);};
 const fit=()=>{const m=mapRef.current,ps=latest.current.mapPoints??[];if(!m||!ps.length)return;const xs=ps.map(p=>p.coordinates[0]),ys=ps.map(p=>p.coordinates[1]);m.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],{padding:48,maxZoom:10,duration:0});};
 // Reads the opened stack's next batch (the first when it has none). A newer opening or a new result drops an older answer.
 const readPile=(stack:Stack,restart=false)=>{
  const current=!restart&&pileRef.current?.stack===stack.key?pileRef.current:null;
  // Nothing to read while a read is out, after the last batch or once the stack changed; a stack whose first batch failed reads it again.
  if(current&&(current.busy||current.stale||!current.nextCursor&&current.batches.length))return;
  if(stack.places.length>MAP_STACK_POINTS){setPile({stack:stack.key,batches:[],total:stack.count,nextCursor:null,snapshot:'',busy:false,stale:false,error:say('這一堆的位置太多，請放大地圖後再展開。','This stack covers too many places. Zoom in, then expand it.')});return;}
  pileRead.current?.abort();const c=new AbortController();pileRead.current=c;const cursor=current?.nextCursor??'';
  const changed=say('這一堆的商品剛有更新，請重新載入這一堆。','This stack changed. Reload it to read it again.');
  setPile({stack:stack.key,batches:current?.batches??[],total:current?.total??stack.count,nextCursor:current?.nextCursor??null,snapshot:current?.snapshot??'',busy:true,stale:false,error:''});
  loadStack(stack.places,cursor,c.signal).then(next=>{
   if(c.signal.aborted)return;
   setPile(p=>{if(p?.stack!==stack.key)return p;const seen=new Set(p.batches.flat().map(x=>x.key));
    // Another snapshot, a cursor that does not move, an empty batch that says there is more or a repeated product: never read on.
    if(p.batches.length&&(next.snapshot??'')!==p.snapshot||!!cursor&&next.nextCursor===cursor||!next.items.length&&!!next.nextCursor||next.items.some(x=>seen.has(x.key)))return {...p,busy:false,stale:true,error:changed};
    return {stack:stack.key,batches:[...p.batches,next.items],total:next.total,nextCursor:next.nextCursor,snapshot:p.batches.length?p.snapshot:next.snapshot??'',busy:false,stale:false,error:''};});
  }).catch(e=>{if(!c.signal.aborted)setPile(p=>p?.stack!==stack.key?p:e instanceof ApiFailure&&e.code==='DISCOVERY_RESULTS_CHANGED'?{...p,busy:false,stale:true,error:changed}:{...p,busy:false,error:say('這一堆的商品沒有讀到，已載入的仍保留。','This stack could not be read. Loaded items are kept.')});});
 };
 // Only a laid-out canvas (clientHeight > 0) can be near its end.
 const nearEnd=(element:Element|null|undefined)=>!!element&&element.clientHeight>0&&element.scrollTop+element.clientHeight>=element.scrollHeight-320;
 const searchHere=()=>{const b=mapRef.current?.getBounds();if(!b)return;const bounds:Bounds=[Math.max(-180,b.getWest()),Math.max(-85,b.getSouth()),Math.min(180,b.getEast()),Math.min(85,b.getNorth())].map(n=>Number(n.toFixed(8))) as Bounds;if(bounds[0]>=bounds[2]||bounds[1]>=bounds[3]){setMapIssue(say('此地圖範圍目前無法查詢，請縮小範圍後再試。','This map area cannot be searched. Zoom in and try again.'));return;}onSearchBounds(bounds);};
 useEffect(()=>{const host=frame.current;if(!host)return;const resize=()=>{setWidth(Math.max(280,Math.floor(host.clientWidth)));setFrameHeight(Math.min(560,Math.max(480,window.innerHeight*.64)));setFontScale(Math.max(1,(parseFloat(getComputedStyle(host).fontSize)||16)/16));mapRef.current?.resize();};const observer=new ResizeObserver(resize),rootObserver=new MutationObserver(resize);observer.observe(host);rootObserver.observe(document.documentElement,{attributes:true,attributeFilter:['style','class']});window.addEventListener('resize',resize);resize();return()=>{observer.disconnect();rootObserver.disconnect();window.removeEventListener('resize',resize);};},[]);
 useEffect(()=>{const media=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>setReduced(media.matches);change();media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
 useEffect(()=>{const future=expanded.map(p=>p.mapLocation?.visibleUntil?Date.parse(p.mapLocation.visibleUntil):Infinity).filter(t=>t>now&&Number.isFinite(t));if(!future.length)return;const timer=setTimeout(()=>setNow(Date.now()),Math.min(2147483647,Math.max(1,Math.min(...future)-Date.now()+5)));return()=>clearTimeout(timer);},[JSON.stringify(expanded.map(p=>p.mapLocation?.visibleUntil??'')),now]);
 useEffect(()=>{if(selected&&!selectedItem){setSelected(null);setPoint(null);}},[selected,selectedItem]);
 useEffect(()=>{
  if(!surface.current)return;setReady(false);setMapIssue('');
  let m:MapLibreMap;
  try{m=new MapLibreMap({container:surface.current,style:libertyZhHantStyle,center:[120.9,23.7],zoom:6,renderWorldCopies:false,attributionControl:false});}catch{setMapIssue(say('目前無法啟動地圖底圖，商品縮圖與原篩選仍保留，也可返回商品列表。','The basemap cannot start. Product thumbnails and filters are preserved; you can return to the list.'));return;}
  mapRef.current=m;
  let loaded=false;const loadingDeadline=window.setTimeout(()=>{if(!loaded)setMapIssue(say('底圖尚未完整載入，商品與篩選仍保留。可手動重新載入底圖。','The basemap has not finished loading. Products and filters are preserved. Reload the basemap explicitly.'));},15000);
  // Projection is usable once the actual style is ready. A slow individual
  // basemap tile must not hide all loaded product stacks or reset an expansion.
  let geometryReady=false;const activate=()=>{if(geometryReady)return;geometryReady=true;setReady(true);fit();project();};
  m.on('style.load',activate);
  m.on('load',()=>{loaded=true;window.clearTimeout(loadingDeadline);setMapIssue('');activate();});
  m.on('move',project);m.on('movestart',()=>collapse(true));
  m.on('error',()=>setMapIssue(say('地圖底圖暫時無法完整載入，商品與篩選仍保留。','The basemap could not fully load. Products and filters are preserved.')));
  return()=>{window.clearTimeout(loadingDeadline);animations.current.forEach(a=>a.cancel());animations.current=[];m.remove();mapRef.current=null;};
 },[attempt]);
 useEffect(()=>{mapRef.current?.resize();project();},[width,frameHeight]);
 useEffect(()=>{project();},[selected,layout.height]);
 const locationSignature=JSON.stringify(points);
 useEffect(()=>{clear();if(ready)refreshStacks();},[locationSignature,attempt]);
 useEffect(()=>()=>pileRead.current?.abort(),[]);
 // A place's display consent ended: its count and thumbnails leave the stacks. The places are read again once no stack is open,
 // so a stack being looked at never closes by itself (its own products already hide at their own end time).
 const [pointsStale,setPointsStale]=useState(false);
 useEffect(()=>{setPointsStale(false);const until=page.mapPointsUntil?Date.parse(page.mapPointsUntil):NaN;if(!Number.isFinite(until))return;const timer=setTimeout(()=>setPointsStale(true),Math.min(2147483647,Math.max(0,until-Date.now()+1000)));return()=>clearTimeout(timer);},[page.mapPointsUntil,page.snapshot]);
 useEffect(()=>{if(pointsStale&&!active){setPointsStale(false);onStale?.();}},[pointsStale,active]);
 // A batch too short to scroll asks for the next one itself; otherwise scrolling near the end does.
 useEffect(()=>{if(active&&pileMore&&!pile?.busy&&!pile?.error&&!closing&&nearEnd(frame.current?.querySelector('.discovery-map-canvas-scroll')))readPile(active);},[pile,active,closing]);
 useEffect(()=>{
  stop();if(!active||!ready||!mapRef.current)return;
  if(reduced){if(closing)clear();return;}
  const start=document.timeline?.currentTime,sequence=motionSequence.current;
  const origin=mapRef.current.project(active.coordinates),scroller=frame.current?.querySelector('.discovery-map-canvas-scroll');
  // Closing moves only the thumbnails in view: a stack read to its end holds thousands, and the rest are out of sight anyway.
  for(const p of closing?expanded:batches[0]??[]){const node=positions.get(p.key),element=tiles.current.get(p.key);if(!node||!element||closing&&!inView(node,scroller))continue;
   const x=origin.x+(scroller?.scrollLeft??0)-node.size/2,y=origin.y+(scroller?.scrollTop??0)-node.size/2;
   const pile=`translate(${x}px,${y}px)`,settled=`translate(${node.x}px,${node.y}px)`;
   const animation=element.animate([{transform:closing?(collapseFrom.current.get(p.key)??settled):pile},{transform:closing?pile:settled}],{duration:closing?240:slow?3600:400,easing:'cubic-bezier(.2,.7,.2,1)',fill:closing?'forwards':'none'});
   if(start!==undefined&&start!==null)animation.startTime=start;animations.current.push(animation);
  }
  if(animations.current.length){setAnimating(true);void Promise.all(animations.current.map(a=>a.finished)).then(()=>{if(motionSequence.current===sequence){if(closing)clear();else{setAnimating(false);setPaused(false);}}}).catch(()=>{});}
  const deadline=closing?window.setTimeout(()=>{if(motionSequence.current===sequence)clear();},260):undefined;
  return()=>{window.clearTimeout(deadline);motionSequence.current++;animations.current.forEach(a=>a.cancel());animations.current=[];};
 },[signature,ready,reduced,replay,slow,active,closing]);
 useEffect(()=>{if(!active)return;const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();const stackKey=active.key;collapse();window.setTimeout(()=>Array.from(frame.current?.querySelectorAll<HTMLButtonElement>('[data-stack-key]')??[]).find(button=>button.dataset.stackKey===stackKey)?.focus(),reduced?0:280);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[active,reduced]);
 useEffect(()=>onSelection?.(selected),[selected,onSelection]);
 const node=selected?positions.get(selected):undefined;
 const tileRect=selected?tiles.current.get(selected)?.getBoundingClientRect():undefined,frameRect=frame.current?.getBoundingClientRect();
 const anchor=tileRect&&frameRect?[tileRect.left-frameRect.left+tileRect.width/2,tileRect.top-frameRect.top+tileRect.height/2]:node?[node.x+node.size/2,node.y+node.size/2]:null;
 return <section className="discovery-map" aria-label={say('依分類排列的地圖商品','Map products arranged by category')}>
  <div className="discovery-map-intro"><strong>{say(`地圖上 ${fmt(locatedTotal)} 件商品`,`${fmt(locatedTotal)} items on the map`)}</strong>{unmappedTotal>0&&<span>{say(`另有 ${fmt(unmappedTotal)} 件沒有公開位置，不放上地圖`,`${fmt(unmappedTotal)} more have no public location and are not on the map`)}{onList&&<button className="discovery-map-list-link" onClick={onList}>{say('在商品列表查看','See them in the list')}</button>}</span>}</div>
  <div className="discovery-map-controls">{active&&<button onClick={()=>collapse()} disabled={closing}>{say('收合商品','Collapse products')}</button>}<button disabled={!ready} onClick={()=>{collapse(true);}}>{say('移動地圖','Pan the map')}</button><button disabled={!ready} onClick={searchHere}>{say('搜尋目前地圖範圍','Search this map area')}</button><button onClick={()=>setInfo(true)}>{say('來源與排列說明','Sources & arrangement')}</button>{animating&&<button disabled={reduced} onClick={()=>{animations.current.forEach(a=>paused?a.play():a.pause());setPaused(p=>!p);}}>{paused?say('繼續排列','Resume arrangement'):say('暫停排列','Pause arrangement')}</button>}</div>
  <p className="discovery-map-note" role="status">{!active?say('點縮圖堆展開商品；可直接拖曳、縮放地圖。','Tap a thumbnail stack to expand; drag or zoom the map directly.'):!expanded.length&&pile?.busy?say(`此堆 ${fmt(pileTotal)} 件，正在載入…`,`This stack: ${fmt(pileTotal)} items, loading…`):pileMore?say(`此堆 ${fmt(pileTotal)} 件，已載入 ${fmt(expanded.length)} 件 · 往下捲動載入更多`,`This stack: ${fmt(pileTotal)} items, ${fmt(expanded.length)} loaded · Scroll down for more`):say(`此堆 ${fmt(pileTotal)} 件 · 點地圖空白處收合`,`This stack: ${fmt(pileTotal)} items · Tap blank map space to collapse`)}</p>
  {!ready&&!mapIssue&&<p role="status" className="discovery-map-note">{say('底圖載入中；商品與篩選仍保留，可返回同條件列表。','Loading the basemap; products and filters are preserved in the filtered list.')}</p>}
  {!locatedTotal&&<div className="discovery-map-error" role="status">{page.total?say('符合條件的商品都沒有公開位置，地圖上沒有可放的商品；不代表沒有商品。','No matching item has a public location, so none can be placed on the map; it does not mean there are no products.'):say('沒有符合條件的商品。','No products match.')}{onList&&<button onClick={onList}>{say('返回同條件商品列表','Return to the filtered list')}</button>}</div>}
  {(!ready||mapIssue)&&onList&&<button className="discovery-map-preview-jump" onClick={onList}>{say('返回同條件商品列表','Return to the filtered list')}</button>}
  {mapIssue&&<div role="alert" className="discovery-map-error">{mapIssue}<button onClick={()=>setAttempt(a=>a+1)}>{say('重新載入底圖','Reload basemap')}</button></div>}
  <div ref={frame} className="discovery-map-frame" style={{height:frameHeight}}>
   <div ref={surface} className="discovery-map-basemap" aria-label={say('真實地圖底圖','Live basemap')}/>
   {ready&&!active&&stacks.map(stack=><button key={stack.key} data-stack-key={stack.key} className="discovery-map-stack" style={{left:stack.x,top:stack.y}} aria-label={say(`展開附近 ${fmt(stack.count)} 件商品`,`Expand ${fmt(stack.count)} nearby items`)} aria-expanded={false} onClick={()=>{stop();setSelected(null);setPoint(null);setClosing(false);setActive(stack);readPile(stack);}}><span className="discovery-map-stack-photos" aria-hidden="true">{(stack.previews.length?stack.previews:[null]).map((src,i)=><span key={i} style={{transform:`translate(${i*5}px,${-i*4}px)`}}><DiscoveryPhoto src={src} title=""/></span>)}</span><b>{fmt(stack.count)}</b></button>)}
   {active&&<div className={'discovery-map-canvas-scroll'+(closing?' is-closing':'')} style={{pointerEvents:closing?'none':'auto'}} onScroll={event=>{if(!closing){stop();project();if(active&&nearEnd(event.currentTarget))readPile(active);}}}><div className="discovery-map-canvas" style={{width:layout.width,height:Math.max(layout.height+(pileMore||pile?.error||pile?.busy?64:0),frameHeight)}} onPointerDown={event=>{if(event.isPrimary!==false&&event.button===0)blankStart.current={x:event.clientX,y:event.clientY,id:event.pointerId};}} onPointerUp={event=>{const start=blankStart.current;blankStart.current=null;if(start&&event.pointerId===start.id&&Math.hypot(event.clientX-start.x,event.clientY-start.y)<8&&!(event.target as HTMLElement).closest('button,a,input'))collapse();}} onPointerCancel={()=>{blankStart.current=null;}}>
   {layout.boxes.map(b=><div key={b.key} className="discovery-map-group" style={{left:b.x,top:b.y,width:b.width,height:b.height}} aria-hidden="true"/>)}

   {layout.labels.map(l=><div key={l.key} className="discovery-map-batch" style={{top:l.y}} aria-hidden="true">{l.label}</div>)}
   {layout.headings.map(h=><div key={h.key} className={'discovery-map-heading level-'+h.level} style={{left:h.x,top:h.y,width:h.width,minHeight:h.height}}>{h.label} <span>· {h.count}</span></div>)}
   {expanded.map(p=>{const n=positions.get(p.key)!;return <button key={p.key} ref={el=>{if(el)tiles.current.set(p.key,el);else tiles.current.delete(p.key);}} className={'discovery-map-thumbnail '+(p.key===selected?'selected':'')} style={{width:n.size,height:n.size,transform:`translate(${n.x}px,${n.y}px)`}} aria-label={say('選取商品：','Select item: ')+p.title} aria-pressed={p.key===selected} data-product-key={p.key} onClick={()=>{if(animating&&!paused){animations.current.forEach(a=>a.pause());setPaused(true);}setSelected(p.key);}}><DiscoveryPhoto key={p.key+':'+(photoAttempts[p.key]??0)} src={p.thumbnailUrl} title={p.title}/></button>;})}
   {(pileMore||pile?.busy||pile?.error)&&<div className="discovery-map-more" style={{top:layout.height}}>{pile?.error&&<span role="alert">{pile.error}</span>}{(pileMore||pile?.error&&(!pile.batches.length||pile.stale))&&!(pile?.error&&active&&active.places.length>MAP_STACK_POINTS)&&<button disabled={pile?.busy} onClick={()=>{if(!active)return;if(pile?.stale){readPile(active,true);return;}if(pile?.error)setPile(p=>p&&{...p,error:''});readPile(active);}}>{pile?.busy?say('讀取中…','Loading…'):pile?.stale?say('重新載入這一堆','Reload this stack'):pile?.error?say('重試','Retry'):say(`載入此堆更多（${fmt(expanded.length)} / ${fmt(pileTotal)}）`,`Load more of this stack (${fmt(expanded.length)} / ${fmt(pileTotal)})`)}</button>}{pile?.busy&&!pileMore&&!pile.error&&<span role="status">{say('讀取中…','Loading…')}</span>}</div>}
  </div></div>}
   {ready&&anchor&&point&&(!animating||paused)&&<svg className="discovery-map-leader" width={width} height={frameHeight} aria-label={say('選取商品連至原概略位置','Selected item connected to its original approximate location')}><line x1={anchor[0]} y1={anchor[1]} x2={point[0]} y2={point[1]} stroke="#006bd6" strokeWidth="2" strokeDasharray="5 3"/><circle cx={point[0]} cy={point[1]} r="8" fill="#006bd6" stroke="white" strokeWidth="3"/></svg>}
  </div>
  <p className="discovery-map-attribution"><a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></p>
  {selectedItem&&<><button className="discovery-map-preview-jump" onClick={()=>{preview.current?.focus({preventScroll:true});preview.current?.scrollIntoView({behavior:reduced?'auto':'smooth',block:'start'});}}>{say('查看下方選取商品：','View selected item below: ')}{selectedItem.title}</button><div ref={preview} tabIndex={-1} className="discovery-map-preview"><div className="discovery-map-preview-photo"><DiscoveryPhoto key={selectedItem.key+':'+(photoAttempts[selectedItem.key]??0)} src={selectedItem.thumbnailUrl} title={selectedItem.title}/><ProductWishButton product={selectedItem}/></div><div><strong>{selectedItem.title}</strong>{selectedItem.scamCaseUrl&&<p><ScamLabel url={selectedItem.scamCaseUrl}/></p>}<p>{productPrice(selectedItem,say('價格待確認','Price unconfirmed'))}</p><RetailPriceNote retail={selectedItem.retail??selectedItem.cp?.retail} currentPrice={selectedItem.price} currency={selectedItem.currency} unitVerified={selectedItem.priceUnitVerified}/><p>{selectedItem.sourceLabel} · {selectedItem.county} {selectedItem.district}</p><p>{say('藍色標記為原公開概略位置，非商品或賣家地址。','The blue marker shows the original approximate public location, not a product or seller address.')}</p><ProductInterest kind={selectedItem.kind} id={selectedItem.id} compact/><button className="discovery-primary" onClick={()=>onOpen(selectedItem)}>{say('查看商品詳情','View product details')}</button><button className="discovery-map-preview-jump" onClick={()=>setPhotoAttempts(p=>({...p,[selectedItem.key]:(p[selectedItem.key]??0)+1}))}>{say('重新載入這張照片','Reload this photo')}</button></div></div></>}
  {info&&<MarketplaceDialog title={say('來源與排列說明','Sources & arrangement')} closeLabel={say('關閉地圖說明','Close map information')} onClose={()=>setInfo(false)}><div className="discovery-map-information"><p>{say('進入地圖預設收合；點縮圖堆才展開該堆全部商品，點空白處或「收合商品」收回。展開後依分類排列，圖片位置已位移。選取商品後，藍色連線會連回原公開概略位置，不是商品或賣家的精確地址。','The map starts collapsed. Tap a stack to expand all its items; tap blank space or Collapse products to close it. Expanded thumbnails move into category groups. Selecting one connects it to the original approximate public location, not an exact product or seller address.')}</p><p>{say('展開畫布可上下、左右捲動。收合後可直接平移、縮放底圖；移動或重排不會自動搜尋，請按「搜尋目前地圖範圍」。','Scroll the thumbnail canvas, or choose Pan the map to pan and zoom the basemap. Movement and rearrangement never search automatically. Use Search this map area.')}</p><p>{say(`符合條件、有公開位置的 ${fmt(locatedTotal)} 件都在地圖上，縮圖堆上的數字是那裡的件數；展開後每次載入 60 件，往下捲動繼續載入。沒有寫地區或目前不同意展示位置的 ${fmt(unmappedTotal)} 件不放上地圖，商品列表都看得到。網路上找到的商品，還有沒有貨和怎麼交易，請跟原賣家確認。`,`All ${fmt(locatedTotal)} matching items with a public location are on the map; a stack's number is how many are there. An opened stack loads 60 at a time as you scroll. The ${fmt(unmappedTotal)} items without a stated area or current location consent are not on the map; the product list shows them. Public-reference stock and terms remain unconfirmed.`)}</p><div className="discovery-map-controls"><button disabled={!ready} onClick={()=>{setInfo(false);collapse(true);fit();}}>{say('查看全部位置','Show all locations')}</button><button disabled={reduced||!ready||!active||closing} onClick={()=>{setInfo(false);frame.current?.querySelector('.discovery-map-canvas-scroll')?.scrollTo({top:0,left:0});setSlow(s=>!s);setReplay(n=>n+1);}}>{slow?say('以正常速度重播排列','Replay at normal speed'):say('慢速重播排列','Replay arrangement slowly')}</button></div><p>{say('慢速排列可暫停／繼續；系統開啟減少動態效果時，直接顯示排好結果。照片未提供或讀取失敗時保留商品，不以代表照替代。','Slow arrangements can be paused and resumed. Reduced motion shows the settled layout immediately. Items remain individually available when photos are missing or fail; representative photos never replace them.')}</p></div></MarketplaceDialog>}
 </section>;
}
