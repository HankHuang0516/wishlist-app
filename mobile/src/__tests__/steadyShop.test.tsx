// @vitest-environment jsdom
import { FetchError } from 'expo/src/winter/fetch/FetchErrors';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';

const appState = vi.hoisted(() => ({ currentState: 'active', heard: new Set<(s: string) => void>() }));
const openURL = vi.hoisted(() => vi.fn(async (_url: string) => undefined));
vi.mock('react-native', async () => {
  const { createElement: h, Fragment } = await import('react');
  const box = ({ children, accessibilityRole, testID }: any) => h('div', { role: accessibilityRole === 'alert' ? 'alert' : undefined, 'data-testid': testID }, children);
  return {
    View: box, Text: box, ScrollView: box, ActivityIndicator: () => h('i'), TextInput: ({ accessibilityLabel, value, onChangeText, onSubmitEditing }: any) => h('input', { 'aria-label': accessibilityLabel, value, onChange: (e: any) => onChangeText(e.target.value), onKeyDown: (e: any) => e.key === 'Enter' && onSubmitEditing?.() }),
    Pressable: ({ children, onPress, disabled, accessibilityLabel }: any) => h('button', { onClick: onPress, disabled: !!disabled, 'aria-label': accessibilityLabel }, typeof children === 'function' ? null : children),
    FlatList: ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, onRefresh }: any) => h('div', {}, h('button', { onClick: onRefresh }, '下拉更新'), ListHeaderComponent, data.length ? data.map((item: any) => h(Fragment, { key: keyExtractor(item) }, renderItem({ item }))) : ListEmptyComponent, ListFooterComponent),
    StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    AppState: { get currentState() { return appState.currentState; }, addEventListener: (_: string, f: (s: string) => void) => { appState.heard.add(f); return { remove: () => appState.heard.delete(f) }; } },
    Linking: { openURL }, Image: () => null, BackHandler: { addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'ios', select: (o: any) => o.ios },
  };
});
vi.mock('../ProductInterestView', () => ({ ProductInterest: () => null }));
vi.mock('../SafeAreaModal', () => ({ SafeAreaModal: ({ visible, children }: any) => visible ? children : null }));
vi.mock('../SellerReportSheet', () => ({ SellerReportSheet: () => null }));
vi.mock('../useNativeFollowOperation', () => ({ useNativeFollowOperation: () => ({ locked: false, change: vi.fn() }) }));
vi.mock('../storefrontData', () => ({ parseStorefront: (v: unknown) => v }));
vi.mock('../listingSearch', () => ({ parsePublicListing: (v: any) => v }));
vi.stubGlobal('__DEV__', false);
const { SellerStorefront } = await import('../SellerStorefront');
const { openOriginal } = await import('../steadyRead');
const { ApiError } = await import('../api');
const { READ_COPY } = await import('../readRetry');

const later = new Date(Date.now() + 9e8).toISOString(), lamp = { id: 'a', title: '藍色檯燈', price: 350, media: [], location: { county: '臺北市', district: '中正區' }, condition: 'USED', status: 'ACTIVE', expiresAt: later }, shelf = { ...lamp, id: 'b', title: '木頭書架' };
const shop = { seller: { name: '小明', joinedAt: '2026-01-01T00:00:00Z', avatarUrl: null, emailVerified: true }, items: [lamp, shelf], nextCursor: null };
// What the App's own fetch (Expo) really throws without a connection; a browser throws a TypeError.
const offline = () => new FetchError('The network connection was lost.');
let answer: (path: string) => unknown, api: Mock<(path: string, options?: unknown) => Promise<unknown>>, opened: Mock<(value: unknown) => void>;
const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const tap = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => { vi.useFakeTimers(); openURL.mockClear(); opened = vi.fn(); answer = path => path.endsWith('/storefront') ? shop : path.endsWith('/a') ? lamp : shelf; api = vi.fn(async path => { const value = answer(path); if (value instanceof Error) throw value; return value; }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const enter = async () => { const view = render(<SellerStorefront api={api as never} apiUrl="https://wishlist.example" userId={42} sellerId={7} onClose={() => {}} onOpenChat={() => {}} onOpenListing={opened} />); await pass(); return view; };

it('a shop product tapped while offline is not called taken down and opens once the connection is back', async () => {
  await enter(); answer = offline; tap(/藍色檯燈/); await pass(); expect(screen.getByRole('alert').textContent).toBe('連線不穩，正在重新連線');
  await pass(12_000); expect(screen.getByRole('alert').textContent).toBe('現在連不上，商品還在。連線恢復後會自動更新');
  answer = () => lamp; await pass(30_000); expect(opened).toHaveBeenCalledWith(lamp); expect(screen.queryByRole('alert')).toBeNull();
});
it('another shop product takes the place of the waiting one, and leaving drops it', async () => {
  const view = await enter(); answer = offline; tap(/藍色檯燈/); await pass(12_000); answer = path => path.endsWith('/a') ? lamp : shelf; tap(/木頭書架/); await pass(60_000); expect(opened.mock.calls).toEqual([[shelf]]);
  answer = offline; tap(/藍色檯燈/); await pass(12_000); view.unmount(); answer = () => lamp; await pass(60_000); expect(opened).toHaveBeenCalledTimes(1);
});
it.each([[404, '這件商品已下架或不再公開'], [500, '這件商品現在讀不到']])('a shop product says why after %i', async (code, words) => {
  await enter(); answer = () => new ApiError(code); tap(/藍色檯燈/); await pass(); expect(screen.getByRole('alert').textContent).toBe(words);
});
it('看原文 opens after a short trouble, says why otherwise, and never opens long after the tap', async () => {
  const url = 'https://example.com/a', said: string[] = [], say = (text: string) => said.push(text), one = (...list: unknown[]) => async () => { const v = list.length > 1 ? list.shift() : list[0]; if (v instanceof Error) throw v; return v as string; };
  void openOriginal(one(offline(), url), new AbortController().signal, say); await pass(1_000); expect(openURL).toHaveBeenCalledWith(url); expect(said).toEqual(['', '連線不穩，正在重新連線', '']);
  openURL.mockClear(); void openOriginal(one(offline()), new AbortController().signal, say); await pass(120_000); expect(said.at(-1)).toBe('現在連不上，還沒打開原文');
  void openOriginal(one(new ApiError(404)), new AbortController().signal, say); await pass(); expect(said.at(-1)).toBe('這件商品已下架或不再公開');
  const left = new AbortController(); void openOriginal(one(offline(), url), left.signal, say); await pass(500); left.abort(); const count = said.length; await pass(60_000); expect(said).toHaveLength(count); expect(openURL).not.toHaveBeenCalled();
});
it('the shop itself offline is not called taken down and loads by itself when back', async () => {
  answer = offline; await enter(); expect(screen.getByRole('alert').textContent).toBe('連線不穩，正在重新連線');
  await pass(12_000); expect(screen.getByRole('alert').textContent).toBe('現在連不上，連線恢復後會自動載入');
  answer = path => path.endsWith('/storefront') ? shop : lamp; await pass(30_000);
  expect(screen.getByRole('button', { name: /藍色檯燈/ })).toBeTruthy(); expect(screen.queryByRole('alert')).toBeNull();
});
it.each([[404, '這個賣場已停止公開或連結無效'], [401, '登入已失效，請重新登入。']])('the shop itself says why after %i and is not retried', async (code, words) => {
  answer = () => new ApiError(code); await enter(); expect(screen.getByRole('alert').textContent).toBe(words);
  const calls = api.mock.calls.length; await pass(120_000); expect(api.mock.calls.length).toBe(calls);
});
it('the shop itself recovers from a 502 and from a 500', async () => {
  let tries = 0; answer = () => ++tries === 1 ? new ApiError(502) : shop; await enter(); await pass(1_000);
  expect(screen.getByRole('button', { name: /藍色檯燈/ })).toBeTruthy();
  cleanup(); tries = 0; answer = () => ++tries === 1 ? new ApiError(500) : shop; await enter();
  expect(screen.getByRole('alert').textContent).toBe('賣場暫時無法讀取，請重新讀取。');
  await pass(1_000); expect(screen.getByRole('button', { name: /藍色檯燈/ })).toBeTruthy(); expect(screen.queryByRole('alert')).toBeNull();
});
it('the shop next page offline keeps what is shown and merges when back', async () => {
  const paged = { ...shop, nextCursor: 'c2' }, rest = { ...shop, items: [{ ...shelf, id: 'c', title: '藤椅' }], nextCursor: null };
  answer = path => path.includes('cursor=') ? offline() : paged; await enter();
  tap(/載入更多商品/); await pass(12_000);
  expect(screen.getByRole('alert').textContent).toBe('現在連不上，商品還在。連線恢復後會自動更新');
  expect(screen.getByRole('button', { name: /藍色檯燈/ })).toBeTruthy();
  answer = () => rest; await pass(30_000); expect(screen.getByRole('button', { name: /藤椅/ })).toBeTruthy(); expect(screen.queryByRole('alert')).toBeNull();
});

it('the shop next page 404 is read once, says the shop is gone, and keeps what is shown', async () => {
  const paged = { ...shop, nextCursor: 'c2' };
  answer = path => path.includes('cursor=') ? new ApiError(404) : paged; await enter();
  tap(/載入更多商品/); await pass();
  expect(screen.getByRole('alert').textContent).toBe('這個賣場已停止公開或連結無效');
  expect(screen.getByRole('button', { name: /藍色檯燈/ })).toBeTruthy();
  const calls = api.mock.calls.filter(([p]) => p.includes('cursor=')).length;
  await pass(120_000); expect(api.mock.calls.filter(([p]) => p.includes('cursor=')).length).toBe(calls);
});

it('shop 404 words are settled in Chinese and English', () => { expect(READ_COPY.shopGone).toEqual(['這個賣場已停止公開或連結無效', 'This storefront is no longer public, or the link is invalid']); });

it('leaving the shop stops every next-page retry, even after tapping load more twice offline', async () => {
  const paged = { ...shop, nextCursor: 'c2' };
  answer = path => path.includes('cursor=') ? offline() : paged;
  const view = await enter();
  tap(/載入更多商品/); await pass(12_000);
  tap(/載入更多商品/); await pass(12_000);
  view.unmount();
  const calls = api.mock.calls.filter(([p]) => p.includes('cursor=')).length;
  await pass(120_000);
  expect(api.mock.calls.filter(([p]) => p.includes('cursor=')).length).toBe(calls);
});

it('blocking while the next page retries in the background sends once and stays locked until it answers', async () => {
  const paged = { ...shop, nextCursor: 'c2' }, rest = { ...shop, items: [{ ...shelf, id: 'c', title: '藤椅' }], nextCursor: null };
  let releaseBlock!: (value: unknown) => void;
  const blockAnswer = new Promise(resolve => { releaseBlock = resolve; });
  answer = path => path.includes('/chat/blocks/') ? blockAnswer : path.includes('cursor=') ? offline() : paged;
  await enter();
  tap(/載入更多商品/); await pass(12_000);
  tap(/關於/); tap(/封鎖此用戶/); tap(/確認變更/); await pass();
  expect(api.mock.calls.filter(([p]) => p.includes('/chat/blocks/')).length).toBe(1);
  answer = path => path.includes('/chat/blocks/') ? blockAnswer : path.includes('cursor=') ? rest : paged;
  await pass(60_000);
  expect((screen.getByRole('button', { name: /封鎖此用戶/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(api.mock.calls.filter(([p]) => p.includes('/chat/blocks/')).length).toBe(1);
  releaseBlock({}); await pass();
});
