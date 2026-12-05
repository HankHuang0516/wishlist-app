import { describe, expect, it } from 'vitest';
import { chooseCondition, conditionChoice, giftPrice, isConditionChoice } from '../../shared/listingGiftChoice';
import { buildListingBody, emptyListingForm } from '../listingForm';

// 刊登好物的「贈物」選項（Hank 2026-12-05 選了「新舊狀態多一個贈物」）: no new field, a price of 0 is the giveaway.
describe('listing gift choice', () => {
  it('shows 贈物 for a price of 0 and the stored condition otherwise', () => {
    expect(conditionChoice({ condition: 'USED', price: '0' })).toBe('GIFT');
    expect(conditionChoice({ condition: 'NEW', price: '0.00' })).toBe('GIFT');
    expect(conditionChoice({ condition: 'NEW', price: '' })).toBe('NEW');
    expect(conditionChoice({ condition: 'USED', price: '10' })).toBe('USED');
    for (const price of ['0', '00', '0.0', '0.00', ' 0 ']) expect(giftPrice(price)).toBe(true);
    for (const price of ['', '1', '0.01', '10', '0.000', 'abc']) expect(giftPrice(price)).toBe(false);
  });
  it('picking 贈物 sets the price to 0 and keeps the condition the seller had', () => {
    const form = { ...emptyListingForm, condition: 'NEW' as const, price: '500', title: '合成商品' };
    const gift = chooseCondition(form, 'GIFT');
    expect(gift).toMatchObject({ condition: 'NEW', price: '0', title: '合成商品' });
    expect(form.price).toBe('500');
  });
  it('picking 二手 or 全新 after 贈物 clears the price; otherwise the price stays', () => {
    const gift = { ...emptyListingForm, price: '0' };
    expect(chooseCondition(gift, 'NEW')).toMatchObject({ condition: 'NEW', price: '' });
    expect(chooseCondition({ ...emptyListingForm, price: '300' }, 'NEW')).toMatchObject({ condition: 'NEW', price: '300' });
  });
  it('never sends GIFT as a condition: the server only knows NEW and USED', () => {
    const form = chooseCondition({ ...emptyListingForm, title: '合成商品', description: '合成說明文字', price: '', county: '台北市', district: '中山區', latitude: '25.05', longitude: '121.52' }, 'GIFT');
    const body = buildListingBody(form, '745d5d99-547b-4df7-a417-a43723c34b67', ['745d5d99-547b-4df7-a417-a43723c34b67'], true, new Date('2026-12-05T00:00:00Z'));
    expect(body.condition).toBe('USED'); expect(body.price).toBe(0);
    expect(isConditionChoice('GIFT')).toBe(true); expect(isConditionChoice('REFURBISHED')).toBe(false);
  });
});
