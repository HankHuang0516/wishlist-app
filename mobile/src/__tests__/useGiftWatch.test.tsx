// @vitest-environment jsdom
import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ApiError,type createApi} from '../api';
import {useGiftWatch} from '../useGiftWatch';

const answer=(changes:Record<string,unknown>={})=>({types:['home'],email:false,emailAvailable:true,pushDevices:1,updatedAt:null,autoAsk:false,...changes});
type Call=[string,{method?:string;body?:string}|undefined];
function setup(responses:Array<unknown|Error>){
 const calls:Call[]=[];
 const api=vi.fn(async(path:string,options?:{method?:string;body?:string})=>{calls.push([path,options]);const next=responses.shift();if(next instanceof Error)throw next;return next;});
 const hook=renderHook(()=>useGiftWatch(api as unknown as ReturnType<typeof createApi>,42));
 return {api,calls,hook};
}
const flush=async(ms=0)=>{await act(async()=>{await vi.advanceTimersByTimeAsync(ms);});};
beforeEach(()=>{vi.useFakeTimers();});
afterEach(()=>{cleanup();vi.useRealTimers();});

describe('贈物通知 settings state',()=>{
 it('reads again by itself after a failed read, waiting longer each time',async()=>{
  const {calls,hook}=setup([new TypeError('offline'),new ApiError(503),answer()]);
  await flush();expect(hook.result.current.reading).toBe('rereading');expect(calls).toHaveLength(1);expect(calls[0][0]).toBe('/notifications/gift-watch?v=2');
  await flush(999);expect(calls).toHaveLength(1);await flush(1);expect(calls).toHaveLength(2);
  await flush(1999);expect(calls).toHaveLength(2);await flush(1);expect(calls).toHaveLength(3);
  expect(hook.result.current.reading).toBe('done');expect(hook.result.current.draft?.types).toEqual(['home']);
 });
 it('hides the card on a server without 贈物通知, and stops on an ended session',async()=>{
  const old=setup([new ApiError(404)]);await flush();expect(old.hook.result.current.reading).toBe('unsupported');await flush(60000);expect(old.calls).toHaveLength(1);
  const ended=setup([new ApiError(401)]);await flush();expect(ended.hook.result.current.reading).toBe('signed-out');await flush(60000);expect(ended.calls).toHaveLength(1);
 });
 it('sends the same save again by itself until the server confirms it',async()=>{
  const {calls,hook}=setup([answer(),new TypeError('offline'),answer({types:['home','kids'],autoAsk:true})]);
  await flush();act(()=>{hook.result.current.update({types:['kids','home'],autoAsk:true});});
  let sent=false;act(()=>{sent=hook.result.current.save();});expect(sent).toBe(true);
  await flush();expect(hook.result.current.saving).toBe('resending');expect(hook.result.current.saved).toBeNull();
  await flush(1000);expect(calls).toHaveLength(3);expect(calls[1][1]?.body).toBe(calls[2][1]?.body);expect(calls[2][1]?.method).toBe('PUT');
  expect(calls[2][0]).toBe('/notifications/gift-watch?v=2');expect(JSON.parse(calls[2][1]!.body!)).toEqual({types:['home','kids'],email:false,autoAsk:true});
  expect(hook.result.current.saving).toBe('idle');expect(hook.result.current.saved?.types).toEqual(['home','kids']);
 });
 it('says plainly when the server does not accept the setting, and does not send it again',async()=>{
  const {calls,hook}=setup([answer(),new ApiError(400,'NOTIFICATION_INPUT_REJECTED')]);
  await flush();act(()=>{hook.result.current.update({types:['home','pets'],autoAsk:true});});act(()=>{hook.result.current.save();});
  await flush(60000);expect(hook.result.current.issue).toBe('這個設定沒有被接受，請重新選擇類型後儲存。');expect(hook.result.current.saving).toBe('idle');expect(calls).toHaveLength(2);
  expect(Object.keys(JSON.parse(calls[1][1]!.body!)).sort()).toEqual(['autoAsk','email','types']);expect(hook.result.current.draft?.types).toEqual(['home','pets']);
 });
 it('asks to sign in again when the session ended, with nothing to check before sending',async()=>{
  const {calls,hook}=setup([answer(),new ApiError(401)]);
  await flush();let sent=false;act(()=>{sent=hook.result.current.save();});expect(sent).toBe(true);await flush(60000);
  expect(hook.result.current.issue).toBe('請重新登入後再儲存');expect(calls).toHaveLength(2);
 });
 it('keeps reading again (never shows it) when a server answers with the old per-day and quota shape',async()=>{
  const old=answer({askPerDay:1,askedToday:0,allowance:{premium:false,freeRemaining:3,freeWeeklyLimit:3,resetsAt:'2026-11-30T16:00:00.000Z'}});
  const {calls,hook}=setup([old,answer()]);
  await flush();expect(hook.result.current.reading).toBe('rereading');expect(hook.result.current.watch).toBeNull();
  await flush(1000);expect(calls).toHaveLength(2);expect(hook.result.current.reading).toBe('done');expect(Object.keys(hook.result.current.draft!).sort()).toEqual(['autoAsk','email','types']);
 });
});
