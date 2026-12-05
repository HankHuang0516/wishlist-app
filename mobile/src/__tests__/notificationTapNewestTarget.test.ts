import {beforeEach,describe,expect,it,vi} from 'vitest';

// Hank 2026-12-05: tapping the 冷凍庫 gift notification opened a washing machine he had tapped four hours earlier.
// A saved target from an earlier tap was read while the new tap was still being saved, and opened in its place.
// This harness keeps refs and effects across renders the way React does, so a sign-in render can follow the launch render.
const state=vi.hoisted(()=>({
 storage:new Map<string,string>(),writeDelay:0,last:null as unknown,respond:null as null|((response:unknown)=>void),
 refs:[] as Array<{current:unknown}>,effects:[] as Array<{deps?:unknown[];cleanup?:void|(()=>void)}>,queued:[] as Array<()=>void>,ref:0,effect:0,
}));
vi.mock('react',()=>({
 useRef:(value:unknown)=>{const i=state.ref++;if(!state.refs[i])state.refs[i]={current:value};return state.refs[i];},
 useState:(value:unknown)=>{state.ref++;return [value,vi.fn()];},
 useEffect:(effect:()=>void|(()=>void),deps?:unknown[])=>{const i=state.effect++,old=state.effects[i];
  if(old&&deps&&old.deps&&deps.every((d,j)=>d===old.deps![j]))return;
  state.queued.push(()=>{if(typeof old?.cleanup==='function')old.cleanup();state.effects[i]={deps,cleanup:effect()};});},
}));
vi.mock('react-native',()=>({Platform:{OS:'android'},AppState:{currentState:'active',addEventListener:()=>({remove:vi.fn()})},DeviceEventEmitter:{emit:vi.fn()}}));
vi.mock('expo-crypto',()=>({CryptoDigestAlgorithm:{SHA256:'SHA256'},digestStringAsync:async()=>'synthetic-scope',randomUUID:vi.fn()}));
vi.mock('expo-secure-store',()=>({WHEN_UNLOCKED_THIS_DEVICE_ONLY:'device-only',getItemAsync:async(key:string)=>state.storage.get(key)??null,
 setItemAsync:async(key:string,value:string)=>{if(key.endsWith('.target')&&state.writeDelay)await new Promise(r=>setTimeout(r,state.writeDelay));state.storage.set(key,value);},
 deleteItemAsync:async(key:string)=>{state.storage.delete(key);}}));
vi.mock('expo-constants',()=>({default:{expoConfig:{extra:{eas:{projectId:'36cff414-22d4-4c30-9c34-9cd5788d0452'}}}}}));
vi.mock('expo-notifications',()=>({getPermissionsAsync:async()=>({granted:false,canAskAgain:false,status:'denied'}),unregisterForNotificationsAsync:async()=>undefined,
 setNotificationHandler:vi.fn(),addNotificationReceivedListener:()=>({remove:vi.fn()}),
 addNotificationResponseReceivedListener:(listener:typeof state.respond)=>{state.respond=listener;return {remove:()=>{if(state.respond===listener)state.respond=null;}};},
 getLastNotificationResponse:()=>state.last,clearLastNotificationResponse:()=>{state.last=null;},addPushTokenListener:()=>({remove:vi.fn()}),
 setNotificationChannelAsync:vi.fn(),AndroidImportance:{DEFAULT:3},AndroidNotificationVisibility:{PRIVATE:0}}));
import {useNativeNotifications} from '../nativeNotifications';
import type {createApi} from '../api';

const SCOPE='wishlist.push.v1.synthetic-scope.target';
const freezer='a47921e9-0dd9-4c13-858b-a996637c8811',washer='43585d6d-fbf0-4bf8-8873-a6ecf7ac4ed5';
const tap=(id:string,eventId:string,type='other')=>({eventId,userId:42,kind:'gift',productKey:'source:'+id,type});
const product=(id:string,title:string)=>({kind:'source',id,key:'source:'+id,title,description:'可自取',mainId:'gifts',subId:'other',price:0,priceText:'免費',currency:'TWD',priceUnitVerified:true,thumbnailUrl:null,photos:[],county:null,district:null,condition:'USED',sourceLabel:'社團',stockStatus:'UNKNOWN',date:'2026-12-05T05:01:00Z',dateBasis:'COLLECTED',dateEarliest:null});
const page=(id:string,title:string)=>({items:[product(id,title)],categories:[],counties:[],nextCursor:null,snapshot:'a'.repeat(64),total:1,counts:{listing:0,source:1,external:0},complete:true,generatedAt:'2026-12-05T08:00:00Z',unknownPriceExcluded:false});
const titles:Record<string,string>={[freezer]:'贈送冷凍庫與庫板3塊',[washer]:'輕型雙槽洗衣機'};
const api=vi.fn(async(path:string)=>{const id=path.split('/').pop()!;return page(id,titles[id]);});
const onOpen=vi.fn();
function render(userId:number|undefined,client=api){state.ref=0;state.effect=0;useNativeNotifications(client as unknown as ReturnType<typeof createApi>,'https://owned.example.invalid/api',userId,null,onOpen);const run=state.queued;state.queued=[];for(const effect of run)effect();}
const opened=()=>onOpen.mock.calls.map(([t])=>t.product?.title);

beforeEach(()=>{vi.stubGlobal('__DEV__',false);state.storage.clear();state.writeDelay=0;state.last=null;state.respond=null;state.refs=[];state.effects=[];state.queued=[];api.mockClear();onOpen.mockClear();});

describe('a tapped notification opens what was tapped',()=>{
 it('opens the new tap, not an earlier saved one, when the app starts from the tap before sign-in finishes',async()=>{
  // Left from the washing machine tap at 11:39 in the form older versions saved.
  state.storage.set(SCOPE,JSON.stringify(tap(washer,'3c4c52b0-e628-4ce7-9417-5622b0628615','appliances')));
  state.writeDelay=40;state.last={notification:{request:{content:{data:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}};
  render(undefined);   // launched by the tap; the account is still loading
  render(42);          // signed in
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1),{timeout:2000});
  await new Promise(r=>setTimeout(r,100));
  expect(opened()).toEqual(['贈送冷凍庫與庫板3塊']);
  expect(api).not.toHaveBeenCalledWith('/discovery/products/source/'+washer);
  expect(state.storage.has(SCOPE)).toBe(false);
 });
 it('never opens a saved target from hours ago on its own',async()=>{
  state.storage.set(SCOPE,JSON.stringify({target:tap(washer,'3c4c52b0-e628-4ce7-9417-5622b0628615','appliances'),savedAt:Date.now()-4*3_600_000}));
  render(42);
  await new Promise(r=>setTimeout(r,100));
  expect(onOpen).not.toHaveBeenCalled();expect(api).not.toHaveBeenCalled();expect(state.storage.has(SCOPE)).toBe(false);
 });
 it('still opens a recent tap that could not open before the app closed',async()=>{
  state.storage.set(SCOPE,JSON.stringify({target:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615'),savedAt:Date.now()-60_000}));
  render(42);
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  expect(opened()).toEqual(['贈送冷凍庫與庫板3塊']);expect(state.storage.has(SCOPE)).toBe(false);
 });
 it('opens each tap once, the later tap last, while the app is open',async()=>{
  render(42);
  state.respond!({notification:{request:{content:{data:tap(washer,'3c4c52b0-e628-4ce7-9417-5622b0628615','appliances')}}}});
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  state.respond!({notification:{request:{content:{data:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}});
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(2));
  render(42,vi.fn(api.getMockImplementation()!));await new Promise(r=>setTimeout(r,100));   // a token refresh reruns the effects and reopens nothing
  expect(opened()).toEqual(['輕型雙槽洗衣機','贈送冷凍庫與庫板3塊']);
 });
});
