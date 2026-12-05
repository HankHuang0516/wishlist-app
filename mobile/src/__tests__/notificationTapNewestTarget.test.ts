import {beforeEach,describe,expect,it,vi} from 'vitest';

// Hank 2026-12-05: tapping the 冷凍庫 gift notification opened a washing machine he had tapped four hours earlier.
// A saved target from an earlier tap was read while the new tap was still being saved, and opened in its place.
// This harness keeps refs and effects across renders the way React does, so a sign-in render can follow the launch render.
const state=vi.hoisted(()=>({
 storage:new Map<string,string>(),writeDelay:0,deleteDelay:0,readDelay:0,last:null as unknown,respond:null as null|((response:unknown)=>void),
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
vi.mock('expo-secure-store',()=>({WHEN_UNLOCKED_THIS_DEVICE_ONLY:'device-only',getItemAsync:async(key:string)=>{if(key.includes('.target')&&state.readDelay)await new Promise(r=>setTimeout(r,state.readDelay));return state.storage.get(key)??null;},
 setItemAsync:async(key:string,value:string)=>{if(key.includes('.target')&&state.writeDelay)await new Promise(r=>setTimeout(r,state.writeDelay));state.storage.set(key,value);},
 deleteItemAsync:async(key:string)=>{if(key.includes('.target')&&state.deleteDelay)await new Promise(r=>setTimeout(r,state.deleteDelay));state.storage.delete(key);}}));
vi.mock('expo-constants',()=>({default:{expoConfig:{extra:{eas:{projectId:'36cff414-22d4-4c30-9c34-9cd5788d0452'}}}}}));
vi.mock('expo-notifications',()=>({getPermissionsAsync:async()=>({granted:false,canAskAgain:false,status:'denied'}),unregisterForNotificationsAsync:async()=>undefined,
 setNotificationHandler:vi.fn(),addNotificationReceivedListener:()=>({remove:vi.fn()}),
 addNotificationResponseReceivedListener:(listener:typeof state.respond)=>{state.respond=listener;return {remove:()=>{if(state.respond===listener)state.respond=null;}};},
 getLastNotificationResponse:()=>state.last,clearLastNotificationResponse:()=>{state.last=null;},addPushTokenListener:()=>({remove:vi.fn()}),
 setNotificationChannelAsync:vi.fn(),AndroidImportance:{DEFAULT:3},AndroidNotificationVisibility:{PRIVATE:0}}));
import {useNativeNotifications} from '../nativeNotifications';
import {ApiError,type createApi} from '../api';

const LEGACY='wishlist.push.v1.synthetic-scope.target',SAVED='wishlist.push.v1.synthetic-scope.target.42';
const anySaved=()=>[...state.storage.keys()].some(k=>k.includes('.target'));
const freezer='a47921e9-0dd9-4c13-858b-a996637c8811',washer='43585d6d-fbf0-4bf8-8873-a6ecf7ac4ed5';
const tap=(id:string,eventId:string,type='other')=>({eventId,userId:42,kind:'gift',productKey:'source:'+id,type});
const product=(id:string,title:string)=>({kind:'source',id,key:'source:'+id,title,description:'可自取',mainId:'gifts',subId:'other',price:0,priceText:'免費',currency:'TWD',priceUnitVerified:true,thumbnailUrl:null,photos:[],county:null,district:null,condition:'USED',sourceLabel:'社團',stockStatus:'UNKNOWN',date:'2026-12-05T05:01:00Z',dateBasis:'COLLECTED',dateEarliest:null});
const page=(id:string,title:string)=>({items:[product(id,title)],categories:[],counties:[],nextCursor:null,snapshot:'a'.repeat(64),total:1,counts:{listing:0,source:1,external:0},complete:true,generatedAt:'2026-12-05T08:00:00Z',unknownPriceExcluded:false});
const titles:Record<string,string>={[freezer]:'贈送冷凍庫與庫板3塊',[washer]:'輕型雙槽洗衣機'};
const leadA='5d1c2d3e-4b5a-4c7d-8e9f-a0b1c2d3e4f5',leadB='6d1c2d3e-4b5a-4c7d-8e9f-a0b1c2d3e4f5';
const ask=(leadId:string,eventId:string,userId=42)=>({eventId,userId,kind:'source',leadId});
const read=async(path:string)=>{const id=path.split('/').pop()!;
 if(path.startsWith('/notifications/source-target/'))return {inquiryId:'9d1c2d3e-4b5a-4c7d-8e9f-a0b1c2d3e4f5',context:{id,title:'代問：合成書櫃',canonicalUrl:'https://example.invalid/post',county:'臺北市',district:'大安區',priceText:'免費贈送'}};
 return page(id,titles[id]);};
const api=vi.fn(read);
const onOpen=vi.fn();
function render(userId:number|undefined,client=api){state.ref=0;state.effect=0;useNativeNotifications(client as unknown as ReturnType<typeof createApi>,'https://owned.example.invalid/api',userId,null,onOpen);const run=state.queued;state.queued=[];for(const effect of run)effect();}
const opened=()=>onOpen.mock.calls.map(([t])=>t.product?.title);

beforeEach(()=>{api.mockImplementation(read);vi.stubGlobal('__DEV__',false);state.storage.clear();state.writeDelay=0;state.deleteDelay=0;state.readDelay=0;state.last=null;state.respond=null;state.refs=[];state.effects=[];state.queued=[];api.mockClear();onOpen.mockClear();});

describe('a tapped notification opens what was tapped',()=>{
 it('opens the new tap, not an earlier saved one, when the app starts from the tap before sign-in finishes',async()=>{
  // Left from the washing machine tap at 11:39 in the form older versions saved.
  state.storage.set(LEGACY,JSON.stringify(tap(washer,'3c4c52b0-e628-4ce7-9417-5622b0628615','appliances')));
  state.writeDelay=40;state.last={notification:{request:{content:{data:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}};
  render(undefined);   // launched by the tap; the account is still loading
  render(42);          // signed in
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1),{timeout:2000});
  await new Promise(r=>setTimeout(r,100));
  expect(opened()).toEqual(['贈送冷凍庫與庫板3塊']);
  expect(api).not.toHaveBeenCalledWith('/discovery/products/source/'+washer);
  expect(anySaved()).toBe(false);
 });
 it('never opens a saved target from hours ago on its own',async()=>{
  state.storage.set(SAVED,JSON.stringify({target:tap(washer,'3c4c52b0-e628-4ce7-9417-5622b0628615','appliances'),savedAt:Date.now()-4*3_600_000}));
  render(42);
  await new Promise(r=>setTimeout(r,100));
  expect(onOpen).not.toHaveBeenCalled();expect(api).not.toHaveBeenCalled();expect(anySaved()).toBe(false);
 });
 it('still opens a recent tap that could not open before the app closed',async()=>{
  state.storage.set(SAVED,JSON.stringify({target:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615'),savedAt:Date.now()-60_000}));
  render(42);
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  expect(opened()).toEqual(['贈送冷凍庫與庫板3塊']);expect(anySaved()).toBe(false);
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
 it('never opens a recent saved target over the tap that launched the app, when already signed in',async()=>{
  // A washing machine tapped a minute ago and left saved; the app now starts, signed in, from a tap on the freezer.
  state.storage.set(SAVED,JSON.stringify({target:tap(washer,'3c4c52b0-e628-4ce7-9417-5622b0628615','appliances'),savedAt:Date.now()-60_000}));
  state.writeDelay=40;state.last={notification:{request:{content:{data:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}};
  render(42);   // saving the new tap takes a moment, as the device keychain does
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  await new Promise(r=>setTimeout(r,100));
  expect(opened()).toEqual(['贈送冷凍庫與庫板3塊']);
  expect(api).not.toHaveBeenCalledWith('/discovery/products/source/'+washer);
 });
 it("keeps this account's pending 代問 tap when a notice for another account is tapped",async()=>{
  api.mockImplementation(async()=>{throw new TypeError('offline');});
  render(42);
  state.respond!({notification:{request:{content:{data:ask(leadA,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}});
  await vi.waitFor(()=>expect(api).toHaveBeenCalled());await new Promise(r=>setTimeout(r,50));   // offline: this tap stays pending
  state.respond!({notification:{request:{content:{data:ask(leadB,'3c4c52b0-e628-4ce7-9417-5622b0628615',43)}}}});
  await new Promise(r=>setTimeout(r,50));
  expect(api).not.toHaveBeenCalledWith('/notifications/source-target/'+leadB);   // the other account's notice is not looked up
  api.mockImplementation(read);render(42,vi.fn(read));   // back online: a new client reruns the effects
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  expect(onOpen.mock.calls[0][0]).toMatchObject({kind:'source',context:{id:leadA}});
 });
 it('opens nothing for the previous account when the account changes while the open finishes',async()=>{
  state.deleteDelay=300;render(42);
  state.respond!({notification:{request:{content:{data:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}});
  await new Promise(r=>setTimeout(r,100));expect(api).toHaveBeenCalledTimes(1);   // looked up; its saved copy is being removed
  render(43);   // another account signs in while the saved copy is being removed
  await new Promise(r=>setTimeout(r,500));
  expect(onOpen).not.toHaveBeenCalled();
 });
 it('looks up and opens a tap once when it arrives from both the listener and the launch response',async()=>{
  const data=tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615');state.last={notification:{request:{content:{data}}}};
  render(42);state.respond!({notification:{request:{content:{data}}}});
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));await new Promise(r=>setTimeout(r,100));
  expect(api.mock.calls.filter(([path])=>path==='/discovery/products/source/'+freezer)).toHaveLength(1);expect(onOpen).toHaveBeenCalledTimes(1);
 });
 it('asks once when the notice is no longer available (403/404)',async()=>{
  api.mockImplementation(async()=>{throw new ApiError(404);});
  state.last={notification:{request:{content:{data:ask(leadA,'7c4c52b0-e628-4ce7-9417-5622b0628615')}}}};
  render(42);await new Promise(r=>setTimeout(r,150));
  expect(api).toHaveBeenCalledTimes(1);expect(onOpen).not.toHaveBeenCalled();
 });
 it('still opens a pending tap when the client changes while it is retried (token refresh at launch)',async()=>{
  state.storage.set(SAVED,JSON.stringify({target:tap(freezer,'7c4c52b0-e628-4ce7-9417-5622b0628615'),savedAt:Date.now()-60_000}));
  render(42);render(42,vi.fn(read));   // the first client is replaced before its retry finishes
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));await new Promise(r=>setTimeout(r,100));
  expect(opened()).toEqual(['贈送冷凍庫與庫板3塊']);
 });
 it("keeps this account's saved tap when another account's notice is tapped before sign-in finishes",async()=>{
  state.storage.set(SAVED,JSON.stringify({target:ask(leadA,'7c4c52b0-e628-4ce7-9417-5622b0628615'),savedAt:Date.now()-60_000}));
  state.last={notification:{request:{content:{data:ask(leadB,'3c4c52b0-e628-4ce7-9417-5622b0628615',43)}}}};
  render(undefined);await new Promise(r=>setTimeout(r,50));
  render(42);
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1));
  expect(onOpen.mock.calls[0][0]).toMatchObject({kind:'source',context:{id:leadA}});
 });
 it("does not let a replaced client's late 404 end the retry of the new client",async()=>{
  state.storage.set(SAVED,JSON.stringify({target:ask(leadA,'7c4c52b0-e628-4ce7-9417-5622b0628615'),savedAt:Date.now()-60_000}));
  render(42,vi.fn(async()=>{await new Promise(r=>setTimeout(r,120));throw new ApiError(404);}));   // the old client answers late
  await new Promise(r=>setTimeout(r,40));render(42,vi.fn(read));   // a new client takes over meanwhile
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1),{timeout:2000});
  expect(onOpen.mock.calls[0][0]).toMatchObject({kind:'source',context:{id:leadA}});
 });
 it("stops a retry started for the previous account; the new account's own pending tap opens",async()=>{
  state.storage.set(SAVED,JSON.stringify({target:ask(leadA,'7c4c52b0-e628-4ce7-9417-5622b0628615'),savedAt:Date.now()-60_000}));
  state.storage.set('wishlist.push.v1.synthetic-scope.target.43',JSON.stringify({target:ask(leadB,'3c4c52b0-e628-4ce7-9417-5622b0628615',43),savedAt:Date.now()-60_000}));
  state.readDelay=80;render(42);   // account 42's retry is still reading
  await new Promise(r=>setTimeout(r,20));render(43);   // account 43 signs in
  await vi.waitFor(()=>expect(onOpen).toHaveBeenCalledTimes(1),{timeout:2000});await new Promise(r=>setTimeout(r,150));
  expect(api).not.toHaveBeenCalledWith('/notifications/source-target/'+leadA);
  expect(onOpen.mock.calls.map(([t])=>t.context?.id)).toEqual([leadB]);
 });
});
