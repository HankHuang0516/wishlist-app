import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DiscoveryProductDetail from './DiscoveryProductDetail';
import type { DiscoveryProduct } from '../lib/discovery';

vi.mock('./ProductInterest', () => ({ default: () => null }));
vi.mock('./ProductSaveShare', () => ({ default: () => null }));
afterEach(() => { cleanup(); localStorage.clear(); });
const item = (over: Partial<DiscoveryProduct>) => ({ kind: 'source', id: '5d4f1c8e-2a3b-4c5d-8e9f-0a1b2c3d4e5f', key: 'source:x', title: '合成木椅', description: '二手社團出售商品，賣家標價700元。地區請看原貼文，能不能寄送、在哪面交請先問賣家。',
  price: 700, priceText: '700', currency: 'TWD', priceUnitVerified: true, thumbnailUrl: null, photos: [], county: null, district: null, condition: 'USED', sourceLabel: 'facebook.com', stockStatus: 'UNKNOWN',
  canonicalUrl: 'https://www.facebook.com/groups/1/posts/2', detailPath: '/x', date: '2026-12-31T00:00:00.000Z', dateBasis: 'COLLECTED', dateEarliest: null, ...over }) as DiscoveryProduct;
const page = (over: Partial<DiscoveryProduct>, locale: string) => { localStorage.setItem('user-locale', locale); render(<MemoryRouter><DiscoveryProductDetail item={item(over)} /></MemoryRouter>); return document.body.textContent!; };
const checked = '二手社團出售商品，賣家標價700元。看過原貼文，賣家沒寫地區；能不能寄送、在哪面交請先問賣家。';

it.each([
  ['a public reference', {}, '地區請看原貼文', 'Check the original post for the area'],
  ['one somebody read the post for', { description: checked }, '賣家沒寫地區', 'The seller gave no area'],
  ['one without an original post', { canonicalUrl: null }, '地區未提供', 'Area not provided'],
  ['a member listing', { kind: 'listing', canonicalUrl: null, description: '自己刊登的木椅' }, '地區未提供', 'Area not provided'],
] as const)('says what is known about the area of %s, in both languages', (_name, over, zh, en) => {
  const area = () => screen.getByRole('heading', { name: /狀況與地點|Condition & location/ }).parentElement!.textContent!;
  page(over, 'zh-TW'); expect(area()).toContain(zh); if (zh !== '賣家沒寫地區') expect(document.body.textContent).not.toContain('沒寫地區'); cleanup();
  page(over, 'en-US'); expect(area()).toContain(en);
});
it('keeps a known county, and never sends a member listing\'s buyer to an original post', () => {
  expect(page({ county: '新北市', district: '板橋區' }, 'zh-TW')).toContain('新北市 板橋區'); cleanup();
  expect(page({ kind: 'listing', canonicalUrl: null, description: '自己刊登的木椅' }, 'zh-TW')).not.toContain('原貼文');
});
