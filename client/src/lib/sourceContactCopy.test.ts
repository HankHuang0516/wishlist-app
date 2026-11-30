import { describe, expect, it } from 'vitest';
import { sourceRelayIntro } from './sourceContactCopy';
// 2026-11-30: every listed platform relays; the chat's opening note says how this item's seller is asked.
describe('sourceRelayIntro', () => {
 it('names the way each platform is asked, and never Facebook for another platform', () => {
  expect(sourceRelayIntro('https://www.facebook.com/groups/1/posts/2/')).toMatch(/Facebook 粉絲專頁在原貼文公開留言|Facebook page asks in a public comment/);
  expect(sourceRelayIntro('https://www.ruten.com.tw/item/22646136603920/')).toMatch(/露天帳號在商品「問與答」公開提問|Ruten account asks publicly/);
  expect(sourceRelayIntro('https://www.dcard.tw/f/fcu_secondhand/p/262421788')).toMatch(/Dcard 帳號在原文公開留言|Dcard account asks in a public comment/);
  expect(sourceRelayIntro('https://tw.carousell.com/p/x-1474314146/')).toMatch(/旋轉拍賣帳號用平台聊聊私訊賣家|Carousell account messages the seller/);
  expect(sourceRelayIntro('https://shopee.tw/x-i.1.2')).toMatch(/蝦皮帳號用平台聊聊私訊賣家|Shopee account messages the seller/);
  expect(sourceRelayIntro('https://www.threads.com/@seller.one/post/DgXrXlxmDNB')).toMatch(/Threads 帳號在原串文底下公開回覆|Threads account replies publicly/);
  for (const url of ['https://www.threads.com/@a/post/DgXrXlxmDNB', 'https://www.ruten.com.tw/item/1/', 'https://www.dcard.tw/f/x/p/1', 'https://tw.carousell.com/p/x-1/', 'https://shopee.tw/x-i.1.2', 'https://openchat.line.me/tw/cover/x', 'not a url'])
   expect(sourceRelayIntro(url)).not.toMatch(/Facebook/);
  expect(sourceRelayIntro('https://openchat.line.me/tw/cover/x')).toMatch(/商品來源平台的帳號聯絡賣家|source platform contacts the seller/);
 });
});

describe('a giveaway room', () => {
 it('says Wishlist asks in its own words (no quoted text) and that asking uses no allowance', async () => {
  const { sourceContactText } = await import('./sourceContactCopy');
  for (const url of ['https://www.facebook.com/groups/1/posts/2/', 'https://www.dcard.tw/f/x/p/1', 'https://shopee.tw/x-i.1.2']) {
   const line = sourceRelayIntro(url, true);
   expect(line).toMatch(/不附你寫的文字|without your text/);
   expect(line).not.toMatch(/附上你寫的問題原文|quotes your question/);
  }
  expect(sourceContactText('giftAllowance')).toMatch(/不限次數，也不用代問額度|no limit and uses no inquiries/);
 });
});
