// @vitest-environment jsdom
import { FetchError } from 'expo/src/winter/fetch/FetchErrors';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';

const appState = vi.hoisted(() => ({ currentState: 'active', heard: new Set<(s: string) => void>() }));
// The real screen drawn with plain page elements: enough to read what it says and to press what it offers.
vi.mock('react-native', async () => {
  const { createElement: h, Fragment } = await import('react');
  const box = ({ children, accessibilityRole, testID, style }: any) => h('div', { role: accessibilityRole === 'alert' ? 'alert' : undefined, 'data-testid': testID, 'data-style': style ? JSON.stringify(style) : undefined }, children);
  return {
    View: box, Text: box, ScrollView: box, ActivityIndicator: () => h('i'), TextInput: ({ accessibilityLabel, value, onChangeText, onSubmitEditing }: any) => h('input', { 'aria-label': accessibilityLabel, value, onChange: (e: any) => onChangeText(e.target.value), onKeyDown: (e: any) => e.key === 'Enter' && onSubmitEditing?.() }),
    Pressable: ({ children, onPress, disabled, accessibilityLabel }: any) => h('button', { onClick: onPress, disabled: !!disabled, 'aria-label': accessibilityLabel }, typeof children === 'function' ? null : children),
    FlatList: ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, onRefresh }: any) => h('div', {}, h('button', { onClick: onRefresh }, '下拉更新'), ListHeaderComponent, data.length ? data.map((item: any) => h(Fragment, { key: keyExtractor(item) }, renderItem({ item }))) : ListEmptyComponent, ListFooterComponent),
    StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    AppState: { get currentState() { return appState.currentState; }, addEventListener: (_: string, f: (s: string) => void) => { appState.heard.add(f); return { remove: () => appState.heard.delete(f) }; } },
    BackHandler: { addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'ios', select: (o: any) => o.ios },
  };
});
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
for (const [path, name] of [['../SafeAreaModal', 'SafeAreaModal'], ['../ListingPhoto', 'ListingPhoto'], ['../ProductInterestView', 'ProductInterest'], ['../RetailPriceInfo', 'RetailPriceInfo'], ['../NativeDiscoveryMap', 'NativeDiscoveryMap'], ['../NativeProductWishes', 'NativeProductWishButton'], ['../ScamLabel', 'ScamLabel']]) vi.doMock(path, () => ({ [name]: () => null }));
vi.stubGlobal('__DEV__', false);
const { NativeDiscovery } = await import('../NativeDiscovery');
const { ApiError } = await import('../api');

const site = 'https://wishlist.example', id = (n: number) => '12345678-1234-4234-8234-' + String(n).padStart(12, '0');
const item = (n: number, title: string) => ({ kind: 'source', id: id(n), key: 'source:' + id(n), title, description: '', mainId: 'electronics', subId: 'monitors', price: 900, priceText: 'NT$900', currency: 'TWD', priceUnitVerified: true, thumbnailUrl: null, photos: [], county: '臺南市', district: '', condition: 'USED', sourceLabel: '公開來源', stockStatus: 'UNCONFIRMED', date: '2026-11-11T00:00:00Z', dateBasis: 'PUBLISHED', dateEarliest: null, canonicalUrl: 'https://example.com/a' });
const list = (...items: unknown[]) => ({ items, total: items.length, nextCursor: null, snapshot: 'a'.repeat(64), complete: true, generatedAt: '2026-11-11T00:00:00Z', unknownPriceExcluded: false, counts: { listing: 0, source: items.length, external: 0 }, categories: [], counties: ['臺南市'] });
// What the App's own fetch (Expo) really throws without a connection; a browser throws a TypeError.
const offline = () => new FetchError('The network connection was lost.');
let answer: (path: string) => unknown, opened: Mock<(value: unknown) => void>, api: Mock<(path: string, options?: unknown) => Promise<unknown>>;
const show = (extra = {}) => <NativeDiscovery api={api as never} apiUrl={site} userId={42} active onMap={() => {}} onReports={() => {}} onOpen={async (p, get) => { const value = await get(signal => api('/open/' + p.id, { signal })); return () => opened(value); }} {...extra} />;
const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => { vi.useFakeTimers(); appState.currentState = 'active'; opened = vi.fn(); answer = () => list(item(1, '藍色檯燈')); api = vi.fn(async (path: string) => { const value = answer(path); if (value instanceof Error) throw value; return value; }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const refresh = () => press('下拉更新');

it('keeps the list while the connection is down, says so, and updates by itself', async () => {
  render(show()); await pass(); expect(screen.getByText('藍色檯燈')).toBeTruthy();
  answer = offline; refresh(); await pass();
  expect(screen.getByText('連線不穩，正在重新連線')).toBeTruthy(); expect(screen.getByText('藍色檯燈')).toBeTruthy();
  await pass(12_000); expect(screen.getByText('現在連不上，商品還在。連線恢復後會自動更新')).toBeTruthy(); expect(screen.getByText('藍色檯燈')).toBeTruthy();
  answer = () => list(item(1, '藍色檯燈'), item(2, '木頭書架')); await pass(30_000);
  expect(screen.getByText('木頭書架')).toBeTruthy(); expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
});
it('tries at once when the App is in front again', async () => {
  answer = offline; render(show()); await pass(12_000); expect(screen.getByText('現在連不上，連線恢復後會自動載入')).toBeTruthy(); expect(screen.queryByText('目前沒有符合條件的商品')).toBeNull();
  answer = () => list(item(1, '藍色檯燈')); await act(async () => { appState.heard.forEach(f => f('active')); await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByText('藍色檯燈')).toBeTruthy();
});
it('other conditions never show the earlier list, and only a real empty answer says there is nothing', async () => {
  render(show()); await pass(); answer = offline;
  fireEvent.change(screen.getByLabelText('搜尋商品名稱與說明'), { target: { value: '書架' } }); press('搜尋商品'); await pass(12_000);
  expect(screen.queryByText('藍色檯燈')).toBeNull(); expect(screen.queryByText('目前沒有符合條件的商品')).toBeNull();
  answer = () => list(); await pass(30_000); expect(screen.getByText('目前沒有符合條件的商品')).toBeTruthy();
});
it('a product tapped while offline is not called taken down and opens once the connection is back', async () => {
  render(show()); await pass(); answer = offline; press('查看商品：藍色檯燈'); await pass();
  expect(screen.getByText('連線不穩，正在重新連線')).toBeTruthy(); await pass(12_000);
  expect(screen.getByText('現在連不上，商品還在。連線恢復後會自動更新')).toBeTruthy(); expect(document.body.textContent).not.toMatch(/下架|不再公開/); expect(opened).not.toHaveBeenCalled();
  answer = () => 'fresh'; await pass(30_000); expect(opened).toHaveBeenCalledWith('fresh'); expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
});
it.each([[404, '這件商品已下架或不再公開', 1], [410, '這件商品已下架或不再公開', 1], [500, '這件商品現在讀不到', 4]])('says why after %i', async (code, words, times) => {
  render(show()); await pass(); answer = () => new ApiError(code); const before = api.mock.calls.length; press('查看商品：藍色檯燈'); await pass(60_000);
  expect(screen.getByRole('alert').textContent).toBe(words); expect(api.mock.calls.length).toBe(before + times);
});
it('a product that could not be read opens by itself when a later try works, unless another was tapped', async () => {
  render(show()); await pass(); answer = () => new ApiError(500); press('查看商品：藍色檯燈'); await pass(); expect(screen.getByRole('alert').textContent).toBe('這件商品現在讀不到');
  answer = () => 'fresh'; await pass(1_000); expect(opened).toHaveBeenCalledTimes(1); expect(screen.queryByRole('alert')).toBeNull(); expect(screen.queryByText('這件商品現在讀不到')).toBeNull();
});
it('leaves a waiting product when the screen is left, so it cannot open over another one', async () => {
  const view = render(show()); await pass(); answer = offline; press('查看商品：藍色檯燈'); await pass(12_000);
  view.rerender(show({ onScreen: false })); answer = path => path.startsWith('/open/') ? 'fresh' : list(item(1, '藍色檯燈')); await pass(120_000);
  view.rerender(show()); await pass(60_000); expect(opened).not.toHaveBeenCalled(); expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
});
it('the product tapped last is the one that opens', async () => {
  answer = () => list(item(1, '藍色檯燈'), item(2, '木頭書架')); render(show()); await pass(); answer = offline; press('查看商品：藍色檯燈'); await pass(12_000);
  answer = path => path.slice(-1); press('查看商品：木頭書架'); await pass(60_000); expect(opened.mock.calls).toEqual([['2']]);
});

it('no connection, no empty slot; offline, the notice floats at the bottom', async () => {
  render(show()); await pass();
  const styled = () => [...(globalThis as any).document.querySelectorAll('[data-style]')];
  // 平常畫面跟 2.0.29 一樣：沒有任何提示空位。
  expect(styled().some((e: any) => (e.getAttribute('data-style') || '').includes('"height":48'))).toBe(false);
  expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
  answer = offline; refresh(); await pass();
  const notice = screen.getByText('連線不穩，正在重新連線');
  const search = screen.getByLabelText('搜尋商品名稱與說明');
  expect(search.compareDocumentPosition(notice) & 4).toBeTruthy();
  // 浮在畫面最下面（分頁列上方），不佔版面、不蓋搜尋框。
  let floating = false;
  for (let e: any = notice; e; e = e.parentElement) {
    const style = e.getAttribute('data-style') || '';
    if (style.includes('"position":"absolute"') && style.includes('"bottom":16')) floating = true;
    expect(style).not.toContain('"height":48');
  }
  expect(floating).toBe(true);
  expect(screen.getByLabelText('篩選商品')).toBeTruthy();
});
