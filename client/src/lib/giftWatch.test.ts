import {describe,expect,it} from 'vitest';
import {GIFT_TYPES,GIFT_ZONE,parseGiftWatch} from './giftWatch';
import {productPrice} from './discovery';
import {giftZone} from '../../../server/src/lib/discoveryCatalog';

describe('贈物通知 on the Web',()=>{
  it('offers exactly the types of the server’s 贈物專區, in its order and words',()=>{
    expect(GIFT_ZONE).toBe(giftZone.id);
    expect(GIFT_TYPES).toEqual(giftZone.children);
  });
  it('accepts only a whole, known answer and keeps the zone order',()=>{
    expect(parseGiftWatch({types:['kids','home'],email:true,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T10:00:00.000Z'})).toEqual({types:['home','kids'],email:true,emailAvailable:true,pushDevices:1,updatedAt:'2026-11-30T10:00:00.000Z'});
    for(const bad of [null,{types:['gifts'],email:false,emailAvailable:false,pushDevices:0,updatedAt:null},{types:[],email:false,emailAvailable:false,pushDevices:-1,updatedAt:null},{types:[],email:'no',emailAvailable:false,pushDevices:0,updatedAt:null}])
      expect(()=>parseGiftWatch(bad)).toThrow();
  });
  it('shows a giveaway as 免費贈送 wherever a product price is shown',()=>{
    expect(productPrice({price:0,currency:'TWD',priceText:'免費贈送'})).toMatch(/^(免費贈送|Free)$/);
    expect(productPrice({price:null,currency:null,priceText:''},'?')).toBe('?');
  });
});
