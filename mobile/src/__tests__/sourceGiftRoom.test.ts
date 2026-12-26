import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceContactText, sourceRelayIntro } from '../sourceContactCopy';
import { sourceLeadIsGift, sourcePriceLabel } from '../sourceGift';
// Asking about a gift has no limit and uses no inquiry allowance, and Wishlist asks in its own words (Hank 2026-11-30).
describe('a giveaway inquiry room', () => {
  it('knows a giveaway from its price line', () => {
    for (const priceText of ['免費贈送', '免費贈送（自取）', '0 元', '贈送', '原貼文標示 0 元']) expect(sourceLeadIsGift({ priceText })).toBe(true);
    for (const priceText of ['原貼文標示 900 元', '售價待詢問', '', '免運 350 元']) expect(sourceLeadIsGift({ priceText })).toBe(false);
  });
  it('does not promise to quote the person, and shows no weekly allowance', () => {
    const intro = sourceRelayIntro('https://www.dcard.tw/f/x/p/1', true);
    expect(intro).toContain('不附你寫的文字');
    expect(intro).not.toContain('附上你寫的問題原文');
    expect(sourceRelayIntro('https://www.dcard.tw/f/x/p/1')).toContain('附上你寫的問題原文');
    expect(sourceContactText('giftAllowance')).toBe('贈物代問不限次數，也不用代問額度。');
    const room = readFileSync(require.resolve('../SourceLeadExplorer.tsx'), 'utf8');
    expect(room).toMatch(/gift\?<Text[^>]*>\{t\('giftAllowance'\)\}<\/Text>:<NativeInquiryAllowance/);
    expect(room).toContain('sourceRelayIntro(context.canonicalUrl,gift)');
  });
});
it('shows a source price like the product cards: NT$ and thousands, a gift, or the source\'s own line', () => {
  for (const [priceText, currencyStatus, shown] of [['1200', 'TWD', 'NT$ 1,200'], ['NT$1,200元', '原文標示台幣', 'NT$ 1,200'], ['99.5', 'TWD', 'NT$ 99.5'], ['0', 'TWD', '免費贈送'], ['免費贈送', 'TWD', '免費贈送'],
    ['1200', '幣別未確認', '1200'], ['1200', undefined, '1200'], ['一本 200，三本 500', 'TWD', '一本 200，三本 500'], ['', 'TWD', '售價待詢問']] as const) expect(sourcePriceLabel({ priceText, currencyStatus })).toBe(shown);
  expect(sourcePriceLabel(null)).toBe('售價待詢問');
});
