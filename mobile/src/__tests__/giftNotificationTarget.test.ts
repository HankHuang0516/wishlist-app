import {beforeEach,describe,expect,it,vi} from 'vitest';

const state=vi.hoisted(()=>({
 storage:new Map<string,string>(),effects:[] as Array<()=>void>,respond:null as null|((response:unknown)=>void),
 handler:null as null|{handleNotification:(notification:unknown)=>Promise<Record<string,boolean>>},
}));
vi.mock('react',()=>({useEffect:(effect:()=>void)=>state.effects.push(effect),useRef:(value:unknown)=>({current:value}),useState:(value:unknown)=>[value,vi.fn()]}));
vi.mock('react-native',()=>({Platform:{OS:'ios'},AppState:{currentState:'active',addEventListener:()=>({remove:vi.fn()})},DeviceEventEmitter:{emit:vi.fn()}}));
vi.mock('expo-crypto',()=>({CryptoDigestAlgorithm:{SHA256:'SHA256'},digestStringAsync:async()=>'synthetic-scope',randomUUID:vi.fn()}));
vi.mock('expo-secure-store',()=>({WHEN_UNLOCKED_THIS_DEVICE_ONLY:'device-only',getItemAsync:async(key:string)=>state.storage.get(key)??null,setItemAsync:async(key:string,value:string)=>{state.storage.set(key,value);},deleteItemAsync:async(key:string)=>{state.storage.delete(key);}}));
vi.mock('expo-constants',()=>({default:{expoConfig:{extra:{eas:{projectId:'36cff414-22d4-4c30-9c34-9cd5788d0452'}}}}}));
vi.mock('expo-notifications',()=>({getPermissionsAsync:async()=>({granted:true,canAskAgain:true,status:'granted'}),
 setNotificationHandler:(handler:typeof state.handler)=>{state.handler=handler;},addNotificationReceivedListener:()=>({remove:vi.fn()}),
 addNotificationResponseReceivedListener:(listener:typeof state.respond)=>{state.respond=listener;return {remove:vi.fn()};},
 getLastNotificationResponse:()=>null,clearLastNotificationResponse:vi.fn(),addPushTokenListener:()=>({remove:vi.fn()})}));
import {parseNotificationTarget,useNativeNotifications} from '../nativeNotifications';
import {ApiError,type createApi} from '../api';

const eventId='7c4c52b0-e628-4ce7-9417-5622b0628615',id='12345678-1234-4234-8234-123456789abc';
const gift=(changes:Record<string,unknown>={})=>({eventId,userId:42,kind:'gift',productKey:'source:'+id,type:'home',...changes});
const product={kind:'source',id,key:'source:'+id,title:'IKEA 三人座沙發（自取）',description:'可自取',mainId:'gifts',subId:'home',price:0,priceText:'免費',currency:'TWD',priceUnitVerified:true,thumbnailUrl:null,photos:[],county:'臺北市',district:'中山區',condition:'USED',sourceLabel:'臺北二手社團',stockStatus:'UNKNOWN',date:'2026-11-30T08:00:00Z',dateBasis:'COLLECTED',dateEarliest:null};
const page={items:[product],categories:[],counties:['臺北市'],nextCursor:null,snapshot:'a'.repeat(64),total:1,counts:{listing:0,source:1,external:0},complete:true,generatedAt:'2026-11-30T08:00:00Z',unknownPriceExcluded:false};
function start(read:(path:string)=>Promise<unknown>){
 const onOpen=vi.fn(),api=vi.fn(read);
 useNativeNotifications(api as unknown as ReturnType<typeof createApi>,'https://owned.example.invalid/api',42,null,onOpen);
 for(const effect of state.effects)effect();
 return {api,onOpen,tap:(data:unknown)=>state.respond!({notification:{request:{content:{data}}}})};
}
beforeEach(()=>{vi.stubGlobal('__DEV__',false);state.storage.clear();state.effects=[];state.respond=null;state.handler=null;});

describe('gift push target',()=>{
 it('accepts exactly the gift payload the server sends',()=>{
  expect(parseNotificationTarget(gift())).toEqual(gift());
  for(const key of ['listing:'+id,'external:'+id])expect(parseNotificationTarget(gift({productKey:key})).kind).toBe('gift');
 });
 it('rejects a gift payload with other keys, kinds or product forms',()=>{
  const {type:_type,...noType}=gift();
  for(const value of [gift({extra:1}),gift({type:'cars'}),gift({type:'gifts'}),gift({productKey:'seller:'+id}),gift({productKey:'source:not-an-id'}),gift({productKey:'source:'+id+'/photos'}),gift({roomId:id}),gift({userId:0}),gift({eventId:'x'}),noType])
   expect(()=>parseNotificationTarget(value)).toThrow();
 });
 it('shows the banner in the foreground for the signed-in person only',async()=>{
  start(async()=>page);
  expect((await state.handler!.handleNotification({request:{content:{data:gift()}}})).shouldShowBanner).toBe(true);
  expect((await state.handler!.handleNotification({request:{content:{data:gift({userId:43})}}})).shouldShowBanner).toBe(false);
 });
 it('opens the gift itself when it is still public',async()=>{
  const {api,onOpen,tap}=start(async()=>page);tap(gift());
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  expect(api).toHaveBeenCalledWith('/discovery/products/source/'+id);
  expect(onOpen.mock.calls[0][0]).toMatchObject({kind:'gift',type:'home',product:{key:'source:'+id,price:0,mainId:'gifts'}});
 });
 it('opens 贈物專區 of that kind when the gift cannot be opened directly',async()=>{
  for(const failure of [new ApiError(404),new TypeError('offline')]){
   state.effects=[];const {onOpen,tap}=start(async()=>{throw failure;});tap(gift({eventId:failure instanceof ApiError?eventId:'8c4c52b0-e628-4ce7-9417-5622b0628615',productKey:'listing:'+id,type:'kids'}));
   await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));expect(onOpen.mock.calls[0][0]).toEqual({kind:'gift',type:'kids',product:null});
  }
 });
});
