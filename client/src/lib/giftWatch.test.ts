import {describe,expect,it} from 'vitest';
import {GIFT_TYPES,GIFT_ZONE,giftRoundLine,parseGiftWatch} from './giftWatch';
import {productPrice} from './discovery';
import {giftZone} from '../../../server/src/lib/discoveryCatalog';

describe('贈物通知 on the Web',()=>{
  it('offers exactly the types of the server’s 贈物專區, in its order and words',()=>{
    expect(GIFT_ZONE).toBe(giftZone.id);
    expect(GIFT_TYPES).toEqual(giftZone.children);
  });
  it('accepts only the whole six-field answer (auto-ask has no limit) and keeps the zone order',()=>{
    const ok={types:['kids','home'],email:true,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T10:00:00.000Z',autoAsk:true};
    expect(parseGiftWatch(ok)).toEqual({...ok,types:['home','kids']});
    const older={...ok,askPerDay:2,askedToday:1,allowance:{premium:false,freeRemaining:2,freeWeeklyLimit:3,resetsAt:'2026-12-06T16:00:00.000Z'}};
    for(const bad of [null,[],{...ok,types:['gifts']},{...ok,pushDevices:-1},{...ok,email:'no'},{...ok,autoAsk:undefined},older,{...ok,extra:1},{types:[],email:false,emailAvailable:false,pushDevices:0,updatedAt:null}])
      expect(()=>parseGiftWatch(bad)).toThrow();
  });
  it('says where a room stands in a gift round, without guessing numbers or mentioning an allowance',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(giftRoundLine({status:'WON',entrants:3})).toMatch(/^你抽中了/);
    expect(giftRoundLine({status:'NOT_DRAWN',entrants:3})).toContain('共 3 人');
    expect(giftRoundLine({status:'QUEUED',entrants:null})).toBe('已排隊，贈送者答應給之後會抽籤。');
    expect(giftRoundLine({status:'QUEUED_AFTER_DRAW',entrants:null})).toBe('已有人排隊，這次沒有幫你代問。');
    for(const status of ['WON','NOT_DRAWN','QUEUED','QUEUED_AFTER_DRAW'])expect(giftRoundLine({status,entrants:1})).not.toMatch(/重試|稍後再試|再試一次|額度/);
  });
  it('shows a giveaway as 免費贈送 wherever a product price is shown',()=>{
    expect(productPrice({price:0,currency:'TWD',priceText:'免費贈送'})).toMatch(/^(免費贈送|Free)$/);
    expect(productPrice({price:null,currency:null,priceText:''},'?')).toBe('?');
  });
});
