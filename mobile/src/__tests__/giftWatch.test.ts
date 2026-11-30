import {readFileSync} from 'node:fs';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {ApiError,createApi} from '../api';
import {GIFT_TYPES,giftAllowanceText,giftProductKey,giftSaveFailure,giftWatchBody,giftWatchDelay,giftWatchInput,giftWatchSummary,parseGiftWatch,saveGiftWatch} from '../giftWatch';

const id='12345678-1234-4234-8234-123456789abc';
const answer=()=>({types:['kids','home'],email:false,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T08:00:00.000Z',autoAsk:true,askPerDay:1,askedToday:0,allowance:{premium:false,freeRemaining:3,freeWeeklyLimit:3,resetsAt:'2026-11-30T16:00:00.000Z'}});
afterEach(()=>{vi.unstubAllGlobals();});

describe('贈物通知 settings contract',()=>{
 it('keeps the eleven kinds in catalogue order and reads the agreed answer',()=>{
  expect(GIFT_TYPES.map(([id])=>id)).toEqual(['electronics','appliances','home','fashion','kids','outdoors','books','collectibles','beauty','pets','other']);
  const w=parseGiftWatch(answer());expect(w.types).toEqual(['home','kids']);expect(w.askPerDay).toBe(1);expect(w.allowance.freeRemaining).toBe(3);
  expect(parseGiftWatch({...answer(),updatedAt:null,types:[]}).types).toEqual([]);
 });
 it('rejects anything outside the agreed answer instead of showing it',()=>{
  const bad:unknown[]=[null,[],{...answer(),extra:1},{...answer(),types:['cars']},{...answer(),types:['home','home']},{...answer(),askPerDay:4},{...answer(),askPerDay:'1'},
   {...answer(),askText:'請問這個還在嗎？'},{...answer(),email:'yes'},{...answer(),pushDevices:-1},{...answer(),updatedAt:'soon'},{...answer(),askedToday:1.5},
   {...answer(),allowance:{...answer().allowance,freeRemaining:4}},{...answer(),allowance:{...answer().allowance,extra:true}},{...answer(),allowance:null}];
  for(const value of bad)expect(()=>parseGiftWatch(value)).toThrow();
  const {allowance:_allowance,...withoutAllowance}=answer();expect(()=>parseGiftWatch(withoutAllowance)).toThrow();
  const {askPerDay:_askPerDay,...withoutPerDay}=answer();expect(()=>parseGiftWatch(withoutPerDay)).toThrow();
 });
 it('sends exactly the four keys, kinds in catalogue order, never words of the person own (由 Wishlist 統一代問)',()=>{
  const input={...giftWatchInput(parseGiftWatch(answer())),types:['pets','electronics'] as ('pets'|'electronics')[]};
  expect(giftWatchBody(input)).toEqual({types:['electronics','pets'],email:false,autoAsk:true,askPerDay:1});
  expect(Object.keys(giftWatchBody(input)).sort()).toEqual(['askPerDay','autoAsk','email','types']);
  expect(Object.keys(giftWatchBody({...input,askText:'加我 LINE'} as typeof input)).sort()).toEqual(['askPerDay','autoAsk','email','types']);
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
 it('says only numbers it read: the remaining allowance, or unlimited for 尊榮版',()=>{
  expect(giftAllowanceText(parseGiftWatch(answer()).allowance)).toBe('每次自動代問用掉 1 次代問額度。本週還有 3 次，週一 00:00 重置；尊榮版不限次數。額度用完就只通知、不代問。');
  const premium=giftAllowanceText({premium:true,freeRemaining:0,freeWeeklyLimit:3,resetsAt:'2026-11-30T16:00:00.000Z'});expect(premium).toContain('尊榮版不限次數');expect(premium).not.toMatch(/\d+ 次，/);
  expect(giftWatchSummary(parseGiftWatch(answer()))).toBe('已關注 家具家居、親子育兒 · 自動代問每天 1 件');
  expect(giftWatchSummary({types:['home'],autoAsk:false,askPerDay:3})).toBe('已關注 家具家居');
 });
 it('reads a gift push product key only in the agreed forms',()=>{
  expect(giftProductKey('source:'+id)).toEqual({kind:'source',id});expect(giftProductKey('listing:'+id)).toEqual({kind:'listing',id});expect(giftProductKey('external:'+id)).toEqual({kind:'external',id});
  for(const value of ['source:'+id+'/x','seller:'+id,'source:../'+id,'source:',id,7,null])expect(giftProductKey(value)).toBeNull();
 });
 it('PUTs exactly askPerDay, autoAsk, email and types, and shows plain words when the server does not accept them',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,status:400,headers:new Headers(),json:async()=>({errorCode:'NOTIFICATION_INPUT_REJECTED',error:'private-detail'})}));
  const api=createApi('https://wishlist.example',()=>'token');
  const rejected=await saveGiftWatch(api,giftWatchInput(parseGiftWatch(answer()))).catch(e=>e);expect(giftSaveFailure(rejected)).toEqual({kind:'stop',message:'這個設定沒有被接受，請重新選擇類型後儲存。'});
  const fetchMock=vi.mocked(fetch);expect(fetchMock.mock.calls[0][0]).toBe('https://wishlist.example/api/notifications/gift-watch');expect(fetchMock.mock.calls[0][1]?.method).toBe('PUT');
  expect(Object.keys(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).sort()).toEqual(['askPerDay','autoAsk','email','types']);
 });
 it('never offers the person a retry in the new 贈物 wording',()=>{
  const read=(file:string)=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
  const settings=read('NotificationSettingsScreen.tsx'),discovery=read('NativeDiscovery.tsx');
  const sections=[read('giftWatch.ts'),read('useGiftWatch.ts'),settings.slice(settings.indexOf('function GiftWatchCard'),settings.indexOf('const gs=')),discovery.slice(discovery.indexOf('s.giftCard'),discovery.indexOf('s.resultRow'))];
  for(const text of sections){expect(text.length).toBeGreaterThan(100);expect(text).not.toMatch(/重試|稍後再試|再試一次/);}
  // Auto-ask has no words of the person's own any more: no field, no counter, no askText.
  for(const text of sections.slice(0,3))expect(text).not.toMatch(/askText|TextInput|代問內容/);
  expect(sections[2]).toContain('由 Wishlist 統一幫你向贈送者表示想索取');expect(sections[3]).toContain('也可以讓 Wishlist 立刻統一幫你代問。');
 });
});
