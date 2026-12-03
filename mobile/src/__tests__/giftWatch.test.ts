import {readFileSync} from 'node:fs';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {ApiError,createApi} from '../api';
import {GIFT_TYPES,giftIntroVisible,giftProductKey,giftSaveFailure,giftWatchBody,giftWatchDelay,giftWatchInput,giftWatchSummary,parseGiftWatch,readGiftWatch,saveGiftWatch} from '../giftWatch';

const id='12345678-1234-4234-8234-123456789abc';
// The v2 answer (?v=2): gift asks are unlimited and never use 代問額度, so there is no per-day cap and no allowance.
const answer=()=>({types:['kids','home'],email:false,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T08:00:00.000Z',autoAsk:true});
// What the server still sends without ?v=2, for the shipped 2.0.24 build only.
const oldAnswer=()=>({...answer(),askPerDay:1,askedToday:0,allowance:{premium:false,freeRemaining:3,freeWeeklyLimit:3,resetsAt:'2026-11-30T16:00:00.000Z'}});
afterEach(()=>{vi.unstubAllGlobals();});

describe('贈物通知 settings contract',()=>{
 it('keeps the eleven kinds in catalogue order and reads exactly the six keys of the v2 answer',()=>{
  expect(GIFT_TYPES.map(([id])=>id)).toEqual(['electronics','appliances','home','fashion','kids','outdoors','books','collectibles','beauty','pets','other']);
  const w=parseGiftWatch(answer());
  expect(w).toEqual({types:['home','kids'],email:false,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T08:00:00.000Z',autoAsk:true});
  expect(Object.keys(w).sort()).toEqual(['autoAsk','email','emailAvailable','pushDevices','types','updatedAt']);
  expect(parseGiftWatch({...answer(),updatedAt:null,types:[]}).types).toEqual([]);
 });
 it('rejects anything outside the v2 answer instead of showing it, the old nine-key shape too',()=>{
  expect(()=>parseGiftWatch(oldAnswer())).toThrow();
  const bad:unknown[]=[null,[],{...answer(),extra:1},{...answer(),askPerDay:1},{...answer(),askedToday:0},{...answer(),allowance:oldAnswer().allowance},
   {...answer(),types:['cars']},{...answer(),types:['home','home']},{...answer(),askText:'請問這個還在嗎？'},{...answer(),email:'yes'},{...answer(),autoAsk:'yes'},
   {...answer(),pushDevices:-1},{...answer(),pushDevices:1.5},{...answer(),updatedAt:'soon'}];
  for(const value of bad)expect(()=>parseGiftWatch(value)).toThrow();
  for(const key of Object.keys(answer())){const short:Record<string,unknown>={...answer()};delete short[key];expect(()=>parseGiftWatch(short)).toThrow();}
 });
 it('sends exactly the three keys, kinds in catalogue order, never words of the person own (由 Wishlist 統一代問)',()=>{
  const input={...giftWatchInput(parseGiftWatch(answer())),types:['pets','electronics'] as ('pets'|'electronics')[]};
  expect(giftWatchBody(input)).toEqual({types:['electronics','pets'],email:false,autoAsk:true});
  expect(Object.keys(giftWatchBody(input)).sort()).toEqual(['autoAsk','email','types']);
  expect(Object.keys(giftWatchBody({...input,askText:'加我 LINE',askPerDay:3} as typeof input)).sort()).toEqual(['autoAsk','email','types']);
 });
 it('stops on a setting the server did not accept or an ended session, and sends again by itself otherwise',()=>{
  expect(giftSaveFailure(new ApiError(400,'NOTIFICATION_INPUT_REJECTED'))).toEqual({kind:'stop',message:'這個設定沒有被接受，請重新選擇類型後儲存。'});
  expect(giftSaveFailure(new ApiError(401))).toEqual({kind:'stop',message:'請重新登入後再儲存'});
  for(const error of [new ApiError(503),new ApiError(429,'LIMIT',20),new TypeError('network'),new Error('timeout')])expect(giftSaveFailure(error)).toEqual({kind:'again'});
 });
 it('waits longer each time, never more than about 30 seconds',()=>{
  expect([0,1,2,3,4,5,6,20].map(n=>giftWatchDelay(n))).toEqual([1000,2000,4000,8000,16000,30000,30000,30000]);
  expect(giftWatchDelay(0,12)).toBe(12000);expect(giftWatchDelay(0,3600)).toBe(30000);
 });
 it('sums up what was saved without a per-day number (auto-ask is unlimited)',()=>{
  expect(giftWatchSummary(parseGiftWatch(answer()))).toBe('已關注 家具家居、親子育兒 · 自動代問');
  expect(giftWatchSummary({types:['home'],autoAsk:false})).toBe('已關注 家具家居');
  expect(giftWatchSummary({types:[],autoAsk:true})).toBe('已儲存：目前沒有關注任何贈物類型');
 });
 it('reads a gift push product key only in the agreed forms',()=>{
  expect(giftProductKey('source:'+id)).toEqual({kind:'source',id});expect(giftProductKey('listing:'+id)).toEqual({kind:'listing',id});expect(giftProductKey('external:'+id)).toEqual({kind:'external',id});
  for(const value of ['source:'+id+'/x','seller:'+id,'source:../'+id,'source:',id,7,null])expect(giftProductKey(value)).toBeNull();
 });
 it('PUTs exactly autoAsk, email and types to ?v=2, and shows plain words when the server does not accept them',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,status:400,headers:new Headers(),json:async()=>({errorCode:'NOTIFICATION_INPUT_REJECTED',error:'private-detail'})}));
  const api=createApi('https://wishlist.example',()=>'token');
  const rejected=await saveGiftWatch(api,giftWatchInput(parseGiftWatch(answer()))).catch(e=>e);expect(giftSaveFailure(rejected)).toEqual({kind:'stop',message:'這個設定沒有被接受，請重新選擇類型後儲存。'});
  const fetchMock=vi.mocked(fetch);expect(fetchMock.mock.calls[0][0]).toBe('https://wishlist.example/api/notifications/gift-watch?v=2');expect(fetchMock.mock.calls[0][1]?.method).toBe('PUT');
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({types:['home','kids'],email:false,autoAsk:true});
 });
 it('reads ?v=2 and does not show the old answer if a server sends it anyway',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce({ok:true,status:200,headers:new Headers(),json:async()=>answer()}).mockResolvedValueOnce({ok:true,status:200,headers:new Headers(),json:async()=>oldAnswer()}));
  const api=createApi('https://wishlist.example',()=>'token');
  expect((await readGiftWatch(api)).autoAsk).toBe(true);await expect(readGiftWatch(api)).rejects.toThrow();
  const fetchMock=vi.mocked(fetch);expect(fetchMock.mock.calls.map(call=>call[0])).toEqual(['https://wishlist.example/api/notifications/gift-watch?v=2','https://wishlist.example/api/notifications/gift-watch?v=2']);
  expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
 });
 it('never offers the person a retry, a per-day cap or a quota in the new 贈物 wording',()=>{
  const read=(file:string)=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
  const settings=read('NotificationSettingsScreen.tsx'),discovery=read('NativeDiscovery.tsx');
  const sections=[read('giftWatch.ts'),read('useGiftWatch.ts'),settings.slice(settings.indexOf('function GiftWatchCard'),settings.indexOf('const gs=')),discovery.slice(discovery.indexOf('s.giftCard'),discovery.indexOf('s.resultRow'))];
  for(const text of sections){expect(text.length).toBeGreaterThan(100);expect(text).not.toMatch(/重試|稍後再試|再試一次/);}
  // Auto-ask has no words of the person's own any more: no field, no counter, no askText.
  for(const text of sections.slice(0,3))expect(text).not.toMatch(/askText|TextInput|代問內容/);
  expect(sections[2]).toContain('由 Wishlist 統一幫你向贈送者表示想索取');expect(sections[3]).toContain('也可以讓 Wishlist 立刻統一幫你代問。');
  // Gift asks are unlimited and use no 代問額度: no per-day choice and no remaining-quota note is left in the code or the card.
  for(const text of sections.slice(0,3))expect(text).not.toMatch(/askPerDay|askedToday|allowance|每天最多|代問額度已退回|本週還有/);
  expect(sections[2]).toContain('不限次數，也不用代問額度');
 });
});

describe('贈物專區 intro card',()=>{
 it('goes to visitors and to people who follow no gift kind, never to a follower or while the setting is being read',()=>{
  expect(giftIntroVisible(null,null)).toBe(true);
  expect(giftIntroVisible(42,false)).toBe(true);
  expect(giftIntroVisible(42,true)).toBe(false);
  expect(giftIntroVisible(42,null)).toBe(false);
 });
 it('discovery reads the setting again after 通知設定 closes and keeps the safety line in the 說明 sheet',()=>{
  const discovery=readFileSync(new URL('../NativeDiscovery.tsx',import.meta.url),'utf8'),app=readFileSync(new URL('../../App.tsx',import.meta.url),'utf8');
  expect(discovery).toMatch(/giftIntroVisible\(userId,giftFollowing\)/);
  expect(discovery).toMatch(/\[api,userId,filters\.main,active,giftWatchEpoch\]/);
  expect(discovery).toMatch(/sheet==='information'&&<>\{filters\.main===GIFT_ZONE&&<><Text style=\{s\.label\}>贈物面交/);
  expect(app).toMatch(/onRequestClose=\{closeNotificationSettings\}[^\n]*onClose=\{closeNotificationSettings\}/);
 });
});
