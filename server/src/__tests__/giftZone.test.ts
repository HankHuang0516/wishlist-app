// 贈物專區 and 贈物通知 (Hank 2026-11-30): what is a giveaway, where it is listed, and what the notices say.
import { classifyDiscovery, discoveryCatalog, giftTypes, giftZone, givenAway, sourcePrice } from '../lib/discoveryCatalog';
import { giftTypeLabel, giftPushText } from '../lib/giftNotice';
import { giftEmail, giftWatchInput } from '../lib/giftWatch';
import { productPriceLabel } from '../lib/shareMeta';

describe('贈物專區', () => {
  it('is a main category before 其他商品 whose sub-categories are the product categories', () => {
    expect(discoveryCatalog.map(c => c.id).slice(-2)).toEqual(['gifts', 'other']);
    expect(giftZone).toMatchObject({ id: 'gifts', label: '贈物專區' });
    expect(giftTypes).toEqual(discoveryCatalog.filter(c => c.id !== 'gifts').map(c => c.id));
    expect(giftZone.children.find(c => c.id === 'home')?.label).toBe('家具家居');
  });
  it('lists a giveaway in the zone under its own category, and everything else where it was', () => {
    expect(classifyDiscovery('IKEA 三人座沙發', null, true)).toMatchObject({ mainId: 'gifts', subId: 'home', method: 'TITLE_RULE' });
    expect(classifyDiscovery('IKEA 三人座沙發')).toMatchObject({ mainId: 'home', subId: 'furniture' });
    expect(classifyDiscovery('一些雜物', null, true)).toMatchObject({ mainId: 'gifts', subId: 'other', method: 'UNCLASSIFIED' });
    expect(classifyDiscovery('其他東西', 'electronics', true)).toMatchObject({ mainId: 'gifts', subId: 'electronics' });
  });
  it('a giveaway is a price of exactly 0; 1 元 and unstated prices are not', () => {
    for (const price of [0, '0', '0.00']) expect(givenAway(price)).toBe(true);
    for (const price of [1, '1', null, undefined, '', 0.5]) expect(givenAway(price)).toBe(false);
  });
  it('reads a source that gives the product away as a price of 0, whatever its currency line says', () => {
    for (const priceText of ['免費贈送', '原貼文標示 免費贈送；需自取。', '贈送（限自取）', '免費', '0 元', '0元免費贈送', '免費索取'])
      expect(sourcePrice({ priceText, currencyStatus: '原貼文未標幣別' })).toMatchObject({ price: 0, currency: 'TWD' });
    for (const priceText of ['免費運費', '贈品', '滿額贈品 250 元', '1 元', '免費贈送 + 運費 60'])
      expect(sourcePrice({ priceText, currencyStatus: 'TWD' }).price === 0).toBe(false);
  });
  it('shows a giveaway as 免費贈送 in shared links', () => {
    expect(productPriceLabel({ price: 0, currency: 'TWD', priceText: '' })).toBe('免費贈送');
    expect(productPriceLabel({ price: 120, currency: 'TWD', priceText: '' })).toBe('NT$ 120');
  });
});

describe('贈物通知', () => {
  it('takes every followed type at once, in catalogue order, and refuses anything else', () => {
    expect(giftWatchInput({ types: ['kids', 'home'], email: true })).toEqual({ types: ['home', 'kids'], email: true });
    expect(giftWatchInput({ types: [], email: false })).toEqual({ types: [], email: false });
    for (const body of [{ types: ['gifts'], email: false }, { types: ['home', 'home'], email: false }, { types: ['home'] }, { types: 'home', email: false },
      { types: ['home'], email: 'yes' }, { types: ['home'], email: false, extra: 1 }, null, []])
      expect(() => giftWatchInput(body)).toThrow();
  });
  it('a push names the gift when there is one and counts them when there are more', () => {
    expect(giftTypeLabel('kids')).toBe('親子育兒');
    expect(giftPushText(1, { type: 'home', title: '三人座沙發' })).toBe('贈物專區有新的家具家居：三人座沙發');
    expect(giftPushText(3, { type: 'home', title: '三人座沙發' })).toBe('贈物專區有 3 件你關注的新贈物，包括「三人座沙發」');
    expect([...giftPushText(1, { type: 'home', title: '長'.repeat(80) })].length).toBeLessThan(60);
  });
  it('an email lists the newest gifts first with links, escapes titles and says how to stop', () => {
    const at = new Date('2026-11-30T10:00:00Z');
    const arrivals = [{ productKey: 'listing:a', type: 'home', title: '舊沙發', detailPath: '/listings/a', arrivedAt: at },
      { productKey: 'source:b', type: 'kids', title: '<b>嬰兒床</b>', detailPath: '/explore?view=source-leads&source=b', arrivedAt: at }];
    const { subject, html } = giftEmail(arrivals, ['home', 'kids']);
    expect(subject).toBe('贈物專區有 2 件你關注的新贈物');
    expect(html.indexOf('嬰兒床')).toBeLessThan(html.indexOf('舊沙發'));
    expect(html).toContain('&lt;b&gt;嬰兒床&lt;/b&gt;');
    expect(html).not.toContain('<b>嬰兒床');
    expect(html).toContain('/listings/a');
    expect(html).toContain('/settings/notifications');
    expect(html).toContain('家具家居、親子育兒');
  });
});
