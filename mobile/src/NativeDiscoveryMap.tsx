import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,Image,Linking,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Camera,Map as NativeMap,type CameraRef,type MapRef} from '@maplibre/maplibre-react-native';
import {Ionicons} from '@expo/vector-icons';
import {libertyZhHantStyle} from './libertyZhHantStyle';
import {discoveryMapLayout} from './discoveryMapLayout';
import {discoveryMapStacks,type MapStack,type StackPoint} from './discoveryMapStacks';
import {ApiError} from './api';
import {discoveryPrice,DiscoveryPaginationError,MAP_STACK_POINTS,mergeDiscoveryPage,type DiscoveryPage,type DiscoveryProduct} from './discoveryData';
import {ListingPhoto} from './ListingPhoto';
import {NativeProductWishButton} from './NativeProductWishes';
import {ProductInterest} from './ProductInterestView';
import {RetailPriceInfo} from './RetailPriceInfo';
import {SafeAreaModal} from './SafeAreaModal';
import {iosColors,iosType} from './iosTheme';
type Bounds=[number,number,number,number];
type Stack=MapStack&{count:number;previews:string[];places:[number,number][]};
type Pile={stackKey:string;page:DiscoveryPage|null;batches:DiscoveryProduct[][];busy:boolean;stale:boolean;error:string};
type CanvasViewport={x:number;y:number;width:number;height:number};
const emptyBatches:DiscoveryProduct[][]=[];
const fmt=(n:number)=>n.toLocaleString('zh-TW');
const visible=(p:DiscoveryProduct,now:number)=>!!p.mapLocation&&(!p.mapLocation.visibleUntil||Date.parse(p.mapLocation.visibleUntil)>now);
export function isMapThumbnailInView(x:number,y:number,size:number,view:CanvasViewport){
 return x+size>view.x&&x<view.x+view.width&&y+size>view.y&&y<view.y+view.height;
}
function CompactPhoto({uri}:{uri:string|null}){const [failed,setFailed]=useState(false);return uri&&!failed?<Image source={{uri}} resizeMode="cover" style={StyleSheet.absoluteFill} accessible={false} onError={()=>setFailed(true)}/>:<Ionicons name="image-outline" size={24} color={iosColors.secondaryLabel}/>;}
export function NativeDiscoveryMap({page,loadStack,onOpen,onSearchBounds,onSelection,onList,onStale}:{page:DiscoveryPage;loadStack:(places:[number,number][],cursor:string,signal?:AbortSignal)=>Promise<DiscoveryPage>;onOpen:(p:DiscoveryProduct)=>void;onSearchBounds:(b:Bounds)=>void;initialSelection?:string|null;onSelection?:(key:string|null)=>void;onList?:()=>void;onStale?:()=>void}){
 const {width:screenWidth,height:screenHeight,fontScale}=useWindowDimensions();
 const [info,setInfo]=useState(false),[width,setWidth]=useState(screenWidth-32),[selected,setSelected]=useState<string|null>(null),[ready,setReady]=useState(false),[tilesLoaded,setTilesLoaded]=useState(false),[issue,setIssue]=useState(''),[attempt,setAttempt]=useState(0),[reduced,setReduced]=useState(false),[slow,setSlow]=useState(false),[replay,setReplay]=useState(0),[moving,setMoving]=useState(false),[point,setPoint]=useState<[number,number]|null>(null),[offset,setOffset]=useState({x:0,y:0}),[now,setNow]=useState(Date.now()),[photoAttempts,setPhotoAttempts]=useState<Record<string,number>>({});
 const [paused,setPaused]=useState(false),[hasMotion,setHasMotion]=useState(false),[motionValue,setMotionValue]=useState(1);
 const geometryReady=useRef(false);
 const map=useRef<MapRef>(null),camera=useRef<CameraRef>(null),viewport=useRef<Bounds|null>(null),scroll=useRef({x:0,y:0}),contentHeight=useRef(0),progress=useRef(new Animated.Value(1)).current,collapseProgress=useRef(new Animated.Value(1)).current,epoch=useRef(0),alive=useRef(true),selectedRef=useRef<DiscoveryProduct|undefined>(undefined);
 const [stacks,setStacks]=useState<Stack[]>([]),[active,setActive]=useState<Stack|null>(null),[closingViewport,setClosingViewport]=useState<CanvasViewport|null>(null),[pile,setPile]=useState<Pile|null>(null),[pileAttempt,setPileAttempt]=useState(0);
 const closing=closingViewport!==null;
 const activeRef=useRef<Stack|null>(null),pileRef=useRef<Pile|null>(null),pileRead=useRef<AbortController|null>(null);
 const stackEpoch=useRef(0),positionEpoch=useRef(0),stacksRef=useRef(stacks);stacksRef.current=stacks;
 const located=page.mapTotals?.located??0,unmapped=page.mapTotals?.unmapped??0;
 const batches=pile?.batches??emptyBatches,loaded=pile?.page?.items.length??0,pileTotal=pile?.page?.total??active?.count??0,pileMore=!!pile?.page?.nextCursor&&!pile.stale;
 const selectedItem=pile?.page?.items.find(p=>p.key===selected&&visible(p,now));selectedRef.current=selectedItem;
 const layout=useMemo(()=>{
  let height=0,read=0;
  const parts=batches.map((items,index)=>{
   const label=index?{y:height+4,text:`第 ${fmt(read+1)}–${fmt(read+items.length)} 件`}:null;
   if(label)height+=Math.ceil(19*Math.max(1,fontScale))+20;
   const part=discoveryMapLayout(items,page.categories,Math.max(280,width),fontScale),top=height;
   height+=part.boxes.reduce((bottom,b)=>Math.max(bottom,b.y+b.height),0)+4;
   read+=items.length;
   return{...part,items,top,label};
  });
  return{width:Math.max(280,Math.floor(width)),height,parts};
 },[batches,page.categories,width,fontScale]);
 const signature=layout.parts.length?JSON.stringify(layout.parts[0].nodes):'';
 const frameHeight=Math.min(560,Math.max(480,screenHeight*.64));
 useEffect(()=>{if(tilesLoaded)return;const timeout=setTimeout(()=>setIssue('底圖尚未完整載入，商品與篩選仍保留。可手動重新載入底圖。'),15000);return()=>clearTimeout(timeout);},[tilesLoaded,attempt]);
 useEffect(()=>onSelection?.(selected),[selected,onSelection]);
 function finish(){progress.stopAnimation();progress.setValue(1);collapseProgress.stopAnimation();collapseProgress.setValue(1);setMotionValue(1);setHasMotion(false);setPaused(false);}
 function updatePile(next:Pile|null){pileRef.current=next;setPile(next);}
 function cancelPileRead(){pileRead.current?.abort();pileRead.current=null;}
 function resetCanvas(){setSelected(null);setPoint(null);scroll.current={x:0,y:0};contentHeight.current=0;setOffset({x:0,y:0});}
 function clear(){epoch.current++;cancelPileRead();activeRef.current=null;finish();updatePile(null);setActive(null);setClosingViewport(null);resetCanvas();}
 function openStack(stack:Stack){
  clear();activeRef.current=stack;setActive(stack);
  const oversized=stack.places.length>MAP_STACK_POINTS;
  updatePile({stackKey:stack.key,page:null,batches:[],busy:false,stale:false,error:oversized?'這一堆的位置太多，請放大地圖後再展開。':''});
  if(!oversized)void readPile(stack);
 }
 function collapse(immediate=false){
  if(immediate||reduced){clear();return;}
  if(!activeRef.current)return;
  if(!pileRef.current?.batches.length){clear();return;}
  cancelPileRead();activeRef.current=null;setSelected(null);setPoint(null);
  setClosingViewport({...scroll.current,width,height:frameHeight});
 }
 async function readPile(stack:Stack,restart=false){
  const prior=pileRef.current;
  if(activeRef.current!==stack||prior?.stackKey!==stack.key||prior.busy||prior.stale!==restart||!restart&&prior.page&&!prior.page.nextCursor)return;
  const current=restart?{...prior,page:null,batches:[],stale:false}:prior;
  if(restart){finish();resetCanvas();setPileAttempt(value=>value+1);}
  const request=new AbortController(),cursor=current.page?.nextCursor??'';
  pileRead.current=request;
  updatePile({...current,busy:true,error:''});
  try{
   const next=await loadStack(stack.places,cursor,request.signal);
   if(pileRead.current!==request||request.signal.aborted)return;
   if(!next.items.length&&next.nextCursor!==null)throw new DiscoveryPaginationError();
   const merged=current.page?mergeDiscoveryPage(current.page,next,cursor):next;
   setNow(Date.now());
   updatePile({...current,page:merged,batches:next.items.length?[...current.batches,next.items]:current.batches,busy:false,error:''});
  }catch(error){
   if(pileRead.current!==request||request.signal.aborted)return;
   const stale=error instanceof DiscoveryPaginationError||error instanceof ApiError&&(error.status===409||error.code==='DISCOVERY_RESULTS_CHANGED');
   updatePile({...current,busy:false,stale,error:stale?'這一堆的商品剛有更新，請重新載入這一堆。':'這一堆的商品沒有讀到，已載入的仍保留。'});
  }finally{if(pileRead.current===request)pileRead.current=null;}
 }
 function readNearEnd(y:number,height:number,viewportHeight:number){
  if(active&&pile===pileRef.current&&pileMore&&!pile?.busy&&!pile?.error&&height>=layout.height&&y+viewportHeight>=height-320)void readPile(active);
 }
 async function refreshStackPositions(){const request=++positionEpoch.current,m=map.current;if(!m||activeRef.current)return;try{const points=await Promise.all(stacksRef.current.map(async stack=>{const xy=await m.project(stack.coordinates);return {...stack,x:xy[0],y:xy[1]};}));if(alive.current&&request===positionEpoch.current&&!activeRef.current)setStacks(points);}catch{/* Final region event reprojects and surfaces an error if still unavailable. */}}
 async function refreshStacks(){
  const request=++stackEpoch.current,m=map.current;if(!m)return;
  try{
   const pointsByKey=new Map(page.mapPoints?.map(p=>[p.coordinates.join(','),p]));
   const points=await Promise.all([...pointsByKey].map(async([key,p]):Promise<StackPoint>=>{
    const [x,y]=await m.project(p.coordinates);return{key,x,y,coordinates:p.coordinates};
   }));
   if(!alive.current||request!==stackEpoch.current)return;
   const next=discoveryMapStacks(points).map(stack=>{
    const members=stack.keys.map(key=>pointsByKey.get(key)!).sort((a,b)=>b.count-a.count);
    return{...stack,count:members.reduce((sum,p)=>sum+p.count,0),previews:members.flatMap(p=>p.previews).slice(0,3),places:members.map(p=>p.coordinates)};
   });
   positionEpoch.current++;setStacks(next);setMoving(false);
  }catch{if(alive.current&&request===stackEpoch.current)setIssue('暫時無法放置商品縮圖堆，可重新載入底圖或返回商品列表。');}
 }
 function run(from=0){setHasMotion(true);setPaused(false);progress.setValue(from);Animated.timing(progress,{toValue:1,duration:(slow?3600:400)*(1-from),useNativeDriver:true}).start(({finished})=>{if(finished&&alive.current){setMotionValue(1);setHasMotion(false);setPaused(false);}});}
 async function project(){const p=selectedRef.current,request=epoch.current;if(!map.current||!p?.mapLocation){setPoint(null);return;}try{const xy=await map.current.project(p.mapLocation.coordinates);if(alive.current&&epoch.current===request&&selectedRef.current?.key===p.key){setPoint(xy);setMoving(false);}}catch{if(alive.current)setPoint(null);}}
 function activateGeometry(){if(geometryReady.current)return;geometryReady.current=true;setReady(true);fit();}
 function fit(){
  const points=page.mapPoints;if(!points?.length)return;
  let [west,south]=points[0].coordinates,[east,north]=points[0].coordinates;
  for(const {coordinates:[lng,lat]} of points){west=Math.min(west,lng);south=Math.min(south,lat);east=Math.max(east,lng);north=Math.max(north,lat);}
  camera.current?.fitBounds([west-.01,south-.01,east+.01,north+.01],{duration:0,padding:{top:40,right:40,bottom:40,left:40}});
 }
 useLayoutEffect(()=>()=>cancelPileRead(),[]);
 useEffect(()=>{alive.current=true;let current=true;void AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(current)setReduced(value);});const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced);return()=>{current=false;alive.current=false;epoch.current++;progress.stopAnimation();collapseProgress.stopAnimation();subscription.remove();};},[]);
 useEffect(()=>{
  let nextExpiry=Infinity;
  for(const p of pile?.page?.items??[]){const time=p.mapLocation?.visibleUntil?Date.parse(p.mapLocation.visibleUntil):Infinity;if(time>now)nextExpiry=Math.min(nextExpiry,time);}
  if(!Number.isFinite(nextExpiry))return;
  const timer=setTimeout(()=>setNow(Date.now()),Math.min(2147483647,Math.max(1,nextExpiry-Date.now()+5)));return()=>clearTimeout(timer);
 },[pile?.page,now]);
 const pointsUntil=page.mapPointsUntil;
 const pointsExpiryKey=pointsUntil?JSON.stringify([page.snapshot,pointsUntil]):null;
 const [stalePoints,setStalePoints]=useState<string|null>(null),refreshedPoints=useRef<string|null>(null);
 useEffect(()=>{
  if(!pointsExpiryKey||!pointsUntil)return;
  const deadline=Date.parse(pointsUntil)+1000;
  let timer:ReturnType<typeof setTimeout>|undefined;
  function checkExpiry(){
   const remaining=deadline-Date.now();
   if(remaining<=0){setStalePoints(pointsExpiryKey);return;}
   timer=setTimeout(checkExpiry,Math.min(2147483647,remaining));
  }
  checkExpiry();
  return()=>clearTimeout(timer);
 },[pointsExpiryKey,pointsUntil]);
 useEffect(()=>{
  if(!stalePoints||stalePoints!==pointsExpiryKey||active||!onStale||refreshedPoints.current===stalePoints)return;
  refreshedPoints.current=stalePoints;
  onStale();
 },[stalePoints,pointsExpiryKey,active,onStale]);
 useEffect(()=>{if(selected&&!selectedItem){setSelected(null);setPoint(null);}else void project();},[selected,selectedItem?.key,ready,width,frameHeight]);
 const locationSignature=useMemo(()=>JSON.stringify(page.mapPoints),[page.mapPoints]);
 useLayoutEffect(()=>{clear();stackEpoch.current++;positionEpoch.current++;setStacks([]);if(ready)void refreshStacks();},[locationSignature,page.snapshot,attempt]);
 useEffect(()=>{if(ready)void refreshStacks();},[ready,width,frameHeight]);
 useEffect(()=>{if(contentHeight.current>0)readNearEnd(scroll.current.y,contentHeight.current,frameHeight);},[pile,layout.height,frameHeight]);
 useEffect(()=>{const request=++epoch.current;if(!active||!ready||!map.current){finish();return;}
  if(reduced){finish();if(closing)clear();return;}
  if(closing){
   progress.stopAnimation(value=>{
    if(request!==epoch.current)return;
    progress.setValue(value);setHasMotion(true);
    Animated.parallel([progress,collapseProgress].map(animation=>Animated.timing(animation,{toValue:0,duration:240,useNativeDriver:true}))).start(({finished})=>{if(finished&&alive.current&&request===epoch.current)clear();});
   });
   return()=>{epoch.current++;progress.stopAnimation();collapseProgress.stopAnimation();};
  }
  if(!signature){finish();return;}
  run();
  return()=>{epoch.current++;progress.stopAnimation();};
 },[signature,ready,reduced,replay,slow,active,closing]);
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" disabled={disabled} style={[s.control,disabled&&s.disabled]} onPress={action}><Text style={s.link}>{label}</Text></Pressable>;
 const selectedPart=selectedItem&&layout.parts.find(part=>part.items.includes(selectedItem)),node=selectedPart&&selectedPart.nodes.find(n=>n.key===selected);
 const phase=selectedPart===layout.parts[0]?motionValue:1;
 const anchor=node&&active&&selectedPart?{
  x:node.x*phase+(active.x-26)*(1-phase)+node.size/2-offset.x,
  y:(node.y+selectedPart.top)*phase+(active.y-26)*(1-phase)+node.size/2-offset.y,
 }:null;
 const line=anchor&&point?{x:(anchor.x+point[0])/2,y:(anchor.y+point[1])/2,length:Math.hypot(point[0]-anchor.x,point[1]-anchor.y),angle:Math.atan2(point[1]-anchor.y,point[0]-anchor.x)}:null;
 const onScroll=(axis:'x'|'y',value:number)=>{if(closing)return;if(Math.abs(scroll.current[axis]-value)<.5)return;scroll.current={...scroll.current,[axis]:value};finish();if(selectedRef.current)setOffset({...scroll.current});};
 let stackStatus='點縮圖堆展開商品；可直接拖曳、縮放地圖。';
 if(active){
  const total=`此堆 ${fmt(pileTotal)} 件`;
  if(!loaded&&pile?.busy)stackStatus=`${total}，正在載入…`;
  else if(pile?.error)stackStatus=loaded?`${total}，已載入 ${fmt(loaded)} 件`:total;
  else if(pileMore)stackStatus=`${total}，已載入 ${fmt(loaded)} 件 · 往下捲動載入更多`;
  else stackStatus=`${total} · 點地圖空白處或「收合商品」收回`;
 }
 return <View style={s.content}>
  <View style={s.summary}><View style={s.summaryText}><Text accessibilityRole="header" style={s.title}>地圖上 {fmt(located)} 件商品</Text>{unmapped>0&&<><Text style={s.note}>另有 {fmt(unmapped)} 件沒有公開位置，不放上地圖</Text>{onList&&button('在商品列表查看',onList)}</>}</View><Pressable accessibilityRole="button" accessibilityLabel="地圖來源與排列說明" style={s.infoButton} onPress={()=>setInfo(true)}><Ionicons name="information-circle-outline" size={22} color={iosColors.tint}/></Pressable></View>
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.controls} style={{height:Math.max(56,Math.ceil(fontScale*20)+28),flexGrow:0}}>{active&&button('收合商品',()=>collapse(),closing)}{button('移動地圖',()=>collapse(true),!ready)}{button('搜尋目前地圖範圍',()=>{if(viewport.current)onSearchBounds(viewport.current);},!ready||!viewport.current)}{hasMotion&&!closing&&button(paused?'繼續排列':'暫停排列',()=>{if(paused)run(motionValue);else progress.stopAnimation(value=>{setMotionValue(value);setPaused(true);});},reduced)}</ScrollView>
  <Text accessibilityLiveRegion="polite" style={s.note}>{stackStatus}</Text>
  {!ready&&!issue&&<Text accessibilityLiveRegion="polite" style={s.note}>底圖載入中；商品與篩選仍保留，可返回同條件列表。</Text>}
  {located===0&&<View style={s.error}><Text style={s.note}>{page.total>0?'符合條件的商品都沒有公開位置，地圖上沒有可放的商品；不代表沒有商品。':'沒有符合條件的商品。'}</Text>{onList&&button('返回同條件商品列表',onList)}</View>}
  {located>0&&(!ready||!!issue)&&onList&&button('返回同條件商品列表',onList)}
  {!!issue&&<View style={s.error}><Text accessibilityRole="alert" style={s.note}>{issue}</Text>{button('重新載入底圖',()=>{clear();geometryReady.current=false;setStacks([]);setReady(false);setTilesLoaded(false);setAttempt(v=>v+1);})}</View>}
  <View testID="discovery-map-frame" collapsable={false} style={[s.frame,{height:frameHeight}]} onLayout={event=>setWidth(event.nativeEvent.layout.width)}>
   <NativeMap key={attempt} ref={map} style={StyleSheet.absoluteFill} mapStyle={libertyZhHantStyle} attribution dragPan={!active} touchZoom={!active} touchRotate={false} touchPitch={false} onDidFinishLoadingStyle={activateGeometry} onDidFinishLoadingMap={()=>{setIssue('');setTilesLoaded(true);activateGeometry();}} onDidFailLoadingMap={()=>{setIssue('地圖底圖暫時無法完整載入，商品資料與篩選仍保留。');}} onRegionWillChange={event=>{if(event.nativeEvent.userInteraction)collapse(true);setMoving(true);}} onRegionIsChanging={()=>{void refreshStackPositions();}} onRegionDidChange={event=>{viewport.current=event.nativeEvent.bounds;void project();void refreshStacks();}}>
    <Camera ref={camera} initialViewState={{bounds:[117,20,123.8,26.6]}} minZoom={3} maxZoom={18}/>
   </NativeMap>
   {ready&&!active&&<View pointerEvents="box-none" style={StyleSheet.absoluteFill}>{stacks.map(stack=><Pressable key={stack.key} testID={'discovery-map-stack:'+stack.key} accessibilityRole="button" accessibilityLabel={`展開附近 ${fmt(stack.count)} 件商品`} accessibilityState={{expanded:false}} disabled={moving} style={[s.stack,{left:stack.x-34,top:stack.y-36}]} onPress={()=>openStack(stack)}>
    {(stack.previews.length?stack.previews:[null]).map((uri,index)=><View key={`${index}:${uri}`} pointerEvents="none" style={[s.stackPhoto,{left:index*5,top:13-index*4}]}><CompactPhoto uri={uri}/></View>)}
    <View pointerEvents="none" style={s.stackCount}><Text style={s.stackCountText}>{fmt(stack.count)}</Text></View>
   </Pressable>)}</View>}
   {active&&<ScrollView key={`${active.key}:${pileAttempt}`} testID="discovery-map-horizontal-scroll" horizontal nestedScrollEnabled pointerEvents={closing?'none':'auto'} style={StyleSheet.absoluteFill} onScroll={event=>onScroll('x',event.nativeEvent.contentOffset.x)} scrollEventThrottle={32}>
    <ScrollView testID="discovery-map-scroll" nestedScrollEnabled style={{width:layout.width,height:frameHeight}} scrollEventThrottle={32}
     onContentSizeChange={(_,height)=>{contentHeight.current=height;readNearEnd(scroll.current.y,height,frameHeight);}}
     onScroll={({nativeEvent:{contentOffset,contentSize,layoutMeasurement}})=>{onScroll('y',contentOffset.y);readNearEnd(contentOffset.y,contentSize.height,layoutMeasurement.height);}}>
     <View style={{width:layout.width,minHeight:frameHeight,paddingTop:layout.height}}>
      <Pressable accessible={false} testID="discovery-map-blank" style={StyleSheet.absoluteFill} onPress={()=>collapse()}/>
      {layout.parts.map(({items,top,label,boxes,headings,nodes},index)=>{
       const motion=index===0?progress:collapseProgress;
       return <React.Fragment key={items[0].key}>
        {label&&<Animated.Text accessibilityRole="header" pointerEvents="none" style={[s.batchLabel,{top:label.y,opacity:motion}]}>{label.text}</Animated.Text>}
        {boxes.map(b=><Animated.View key={b.key} pointerEvents="none" style={[s.group,{opacity:motion,left:b.x,top:b.y+top,width:b.width,height:b.height}]}/>)}
        {headings.map(h=><Animated.Text key={h.key} accessibilityRole="header" pointerEvents="none" style={[h.level===1?s.main:s.sub,{opacity:motion,position:'absolute',left:h.x+2,top:h.y+top+2,width:h.width-4,minHeight:h.height}]}>{h.label} · {h.count}</Animated.Text>)}
        {items.filter(p=>visible(p,now)).map(p=>{
         const n=nodes.find(n=>n.key===p.key)!,y=n.y+top;
         const animate=closingViewport?isMapThumbnailInView(n.x,y,n.size,closingViewport):index===0;
         const position=animate?{transform:[
          {translateX:motion.interpolate({inputRange:[0,1],outputRange:[active.x-26,n.x]})},
          {translateY:motion.interpolate({inputRange:[0,1],outputRange:[active.y-26,y]})},
         ]}:{left:n.x,top:y};
         return <Animated.View key={p.key} style={[s.tile,{width:n.size,height:n.size},position]}>
          <Pressable accessibilityRole="button" accessibilityLabel={`選取商品：${p.title}`} accessibilityState={{selected:p.key===selected}} style={[s.tileButton,p.key===selected&&s.selected]} onPress={()=>{setOffset({...scroll.current});if(hasMotion&&!paused)progress.stopAnimation(value=>{setMotionValue(value);setPaused(true);});setSelected(p.key);}}><CompactPhoto key={p.key+':'+(photoAttempts[p.key]??0)} uri={p.thumbnailUrl}/></Pressable>
         </Animated.View>;
        })}
       </React.Fragment>;
      })}
      {!closing&&(pileMore||pile?.busy||pile?.error)&&<View pointerEvents="box-none" style={s.more}>
       {!!pile?.error&&<Text accessibilityRole="alert" style={s.stackError}>{pile.error}</Text>}
       {pileMore||pile?.error&&active.places.length<=MAP_STACK_POINTS
        ?button(pile?.busy?'讀取中…':pile?.stale?'重新載入這一堆':pile?.error?'重試':`載入此堆更多（${fmt(loaded)} / ${fmt(pileTotal)}）`,()=>void readPile(active,pile?.stale),pile?.busy)
        :pile?.busy&&<Text accessibilityLiveRegion="polite" style={s.stackError}>讀取中…</Text>}
      </View>}
     </View>
    </ScrollView>
   </ScrollView>}
   {ready&&!!line&&!!point&&!moving&&(!hasMotion||paused)&&<View pointerEvents="none" style={[StyleSheet.absoluteFill,{overflow:'hidden'}]}><View style={{position:'absolute',left:line.x-line.length/2,top:line.y,width:line.length,height:2,backgroundColor:iosColors.tint,transform:[{rotate:line.angle+'rad'}]}}/><View style={{position:'absolute',left:point[0]-8,top:point[1]-8,width:16,height:16,borderRadius:8,borderWidth:2,borderColor:'white',backgroundColor:iosColors.tint}}/></View>}
  </View>
  <Pressable accessibilityRole="link" style={s.control} onPress={()=>void Linking.openURL('https://www.openstreetmap.org/copyright').catch(()=>setIssue('暫時無法開啟地圖來源說明。'))}><Text style={s.note}>底圖：OpenFreeMap · © OpenStreetMap contributors</Text></Pressable>
  {selectedItem&&<View style={s.preview}><View style={s.previewPhoto}><ListingPhoto key={selectedItem.key+':'+(photoAttempts[selectedItem.key]??0)} uri={selectedItem.thumbnailUrl??undefined} label={selectedItem.title} missing="尚無可公開照片" style={{width:92,height:92}}/><NativeProductWishButton product={selectedItem}/></View><Text accessibilityRole="header" style={s.title}>{selectedItem.title}</Text><Text style={s.price}>{discoveryPrice(selectedItem)}</Text><RetailPriceInfo price={selectedItem.price} currency={selectedItem.currency} unitVerified={selectedItem.priceUnitVerified} reference={selectedItem.retail??selectedItem.cp?.retail}/><Text style={s.note}>{selectedItem.sourceLabel} · {selectedItem.county} {selectedItem.district}{selectedItem.kind!=='listing'?' · 庫存待確認':''}</Text><Text style={s.note}>藍色標記為原公開概略位置，非商品或賣家的精確地址；排列完成或暫停後顯示連接線。</Text><ProductInterest kind={selectedItem.kind} id={selectedItem.id} compact/>{button('查看商品詳情',()=>onOpen(selectedItem))}{button('重新載入這張照片',()=>setPhotoAttempts(p=>({...p,[selectedItem.key]:(p[selectedItem.key]??0)+1})))}</View>}
  <SafeAreaModal visible={info} animationType="slide" onRequestClose={()=>setInfo(false)}>
   <View style={s.infoHeader}><Text style={[s.title,{flex:1,flexShrink:1}]}>地圖來源與排列說明</Text><Pressable accessibilityRole="button" accessibilityLabel="關閉地圖說明" style={s.infoButton} onPress={()=>setInfo(false)}><Ionicons name="close" size={25} color={iosColors.label}/></Pressable></View>
   <ScrollView contentContainerStyle={s.infoContent}>
    <Text style={s.body}>進入地圖預設收合；點縮圖堆展開商品，點空白處或「收合商品」收回。展開後依分類排列，圖片位置已位移。選取商品後，藍色連線會連回原公開概略位置，不是賣家地址，也不代表現貨所在地。</Text>
    <Text style={s.body}>展開畫布可上下、左右捲動。收合後可直接平移、縮放底圖；移動或重排不會自動搜尋，請按「搜尋目前地圖範圍」。</Text>
    <Text style={s.body}>符合條件、有公開位置的 {fmt(located)} 件都在地圖上，縮圖堆上的數字是那裡的件數；展開後每次載入 60 件，往下捲動繼續載入。沒有寫地區或目前不同意展示位置的 {fmt(unmapped)} 件不放上地圖，商品列表都看得到。公開來源庫存與交易待確認。</Text>
    {button('查看全部位置',()=>{setInfo(false);collapse(true);fit();},!ready||located===0)}
    {button(slow?'以正常速度重播排列':'慢速重播排列',()=>{setInfo(false);setSlow(v=>!v);setReplay(v=>v+1);},reduced||!ready||!loaded||closing)}
    <Text style={s.note}>慢速排列可在主畫面暫停／繼續；系統開啟減少動態效果時，直接顯示排好結果。</Text>
    <Text style={s.note}>位置與照片依原公開資料及展示許可；未推測無位置商品的座標。未完整載入或讀取失敗不會當作 0 件。</Text>
   </ScrollView>
  </SafeAreaModal>
 </View>;
}
const s=StyleSheet.create({
 stack:{position:'absolute',width:68,height:72},
 stackPhoto:{position:'absolute',width:52,height:52,borderWidth:2,borderColor:'white',borderRadius:9,overflow:'hidden',backgroundColor:iosColors.surfaceSecondary},
 stackCount:{position:'absolute',right:0,bottom:0,minWidth:27,padding:6,borderRadius:14,borderWidth:2,borderColor:'white',backgroundColor:iosColors.tint,alignItems:'center'},
 stackCountText:{fontSize:13,lineHeight:18,fontWeight:'700',color:'white'},
 content:{gap:8,paddingVertical:4},summary:{minHeight:48,flexDirection:'row',alignItems:'flex-start',gap:8},summaryText:{flex:1,gap:4,alignItems:'flex-start'},
 infoButton:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 infoHeader:{minHeight:64,paddingHorizontal:20,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderColor:iosColors.separator},
 infoContent:{padding:20,gap:20},body:{...iosType.body,color:iosColors.label},title:{...iosType.headline,color:iosColors.label},note:{...iosType.footnote,color:iosColors.secondaryLabel},price:{...iosType.title2,color:iosColors.tint},
 controls:{flexDirection:'row',gap:8,paddingVertical:4},control:{minWidth:48,minHeight:48,paddingHorizontal:12,paddingVertical:10,borderWidth:StyleSheet.hairlineWidth,borderColor:iosColors.separator,borderRadius:10,backgroundColor:iosColors.surface,justifyContent:'center'},link:{...iosType.subheadline,color:iosColors.tint},disabled:{opacity:.45},
 frame:{position:'relative',overflow:'hidden',borderWidth:1,borderColor:iosColors.separator,borderRadius:16,backgroundColor:iosColors.surfaceSecondary},
 group:{position:'absolute',borderRadius:12,backgroundColor:'rgba(255,255,255,.86)',borderWidth:1,borderColor:'rgba(255,255,255,.96)'},
 main:{fontSize:15,lineHeight:21,fontWeight:'700',color:iosColors.label},sub:{fontSize:13,lineHeight:19,color:iosColors.secondaryLabel},
 batchLabel:{position:'absolute',left:6,right:6,padding:6,borderRadius:8,backgroundColor:iosColors.surfaceSecondary,fontSize:13,lineHeight:19,fontWeight:'700',color:iosColors.label},
 more:{alignItems:'flex-start',gap:6,padding:8},stackError:{...iosType.footnote,color:iosColors.label,backgroundColor:iosColors.surface,padding:8,borderRadius:8},
 tile:{position:'absolute',left:0,top:0},tileButton:{flex:1,borderWidth:2,borderColor:'white',borderRadius:9,overflow:'hidden',backgroundColor:iosColors.surfaceSecondary,alignItems:'center',justifyContent:'center'},selected:{borderWidth:3,borderColor:iosColors.tint},
 preview:{padding:16,gap:12,borderWidth:1,borderColor:iosColors.separator,borderRadius:16,backgroundColor:iosColors.surface},previewPhoto:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between'},error:{gap:8,padding:12,backgroundColor:'#FFF7E8',borderRadius:12},
});
