import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {sourceLeadText,sourceLeadRoutingReason} from './sourceLeadCopy';
let originalLocale:string|null;
beforeEach(()=>{originalLocale=localStorage.getItem('user-locale');localStorage.setItem('user-locale','en-US')});
afterEach(()=>{vi.restoreAllMocks();if(originalLocale===null)localStorage.removeItem('user-locale');else localStorage.setItem('user-locale',originalLocale)});
describe('closed source-lead UI copy preserves source evidence',()=>{
 it('interpolates original titles literally and defaults to English when locale storage is unavailable',()=>{
  expect(sourceLeadText('查看 {title}',{title:'原商品 {title} $&'})).toBe('View 原商品 {title} $&');
  vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('storage unavailable')});expect(sourceLeadText('附近二手商品地圖')).toBe('Second-hand items near you');
 });
 it('says how far contacting the seller has come in plain words, and leaves a reviewer\'s own words alone',()=>{
  expect(sourceLeadRoutingReason()).toBe('We are still confirming how to reach the seller.');
  expect(sourceLeadRoutingReason({status:'UNVERIFIED',reason:'賣家的聯絡方式還在確認。',checkedAt:null})).toBe('We are still confirming how to reach the seller.');
  expect(sourceLeadRoutingReason({status:'VERIFIED',reason:'賣家的聯絡方式已確認，每次轉達前還會再確認一次。',checkedAt:new Date().toISOString()})).toContain('check again before passing on');
  for(const reason of ['原人工核對文字 {reason} $&','toString'])expect(sourceLeadRoutingReason({status:'UNAVAILABLE',reason,checkedAt:new Date().toISOString()})).toBe(reason);
 });
});
