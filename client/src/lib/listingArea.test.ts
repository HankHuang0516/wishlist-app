import { expect, it } from 'vitest';
import { parseDiscovery } from './discovery';
import { listingArea } from './listingArea';

const area = (county: string, district: string) => ({ county, district });
it.each([
  [area('成功里', '板橋區'), area('新北市', '板橋區成功里')],
  [area('板橋區', '成功里'), area('新北市', '板橋區成功里')],
  [area('板橋區', '新北市'), area('新北市', '板橋區')],
  [area('大安區', '台北市'), area('台北市', '大安區')],
  // 中正區 is in both 臺北市 and 基隆市, so no 縣市 is added.
  [area('黎明里', '中正區'), area('中正區', '黎明里')],
  [area('泰安村', '獅潭鄉'), area('苗栗縣', '獅潭鄉泰安村')],
])('shows 縣市, 區, 里 in that order: %j', (stored, shown) => expect(listingArea(stored)).toEqual(shown));
it.each([
  area('新北市', '板橋區'), area('台北市', '中山區'), area('新北市', '成功里'), area('新北', '板橋區'), area('台灣', '板橋區'),
  area('板橋', '成功里'), area('新北市板橋區', '成功里'), area('捷運站附近', '面交'),
])('shows anything else as written: %j', stored => expect(listingArea(stored)).toEqual(stored));
it('puts right a member’s listing in Explore, and leaves an area collected from a public page as it came', () => {
  const product = (kind: string, id: string) => ({ kind, id, key: kind + ':' + id, title: '合成商品', photos: [], price: null, county: '成功里', district: '板橋區' });
  const page = { complete: true, items: [product('listing', '1'), product('source', '2'), { ...product('listing', '3'), county: null, district: null }], categories: [], counties: [], total: 3, counts: { listing: 2, source: 1, external: 0 } };
  expect(parseDiscovery(page).items.map(item => [item.county, item.district])).toEqual([['新北市', '板橋區成功里'], ['成功里', '板橋區'], [null, null]]);
});
