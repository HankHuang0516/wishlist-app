import {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {Map as MapLibreMap,Marker,setWorkerUrl,type GeoJSONSource} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {LocateFixed} from 'lucide-react';
import {TAIWAN_DISTRICTS} from '../lib/taiwanAdministrativeDistricts';
import {libertyZhHantStyle} from '../lib/libertyZhHantStyle';
import {approximateListingPoint,publicAreaCircle,type ListingLocation} from '../lib/listingLocation';
import {PlaceLookupError,placeAt,searchPlaces,type Place} from '../lib/placeLookupWeb';
import {getDisplayLocale} from '../utils/localization';
setWorkerUrl(workerUrl);
const say=(zh:string,en:string)=>getDisplayLocale().startsWith('zh')?zh:en;

export type LocationField='county'|'district'|'latitude'|'longitude';
export type LocationFieldProps={ref?:(node:HTMLElement|null)=>void;'aria-invalid'?:boolean;'aria-describedby'?:string;style?:CSSProperties;'data-highlighted'?:string};
type Point={lng:number;lat:number};
type Note={text:string;warn:boolean};
const AREA='listing-public-area',TAIWAN:[number,number]=[120.9,23.7];
const empty:ListingLocation={county:'',district:'',latitude:'',longitude:''};
const pointOf=(value:ListingLocation):Point|null=>{
 if(!value.latitude||!value.longitude)return null;
 const lat=Number(value.latitude),lng=Number(value.longitude);
 try{approximateListingPoint(lng,lat);return {lng,lat};}catch{return null;}
};
const snap=(point:Point)=>approximateListingPoint(point.lng,point.lat);
const reduceMotion=()=>!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const lookupProblem=(error:unknown)=>error instanceof PlaceLookupError?error.problem:'unavailable';

/** One linked control: address search, county/district menus and a draggable pin
 * always describe the same place. Only the snapped ~2 km grid point leaves this
 * component through onChange; the exact pin stays in its state. */
export default function ListingLocationPicker({value,onChange,disabled,token,fieldProps}:{value:ListingLocation;onChange:(value:ListingLocation)=>void;disabled:boolean;token:string;fieldProps?:(field:LocationField)=>LocationFieldProps}){
 const id=useId();
 const container=useRef<HTMLDivElement>(null),map=useRef<MapLibreMap|null>(null),marker=useRef<Marker|null>(null),loaded=useRef(false);
 const latest=useRef({value,onChange,disabled,token});latest.current={value,onChange,disabled,token};
 const [pin,setPin]=useState<Point|null>(()=>pointOf(value));
 const pinRef=useRef(pin);pinRef.current=pin;
 const [query,setQuery]=useState(''),[results,setResults]=useState<Place[]|null>(null),[searching,setSearching]=useState(false);
 const [pending,setPending]=useState<null|'area'|'center'>(null),[locating,setLocating]=useState(false),[note,setNote]=useState<Note|null>(null);
 // When the district lookup cannot answer, the menus are filled by hand and keep the pin.
 const [manualArea,setManualArea]=useState(false);
 const [failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 // One ticket for every search, menu pick, locate, tap and drag: only the latest operation may
 // change the place, and starting a new one (or 清除地點) drops the older one's loading state.
 const ticket=useRef(0);
 function begin(){const run=++ticket.current;setSearching(false);setPending(null);setLocating(false);return run;}
 const isLatest=(run:number)=>run===ticket.current;
 // A lookup that answers after the picker is gone must not change the form any more.
 useEffect(()=>()=>{ticket.current++;},[]);

 function moveTo(point:Point,zoom:number){map.current?.easeTo({center:[point.lng,point.lat],zoom,duration:reduceMotion()?0:600});}
 function drawArea(){
  const current=map.current;if(!current||!loaded.current)return;
  const source=current.getSource(AREA) as GeoJSONSource|undefined,point=pinRef.current;
  void source?.setData({type:'FeatureCollection',features:point?[publicAreaCircle(point)]:[]})?.catch?.(()=>undefined);
 }
 const busyText=say('地址查詢太頻繁，一分鐘後會恢復；可以先在上方選擇縣市與行政區。','Too many address lookups; this recovers within a minute. You can choose the county and district above.');
 const pickInside=(district:string)=>say(`請在地圖上點選${district}裡的大約位置`,`Tap the approximate location inside ${district} on the map.`);

 /** County and district follow the pin. While the lookup runs they are empty, so a new point is
  * never saved with the old district; if it cannot answer, the pin stays and the menus are picked by hand. */
 async function resolveArea(point:Point,run:number){
  const grid=snap(point);
  setManualArea(false);setPending('area');setNote(null);
  latest.current.onChange({county:'',district:'',...grid});
  try{
   const area=await placeAt(latest.current.token,point.lat,point.lng);
   if(!isLatest(run)||pinRef.current!==point)return;
   setManualArea(!area.district);
   latest.current.onChange({county:area.county,district:area.district,...grid});
   if(!area.district)setNote({text:say('這個位置查不到行政區，請在上方選擇縣市與行政區','This point has no known district. Choose the county and district above.'),warn:true});
  }catch(error){
   if(!isLatest(run)||pinRef.current!==point)return;
   setManualArea(true);
   setNote({text:lookupProblem(error)==='busy'?busyText:say('行政區查詢暫時連不上，請在上方選擇縣市與行政區','District lookup is unavailable right now. Choose the county and district above.'),warn:true});
  }finally{if(isLatest(run))setPending(null);}
 }
 function outsideTaiwan(){setNote({text:say('請選擇台灣範圍內的商品位置','Select an item location within Taiwan'),warn:true});}
 function place(point:Point,how:'tap'|'drag'){
  const revert=()=>{if(how==='drag'&&pinRef.current)marker.current?.setLngLat([pinRef.current.lng,pinRef.current.lat]);};
  if(latest.current.disabled){revert();return;}
  try{snap(point);}catch{revert();outsideTaiwan();return;}
  const run=begin();setQuery('');setResults(null);
  pinRef.current=point;setPin(point);
  void resolveArea(point,run);
 }
 const placeRef=useRef(place);placeRef.current=place;

 useEffect(()=>{
  if(!container.current)return;
  let current:MapLibreMap;
  const start=pinRef.current;
  try{current=new MapLibreMap({container:container.current,style:libertyZhHantStyle,center:start?[start.lng,start.lat]:TAIWAN,zoom:start?13:6});}catch{setFailed(true);return;}
  map.current=current;loaded.current=false;
  current.on('error',()=>{if(!loaded.current)setFailed(true);});
  current.on('load',()=>{
   loaded.current=true;setFailed(false);
   try{
    current.addSource(AREA,{type:'geojson',data:{type:'FeatureCollection',features:[]}});
    current.addLayer({id:AREA+'-fill',type:'fill',source:AREA,paint:{'fill-color':'#2563eb','fill-opacity':0.12}});
    current.addLayer({id:AREA+'-line',type:'line',source:AREA,paint:{'line-color':'#2563eb','line-width':1.5,'line-opacity':0.6}});
   }catch{/* The circle is a guide; the pin and text still work without it. */}
   drawArea();
  });
  current.on('click',event=>placeRef.current({lng:event.lngLat.lng,lat:event.lngLat.lat},'tap'));
  return()=>{marker.current?.remove();marker.current=null;current.remove();map.current=null;loaded.current=false;};
 },[attempt]);

 useEffect(()=>{
  const current=map.current;if(!current)return;
  if(!pin){marker.current?.remove();marker.current=null;}
  else{
   if(!marker.current){
    const created=new Marker({color:'#0066CC',draggable:true}).setLngLat([pin.lng,pin.lat]).addTo(current);
    created.on('dragend',()=>{const at=created.getLngLat();placeRef.current({lng:at.lng,lat:at.lat},'drag');});
    marker.current=created;
   }else marker.current.setLngLat([pin.lng,pin.lat]);
   marker.current.setDraggable(!disabled);
  }
  drawArea();
 },[pin,disabled,attempt]);

 // A value replaced from outside (cleared, restored, reset) moves the pin with it.
 const {latitude,longitude}=value;
 useEffect(()=>{
  const point=pointOf({...empty,latitude,longitude});
  setPin(current=>{
   if(!point)return null;
   if(current){const grid=snap(current);if(grid.latitude===latitude&&grid.longitude===longitude)return current;}
   return point;
  });
 },[latitude,longitude]);

 async function search(){
  const text=query.trim();if(disabled||searching)return;
  if(text.length<2){setNote({text:say('請輸入至少 2 個字的路名或地標','Enter at least 2 characters of a road or landmark'),warn:true});return;}
  const run=begin();setSearching(true);setNote(null);setResults(null);
  try{
   const rows=await searchPlaces(token,text);if(!isLatest(run))return;
   setResults(rows);
   if(!rows.length)setNote({text:say('找不到這個路名或地標；換個寫法，或直接在地圖上點選','No matching road or landmark. Try other words, or tap the map.'),warn:false});
  }catch(error){if(isLatest(run))setNote({text:lookupProblem(error)==='busy'?busyText:say('地址查詢暫時連不上，可以在下方選擇縣市與行政區，或直接在地圖上點選','Address search is unavailable right now. Choose the county and district below, or tap the map.'),warn:true});}
  finally{if(isLatest(run))setSearching(false);}
 }
 function choose(row:Place){
  if(disabled)return;
  const point={lng:row.longitude,lat:row.latitude};
  try{snap(point);}catch{outsideTaiwan();return;}
  const run=begin();setResults(null);
  pinRef.current=point;setPin(point);moveTo(point,13);
  if(row.district){setManualArea(false);setNote(null);onChange({county:row.county,district:row.district,...snap(point)});}
  else void resolveArea(point,run);
 }
 function selectCounty(county:string){
  const run=begin();setQuery('');setResults(null);
  // When the district lookup could not answer, the menus are filled by hand and never move the pin.
  if(manualArea&&pin){onChange({...value,county,district:''});return;}
  pinRef.current=null;setPin(null);setNote(null);
  onChange({...empty,county});
  if(!county)return;
  void searchPlaces(token,county).then(rows=>{
   if(!isLatest(run))return;
   const hit=rows.find(row=>row.county===county);
   if(hit)moveTo({lng:hit.longitude,lat:hit.latitude},10);
  }).catch(()=>{/* The map stays put; the menus and the map still work. */});
 }
 async function selectDistrict(district:string){
  const county=value.county,run=begin();setQuery('');setResults(null);
  if(manualArea&&pin){onChange({...value,district});if(district)setNote(null);return;}
  pinRef.current=null;setPin(null);setNote(null);
  onChange({...empty,county,district});
  if(!district)return;
  setPending('center');
  try{
   const rows=await searchPlaces(token,`${county}${district}`);
   const now=latest.current.value;
   if(!isLatest(run)||now.county!==county||now.district!==district)return;
   // Only a centre inside the chosen district is used; anything else would contradict the menus.
   const hit=rows.find(row=>row.county===county&&row.district===district);
   if(!hit){setNote({text:pickInside(district),warn:false});return;}
   const point={lng:hit.longitude,lat:hit.latitude};
   pinRef.current=point;setPin(point);moveTo(point,13);
   latest.current.onChange({county,district,...snap(point)});
   setNote({text:say(`已放在${district}中心，可拖曳大頭針調整`,`Placed at the centre of ${district}. Drag the pin to adjust.`),warn:false});
  }catch(error){
   if(isLatest(run))setNote({text:lookupProblem(error)==='busy'?busyText:say(`地址查詢暫時連不上，${pickInside(district)}`,`Address search is unavailable right now. ${pickInside(district)}`),warn:true});
  }finally{if(isLatest(run))setPending(null);}
 }
 async function locate(){
  if(disabled||locating)return;
  if(!navigator.geolocation){setNote({text:say('這個瀏覽器無法取得目前位置；可以用路名、地標搜尋或在地圖上點選','This browser cannot share your location. Search a road or landmark, or tap the map.'),warn:true});return;}
  const run=begin();setLocating(true);setNote(null);setResults(null);
  let position:GeolocationPosition;
  try{position=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:false,timeout:15000,maximumAge:0}));}
  catch{if(isLatest(run)){setLocating(false);setNote({text:say('無法取得目前位置；可以用路名、地標搜尋或在地圖上點選','Your location is unavailable. Search a road or landmark, or tap the map.'),warn:true});}return;}
  if(!isLatest(run)||latest.current.disabled)return;
  setLocating(false);
  const point={lng:position.coords.longitude,lat:position.coords.latitude};
  try{snap(point);}catch{outsideTaiwan();return;}
  pinRef.current=point;setPin(point);moveTo(point,13);
  void resolveArea(point,run);
 }
 function clear(){
  begin();
  pinRef.current=null;setPin(null);setQuery('');setResults(null);setNote(null);setManualArea(false);
  onChange(empty);
 }

 const selected=!!value.latitude&&!!value.longitude;
 const status=pending==='area'?say('正在確認行政區…','Checking the district…')
  :pending==='center'?say(`正在找${value.district}的位置…`,`Finding ${value.district}…`)
  :selected&&value.county&&value.district?say(`商品位置：${value.county}${value.district}附近`,`Item location: near ${value.district}, ${value.county}`)
  :selected||pin?say('商品位置：還沒選縣市與行政區','Item location: county and district not chosen yet')
  :value.county&&value.district?say('商品位置：還差地圖上的位置，請在地圖上點選','Item location: tap the map to place it')
  :say('尚未選位置；可以先儲存草稿','No location yet. You can save a draft first.');
 const control='min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2';
 const button='inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50';
 return <div className="min-w-0 space-y-3">
  <div>
   <label htmlFor={id+'-address'} className="text-sm">{say('輸入路名或地標（不用填門牌）','Road or landmark (no house number)')}</label>
   <div className="mt-1 flex gap-2">
    <input {...fieldProps?.('latitude')} id={id+'-address'} className={control+' min-w-0 flex-1'} disabled={disabled} value={query} maxLength={120} autoComplete="off" enterKeyHint="search"
     placeholder={say('例如：大安森林公園','e.g. Daan Forest Park')}
     onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing){event.preventDefault();void search();}}}/>
    <button type="button" className={button} disabled={disabled||searching} onClick={()=>void search()}>{searching?say('搜尋中…','Searching…'):say('搜尋','Search')}</button>
   </div>
   {!!results?.length&&<ul aria-label={say('地址搜尋結果','Address results')} className="mt-2 divide-y overflow-hidden rounded-xl border border-stone-200 bg-white">
    {results.map((row,index)=><li key={`${index}:${row.latitude},${row.longitude}`}><button type="button" disabled={disabled} className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-stone-50" onClick={()=>choose(row)}>
     <span className="block break-words">{row.label}</span><span className="block text-xs text-stone-500">{row.county}{row.district}</span></button></li>)}
   </ul>}
  </div>
  <div className="grid gap-3 sm:grid-cols-2">
   <label className="text-sm">{say('縣市','County / city')}<select {...fieldProps?.('county')} className={control+' mt-1'} disabled={disabled} value={value.county} onChange={event=>selectCounty(event.target.value)}><option value="">{say('選擇縣市','Select county')}</option>{Object.keys(TAIWAN_DISTRICTS).map(name=><option key={name}>{name}</option>)}</select></label>
   <label className="text-sm">{say('行政區','District')}<select {...fieldProps?.('district')} className={control+' mt-1'} disabled={disabled||!TAIWAN_DISTRICTS[value.county]} value={value.district} onChange={event=>selectDistrict(event.target.value)}><option value="">{say('選擇行政區','Select district')}</option>{[...(TAIWAN_DISTRICTS[value.county]??[])].map(name=><option key={name}>{name}</option>)}</select></label>
  </div>
  <div {...fieldProps?.('longitude')} tabIndex={-1} className="relative isolate overflow-hidden rounded-2xl border bg-stone-100">
   <div ref={container} aria-label={say('商品位置地圖：點一下或拖曳大頭針','Item location map: tap or drag the pin')} className="h-72 w-full"/>
   <button type="button" className={button+' absolute right-2 top-2 z-10 shadow-sm'} disabled={disabled||locating} onClick={()=>void locate()}><LocateFixed size={16} aria-hidden="true"/>{locating?say('定位中…','Locating…'):say('使用目前位置','Use current location')}</button>
  </div>
  <p className="text-sm text-stone-600">{say('淡藍色圓圈是公開位置的大約範圍：買家只看得到這一帶（約 2 公里），看不到大頭針的精確位置。','The light blue circle is the approximate public area: buyers only see this roughly 2 km area, never the exact pin.')}</p>
  {failed&&<div className="flex flex-wrap items-center gap-2 text-sm text-amber-900"><p>{say('地圖暫時無法載入；仍可用地址搜尋或縣市、行政區選位置。','The map could not load. You can still search an address or choose the county and district.')}</p><button type="button" className={button} disabled={disabled} onClick={()=>{setFailed(false);setAttempt(n=>n+1);}}>{say('重新載入地圖','Reload map')}</button></div>}
  {note&&<p className={'text-sm '+(note.warn?'text-amber-900':'text-stone-700')}>{note.text}</p>}
  <div className="flex flex-wrap items-center justify-between gap-2">
   <p aria-live="polite" className="text-sm font-medium text-stone-800">{status}</p>
   {(selected||!!pin||!!value.county)&&<button type="button" className={button} disabled={disabled} onClick={clear}>{say('清除地點','Clear location')}</button>}
  </div>
 </div>;
}
