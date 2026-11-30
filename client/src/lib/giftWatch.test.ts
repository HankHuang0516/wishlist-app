import {describe,expect,it} from 'vitest';
import {GIFT_TYPES,GIFT_ZONE,giftAllowanceNote,giftRoundLine,parseGiftWatch} from './giftWatch';
import {productPrice} from './discovery';
import {giftZone} from '../../../server/src/lib/discoveryCatalog';

describe('贈物通知 on the Web',()=>{
  it('offers exactly the types of the server’s 贈物專區, in its order and words',()=>{
    expect(GIFT_ZONE).toBe(giftZone.id);
    expect(GIFT_TYPES).toEqual(giftZone.children);
  });
  it('accepts only a whole, known answer and keeps the zone order',()=>{
    const ok={types:['kids','home'],email:true,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T10:00:00.000Z',autoAsk:true,askText:'還在嗎？',askPerDay:2,askedToday:1,allowance:{premium:false,freeRemaining:2,freeWeeklyLimit:3,resetsAt:'2026-12-06T16:00:00.000Z'}};
    expect(parseGiftWatch(ok)).toEqual({...ok,types:['home','kids']});
    for(const bad of [null,{...ok,types:['gifts']},{...ok,pushDevices:-1},{...ok,email:'no'},{...ok,askPerDay:4},{...ok,allowance:undefined},{types:[],email:false,emailAvailable:false,pushDevices:0,updatedAt:null}])
      expect(()=>parseGiftWatch(bad)).toThrow();
  });
  it('says what auto-ask costs and where a room stands in a gift round, without guessing numbers',()=>{
    localStorage.setItem('user-locale','zh-TW');
    expect(giftAllowanceNote({premium:false,freeRemaining:2,freeWeeklyLimit:3,resetsAt:''})).toContain('本週還有 2 次');
    expect(giftAllowanceNote({premium:true,freeRemaining:0,freeWeeklyLimit:3,resetsAt:''})).toContain('尊榮版不限次數');
    expect(giftRoundLine({status:'WON',entrants:3})).toMatch(/^你抽中了/);
    expect(giftRoundLine({status:'NOT_DRAWN',entrants:3})).toContain('共 3 人');
    expect(giftRoundLine({status:'QUEUED',entrants:null})).toBe('已排隊，贈送者答應給之後會抽籤。');
    expect(giftRoundLine({status:'QUEUED_AFTER_DRAW',entrants:null})).toContain('額度已退回');
    for(const line of [giftRoundLine({status:'WON',entrants:1}),giftAllowanceNote({premium:false,freeRemaining:0,freeWeeklyLimit:3,resetsAt:''})])expect(line).not.toMatch(/重試|稍後再試|再試一次/);
  });
  it('shows a giveaway as 免費贈送 wherever a product price is shown',()=>{
    expect(productPrice({price:0,currency:'TWD',priceText:'免費贈送'})).toMatch(/^(免費贈送|Free)$/);
    expect(productPrice({price:null,currency:null,priceText:''},'?')).toBe('?');
  });
});
