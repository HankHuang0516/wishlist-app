// @vitest-environment jsdom
import React from 'react';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {ApiError} from '../api';
import type {DiscoveryPage,DiscoveryProduct} from '../discoveryData';
import {isMapThumbnailInView,NativeDiscoveryMap} from '../NativeDiscoveryMap';

vi.mock('@expo/vector-icons',()=>({Ionicons:()=>null}));
vi.mock('../ListingPhoto',()=>({ListingPhoto:()=>null}));
vi.mock('../NativeProductWishes',()=>({NativeProductWishButton:()=>null}));
vi.mock('../ProductInterestView',()=>({ProductInterest:()=>null}));
vi.mock('../RetailPriceInfo',()=>({RetailPriceInfo:()=>null}));
vi.mock('../SafeAreaModal',()=>({SafeAreaModal:()=>null}));
vi.mock('@maplibre/maplibre-react-native',()=>({
 Camera:()=>null,
 Map:React.forwardRef(({onDidFinishLoadingMap}:{onDidFinishLoadingMap:()=>void},ref)=>{
  React.useImperativeHandle(ref,()=>({project:async()=>[100,100]}));
  React.useEffect(onDidFinishLoadingMap,[]);
  return null;
 }),
}));
vi.mock('react-native',()=>{
 const View=({children}:React.PropsWithChildren)=><div>{children}</div>;
 return{
  View,Text:View,Image:()=>null,Linking:{},
  Pressable:({children,accessibilityLabel,onPress,disabled}:React.PropsWithChildren<{accessibilityLabel?:string;onPress:()=>void;disabled?:boolean}>)=>
   <button aria-label={accessibilityLabel} onClick={onPress} disabled={disabled}>{children}</button>,
  ScrollView:({children,testID,onScroll}:React.PropsWithChildren<{testID?:string;onScroll?:(event:unknown)=>void}>)=>
   <div data-testid={testID} onScroll={()=>onScroll?.({nativeEvent:{contentOffset:{x:0,y:4600},contentSize:{height:5000},layoutMeasurement:{height:480}}})}>{children}</div>,
  StyleSheet:{create:(styles:unknown)=>styles},
  useWindowDimensions:()=>({width:390,height:740,fontScale:1}),
  AccessibilityInfo:{isReduceMotionEnabled:async()=>false,addEventListener:()=>({remove:()=>{}})},
  Animated:{
   View,Text:View,
   Value:class {
    constructor(private value:number){}
    setValue(value:number){this.value=value;}
    stopAnimation(callback?:(value:number)=>void){callback?.(this.value);}
    interpolate(){return this.value;}
   },
   timing:()=>({start:()=>{}}),
   parallel:()=>({start:(complete:(result:{finished:boolean})=>void)=>setTimeout(()=>complete({finished:true}),240)}),
  },
 };
});

const coordinates:[number,number]=[120.236,23];
const product:DiscoveryProduct={
 kind:'listing',id:'a',key:'listing:a',title:'原商品',description:'',mainId:'other',subId:'other',
 price:null,priceText:'',currency:null,priceUnitVerified:false,thumbnailUrl:null,photos:[],
 county:null,district:null,condition:'USED',sourceLabel:'Wishlist',stockStatus:'ACTIVE',
 date:'2026-12-10T12:00:00Z',dateBasis:'PUBLISHED',dateEarliest:null,
 mapLocation:{coordinates,precision:'PUBLIC_MEETING_POINT'},
};
const summary:DiscoveryPage={
 items:[],categories:[],counties:[],nextCursor:null,snapshot:'summary',total:2,
 counts:{listing:2,source:0,external:0},complete:true,generatedAt:product.date,unknownPriceExcluded:false,
 mapTotals:{located:2,unmapped:0},mapPoints:[{coordinates,count:2,previews:[]}],mapPointsUntil:null,
};
const first:DiscoveryPage={...summary,items:[product],snapshot:'pile',nextCursor:'next'};
const replacement:DiscoveryPage={...first,items:[{...product,key:'listing:b',title:'新商品'},{...product,key:'listing:c',title:'另一件商品'}],snapshot:'new',nextCursor:null};
const handlers={onOpen:()=>{},onSearchBounds:()=>{}};
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
async function openPile(){
 await act(async()=>{});
 await act(async()=>{click('展開附近 2 件商品');});
}
afterEach(()=>{cleanup();vi.useRealTimers();});

it('checks both scrolled axes and includes partially visible thumbnails',()=>{
 const viewport={x:100,y:500,width:280,height:480};
 expect(isMapThumbnailInView(70,480,48,viewport)).toBe(true);
 expect(isMapThumbnailInView(52,500,48,viewport)).toBe(false);
 expect(isMapThumbnailInView(380,500,48,viewport)).toBe(false);
 expect(isMapThumbnailInView(100,980,48,viewport)).toBe(false);
 expect(isMapThumbnailInView(100,452,48,viewport)).toBe(false);
});

it.each([
 ['HTTP 409',()=>Promise.reject(new ApiError(409))],
 ['results changed code',()=>Promise.reject(new ApiError(400,'DISCOVERY_RESULTS_CHANGED'))],
 ['a changed snapshot',()=>Promise.resolve(replacement)],
 ['an empty batch with a cursor',()=>Promise.resolve({...first,items:[],nextCursor:'another'})],
] as const)('stops paging after %s and reloads from the first batch',async(_reason,invalidPage)=>{
 const loadStack=vi.fn<React.ComponentProps<typeof NativeDiscoveryMap>['loadStack']>()
  .mockResolvedValueOnce(first).mockImplementationOnce(invalidPage).mockResolvedValueOnce(replacement);
 render(<NativeDiscoveryMap page={summary} loadStack={loadStack} {...handlers}/>);
 await openPile();
 await act(async()=>{fireEvent.scroll(screen.getByTestId('discovery-map-scroll'));});
 expect(screen.getByText('這一堆的商品剛有更新，請重新載入這一堆。')).toBeTruthy();
 expect(screen.getByRole('button',{name:'選取商品：原商品'})).toBeTruthy();
 fireEvent.scroll(screen.getByTestId('discovery-map-scroll'));
 expect(loadStack).toHaveBeenCalledTimes(2);
 await act(async()=>{click('重新載入這一堆');});
 expect(loadStack.mock.calls.map(([,cursor])=>cursor)).toEqual(['','next','']);
 expect(screen.queryByRole('button',{name:'選取商品：原商品'})).toBeNull();
 expect(screen.getByRole('button',{name:'選取商品：新商品'})).toBeTruthy();
});

it('keeps loaded products and retries an ordinary failure at the same cursor',async()=>{
 const second={...first,items:replacement.items.slice(0,1),nextCursor:null};
 const loadStack=vi.fn<React.ComponentProps<typeof NativeDiscoveryMap>['loadStack']>()
  .mockResolvedValueOnce(first).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(second);
 render(<NativeDiscoveryMap page={summary} loadStack={loadStack} {...handlers}/>);
 await openPile();
 await act(async()=>{click('載入此堆更多（1 / 2）');});
 expect(screen.getByText('這一堆的商品沒有讀到，已載入的仍保留。')).toBeTruthy();
 expect(screen.getByRole('button',{name:'選取商品：原商品'})).toBeTruthy();
 await act(async()=>{click('重試');});
 expect(loadStack.mock.calls.map(([,cursor])=>cursor)).toEqual(['','next','next']);
 expect(screen.getByRole('button',{name:'選取商品：新商品'})).toBeTruthy();
});

it('refreshes an expired summary once after the open pile finishes collapsing',async()=>{
 vi.useFakeTimers();
 vi.setSystemTime(new Date(product.date));
 const page={...summary,mapPointsUntil:'2026-12-10T12:00:01Z'},onStale=vi.fn();
 const loadStack=vi.fn().mockResolvedValue({...first,nextCursor:null});
 render(<NativeDiscoveryMap page={page} loadStack={loadStack} onStale={onStale} {...handlers}/>);
 await openPile();
 act(()=>vi.advanceTimersByTime(2000));
 expect(onStale).not.toHaveBeenCalled();
 click('收合商品');
 act(()=>vi.advanceTimersByTime(239));
 expect(onStale).not.toHaveBeenCalled();
 act(()=>vi.advanceTimersByTime(1));
 expect(onStale).toHaveBeenCalledOnce();
 await openPile();
 click('收合商品');
 act(()=>vi.advanceTimersByTime(240));
 expect(onStale).toHaveBeenCalledOnce();
});

it('waits through the one-second margin before refreshing a collapsed summary',async()=>{
 vi.useFakeTimers();
 vi.setSystemTime(new Date(product.date));
 const page={...summary,mapPointsUntil:product.date},onStale=vi.fn();
 render(<NativeDiscoveryMap page={page} loadStack={vi.fn()} onStale={onStale} {...handlers}/>);
 await act(async()=>{vi.advanceTimersByTime(999);});
 expect(onStale).not.toHaveBeenCalled();
 act(()=>vi.advanceTimersByTime(1));
 expect(onStale).toHaveBeenCalledOnce();
});
