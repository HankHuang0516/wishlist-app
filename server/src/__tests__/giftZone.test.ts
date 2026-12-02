// 贈物專區 and 贈物通知 (Hank 2026-11-30): what is a giveaway, where it is listed, and what the notices say.
import { classifyDiscovery, discoveryCatalog, giftTypes, giftZone, givenAway, sourcePrice } from '../lib/discoveryCatalog';
import { giftTypeLabel, giftPushText, productPagePath } from '../lib/giftNotice';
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
  it('an email lists the newest gifts first, each linked to its own product page, escapes titles and says how to stop', () => {
    const at = new Date('2026-11-30T10:00:00Z'), a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222', c = '33333333-3333-4333-8333-333333333333';
    // detailPath is the catalogue's internal explore query: never a link (Hank 2026-12-01: 「探索連結參數不正確」).
    const arrivals = [{ productKey: 'listing:' + a, type: 'home', title: '舊沙發', detailPath: '/listings/' + a, arrivedAt: at },
      { productKey: 'source:' + b, type: 'kids', title: '<b>嬰兒床</b>', detailPath: '/explore?view=source-leads&source=' + b + '&presentation=1&photos=2&approximate=1&unlocated=1', arrivedAt: at },
      { productKey: 'external:' + c, type: 'books', title: '童書', detailPath: '/explore?view=external&external=' + c, arrivedAt: at }];
    const { subject, html } = giftEmail(arrivals, ['home', 'kids']);
    expect(subject).toBe('贈物專區有 3 件你關注的新贈物');
    expect(html.indexOf('嬰兒床')).toBeLessThan(html.indexOf('舊沙發'));
    expect(html).toContain('&lt;b&gt;嬰兒床&lt;/b&gt;');
    expect(html).not.toContain('<b>嬰兒床');
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(m => new URL(m[1].replace(/&amp;/g, '&')));
    expect(links.map(u => u.pathname + u.search)).toEqual(['/products/external/' + c, '/products/source/' + b, '/listings/' + a, '/settings/notifications']);
    expect(html).not.toContain('view=');
    expect(html).toContain('家具家居、親子育兒');
  });
  it('the page of a product is the address a share uses; anything else has none', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect([productPagePath('source:' + id), productPagePath('external:' + id), productPagePath('listing:' + id)]).toEqual(['/products/source/' + id, '/products/external/' + id, '/listings/' + id]);
    for (const k of ['source:b', 'line:' + id, 'source:' + id + '/x', '', 'source:']) expect(productPagePath(k)).toBeNull();
  });
});

describe('新贈物自動代問 and gift rounds', () => {
  const { queueSentence } = require('../lib/sourcePublicComment');
  const { giftRoundText } = require('../lib/giftNotice');
  const { testBuyer } = require('../lib/giftRound');
  it('asks a gift in Wishlist\'s own words, saying how many want it and how many by auto-ask, as it is', () => {
    const { publicCommentText } = require('../lib/sourcePublicComment');
    expect(queueSentence({ askers: 3, auto: 3 })).toBe('目前有 3 位 Wishlist 使用者透過自動代問想索取，若您願意贈送，我們會抽籤選出一位。');
    expect(queueSentence({ askers: 3, auto: 1 })).toBe('目前有 3 位 Wishlist 使用者想索取（其中 1 位是自動代問），若您願意贈送，我們會抽籤選出一位。');
    expect(queueSentence({ askers: 2, auto: 0 })).toBe('目前有 2 位 Wishlist 使用者想索取，若您願意贈送，我們會抽籤選出一位。');
    expect(queueSentence({ askers: 1, auto: 1 })).toBe('有 1 位 Wishlist 使用者透過自動代問想索取，若您願意贈送，請回覆告訴我們。');
    expect(queueSentence({ askers: 1, auto: 0 })).toBe('有 1 位 Wishlist 使用者想索取，若您願意贈送，請回覆告訴我們。');
    expect(publicCommentText('來源線索：書桌', ['可以寄送嗎？我在台南'], { askers: 2, auto: 1 })).toBe('您好，請問「書桌」還在嗎？目前有 2 位 Wishlist 使用者想索取（其中 1 位是自動代問），若您願意贈送，我們會抽籤選出一位。謝謝。');
    expect(publicCommentText('書桌', ['可以寄送嗎'])).toBe('您好，請問「書桌」還在嗎？有買家想問：「可以寄送嗎」謝謝。');
  });
  it('takes auto-ask without a limit (Wishlist writes the words); still takes the 2.0.862 two-field and 2.0.863 four-field forms', () => {
    expect(giftWatchInput({ types: ['home'], email: false, autoAsk: true })).toEqual({ types: ['home'], email: false, autoAsk: true });
    // Web 2.0.863 / App 2.0.24 still send how many a day; it is accepted and limits nothing.
    expect(giftWatchInput({ types: ['home'], email: false, autoAsk: true, askPerDay: 2 })).toEqual({ types: ['home'], email: false, autoAsk: true });
    expect(giftWatchInput({ types: ['home'], email: false })).toEqual({ types: ['home'], email: false });
    for (const patch of [{ askPerDay: 4 }, { askPerDay: 0 }, { autoAsk: 'yes' }])
      expect(() => giftWatchInput({ types: ['home'], email: false, autoAsk: true, askPerDay: 1, ...patch })).toThrow();
    expect(() => giftWatchInput({ types: ['home'], email: false, autoAsk: true, askText: '還在嗎', askPerDay: 1 })).toThrow();
    expect(() => giftWatchInput({ types: ['home'], email: false, askPerDay: 1 })).toThrow();
    expect(() => giftWatchInput({ types: ['home'], email: false, autoAsk: 'yes' })).toThrow();
  });
  it('a gift notice says when it asked, and a round notice says where the room stands', () => {
    expect(giftPushText(1, { type: 'home', title: '書桌' }, 1)).toBe('贈物專區有新的家具家居：書桌。已送出代問請求');
    expect(giftPushText(3, { type: 'home', title: '書桌' }, 2)).toBe('贈物專區有 3 件你關注的新贈物，包括「書桌」，已幫你送出 2 件代問請求');
    const draw = { winner: 'a', entrants: ['a', 'b', 'c'], drawnAt: '2026-11-30T10:00:00.000Z' };
    expect(giftRoundText('來源線索：書桌', { id: 'a', delivery: { giftDraw: draw } })).toBe('你抽中了「書桌」！打開 Wishlist 看贈送者的回覆，盡快聯絡取件。');
    expect(giftRoundText('書桌', { id: 'b', delivery: { giftDraw: draw } })).toBe('「書桌」這次沒抽中，共 3 人排隊。');
    expect(giftRoundText('書桌', { id: 'd', delivery: { giftLate: { at: 'x' } } })).toBe('「書桌」已有人排隊，贈送者已選好人，這次沒有幫你代問。');
    expect(giftRoundText('書桌', { id: 'b', delivery: { giftRound: { primary: 'a' } } })).toBe('「書桌」已有人排隊，已幫你加入抽籤；贈送者答應給之後會抽出一位。');
    expect(giftRoundText('書桌', { id: 'x', delivery: null })).toBeNull();
  });
  it('a test buyer is a QA account or one named in TEST_BUYER_USER_IDS (Hank 2026-12-03: his own account, never sent)', () => {
    const saved = process.env.TEST_BUYER_USER_IDS;
    try {
      delete process.env.TEST_BUYER_USER_IDS;
      expect(testBuyer({ id: 4001, email: 'someone@gmail.com', name: '一般' })).toBe(false);
      expect(testBuyer({ id: 4002, email: 'qa@example.invalid', name: '一般' })).toBe(true);
      process.env.TEST_BUYER_USER_IDS = ' 12, 4001 ';
      expect(testBuyer({ id: 4001, email: 'someone@gmail.com', name: '一般' })).toBe(true);
      expect(testBuyer({ id: 400, email: 'someone@gmail.com', name: '一般' })).toBe(false);
      expect(testBuyer({ email: 'someone@gmail.com', name: '一般' })).toBe(false);
      expect(testBuyer(null)).toBe(false);
    } finally { if (saved === undefined) delete process.env.TEST_BUYER_USER_IDS; else process.env.TEST_BUYER_USER_IDS = saved; }
  });
});
