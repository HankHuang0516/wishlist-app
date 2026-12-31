// @vitest-environment jsdom
import { FetchError } from 'expo/src/winter/fetch/FetchErrors';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';

const appState = vi.hoisted(() => ({ currentState: 'active', heard: new Set<(s: string) => void>() }));
const guestApi = vi.hoisted(() => ({ current: null as null | ((path: string, options?: unknown) => Promise<unknown>) }));
vi.mock('react-native', async () => {
  const { createElement: h, Fragment } = await import('react');
  const box = ({ children, accessibilityRole, testID }: any) => h('div', { role: accessibilityRole === 'alert' ? 'alert' : undefined, 'data-testid': testID }, children);
  return {
    View: box, Text: box, ScrollView: box, ActivityIndicator: () => h('i'),
    Pressable: ({ children, onPress, disabled, accessibilityLabel }: any) => h('button', { onClick: onPress, disabled: !!disabled, 'aria-label': accessibilityLabel }, typeof children === 'function' ? null : children),
    StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    AppState: { get currentState() { return appState.currentState; }, addEventListener: (_: string, f: (s: string) => void) => { appState.heard.add(f); return { remove: () => appState.heard.delete(f) }; } },
    Linking: { openURL: vi.fn(async () => undefined) }, Image: () => null,
  };
});
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('../ScamLabel', () => ({ ScamLabel: () => null }));
vi.mock('../homeWishMatches', () => ({ parseHomeWishMatches: (v: unknown) => v }));
vi.mock('../discoveryData', () => ({ discoveryPrice: () => 'NT$350', parseNativeDiscovery: (v: unknown) => v }));
vi.mock('../api', async importOriginal => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, createApi: () => (path: string, options?: unknown) => guestApi.current!(path, options) };
});
vi.mock('../guestAccess', () => ({ guestReadApi: (api: unknown) => api }));
vi.mock('../NativeDiscovery', () => ({ NativeDiscovery: ({ onOpen }: any) => <button onClick={() => void onOpen({ kind: 'listing', id: 'a', title: '藍色檯燈' }, async (read: any) => read(new AbortController().signal)).then((show: any) => show())}>開啟商品</button> }));
vi.mock('../NativeProductActions', () => ({ NativeProductActions: () => null }));
vi.mock('../NativeProductWishes', () => ({ NativeProductWishProvider: ({ children }: any) => children }));
vi.mock('../ProductInterestView', () => ({ PublicProductInterestProvider: ({ children }: any) => children, ProductInterest: () => null }));
vi.mock('../ListingDetailContent', () => ({ ListingDetailContent: ({ error, onStorefront }: any) => <div>{!!error && <div role="alert">{error}</div>}<button onClick={onStorefront}>看賣場</button></div> }));
vi.mock('../ListingPhoto', () => ({ ListingPhoto: () => null }));
vi.mock('../SafeAreaModal', () => ({ SafeAreaModal: ({ visible, children }: any) => visible ? children : null }));
vi.mock('../listingSearch', () => ({ parsePublicListing: (v: unknown) => v }));
vi.mock('../ProductRetailPriceInfo', () => ({ ProductRetailPriceInfo: () => null }));
vi.mock('../productView', () => ({ useReportProductView: () => {} }));
vi.mock('../storefrontData', () => ({ parseStorefront: (v: unknown) => v }));
vi.stubGlobal('__DEV__', false);
const { WishHome } = await import('../WishHome');
const { GuestExploreScreen } = await import('../GuestExploreScreen');
const { ApiError } = await import('../api');

const offline = () => new FetchError('The network connection was lost.');
const groups = [{ wish: { id: 1, name: '檯燈', maxPrice: null, priceCurrency: null, wishlist: { id: 9, title: '清單' } }, total: 0, items: [] }];
const listing = { id: 'a', title: '藍色檯燈', owner: { id: 7 }, photos: [] };
const shop = { seller: { id: 7, name: '小明', joinedAt: '2026-01-01T00:00:00Z', emailVerified: true }, items: [{ id: 'a', title: '藍色檯燈', price: 350 }], nextCursor: 'c2' };
const shopMore = { ...shop, items: [{ id: 'b', title: '木頭書架', price: 800 }], nextCursor: null };
let answer: (path: string) => unknown, api: Mock<(path: string, options?: unknown) => Promise<unknown>>;
const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(() => { vi.useFakeTimers(); answer = () => groups; api = vi.fn(async path => { const v = answer(path); if (v instanceof Error) throw v; return v; }); guestApi.current = api; });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const home = () => render(<WishHome api={api as never} apiUrl="https://wishlist.example" userId={42} onOpenProduct={() => {}} onExplore={() => {}} onWishes={() => {}} />);

it('wish matches offline are not called empty and load by themselves when back', async () => {
  answer = offline; home(); await pass(); expect(screen.getByRole('alert').textContent).toBe('連線不穩，正在重新連線');
  await pass(12_000); expect(screen.getByRole('alert').textContent).toBe('現在連不上，連線恢復後會自動載入');
  answer = () => groups; await pass(30_000); expect(screen.queryByRole('alert')).toBeNull(); expect(screen.getByText(/這些願望目前沒有吻合/)).toBeTruthy();
});
it('wish matches already shown stay while reconnecting, and 429 is not retried', async () => {
  home(); await pass(); expect(screen.getByText(/這些願望目前沒有吻合/)).toBeTruthy();
  answer = offline; fireEvent.click(screen.getByRole('button', { name: '重新比對' })); await pass(12_000);
  expect(screen.getByRole('alert').textContent).toBe('現在連不上，商品還在。連線恢復後會自動更新');
  expect(screen.getByText(/這些願望目前沒有吻合/)).toBeTruthy();
  answer = () => new ApiError(429, undefined, 60); fireEvent.click(screen.getByRole('button', { name: '重新比對' })); await pass();
  const calls = api.mock.calls.length; await pass(120_000); expect(api.mock.calls.length).toBe(calls);
  expect(screen.getByRole('alert').textContent).toContain('請等待 60 秒');
});
it('wish matches stop reading after leaving', async () => {
  answer = offline; const view = home(); await pass(12_000); view.unmount(); const calls = api.mock.calls.length;
  answer = () => groups; await pass(120_000); expect(api.mock.calls.length).toBe(calls);
});
it('guest shop offline is not called taken down, opens when back, and its next page keeps what is shown', async () => {
  answer = path => path.startsWith('/listings/') ? listing : offline();
  render(<GuestExploreScreen apiUrl="https://wishlist.example" active onSignIn={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '開啟商品' })); await pass();
  fireEvent.click(screen.getByRole('button', { name: '看賣場' })); await pass();
  expect(screen.getByRole('alert').textContent).toBe('連線不穩，正在重新連線');
  await pass(12_000); expect(screen.getByRole('alert').textContent).toBe('現在連不上，連線恢復後會自動載入');
  answer = path => path.includes('cursor=') ? offline() : shop; await pass(30_000);
  expect(screen.getByText('藍色檯燈')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '載入更多商品' })); await pass(12_000);
  expect(screen.getByRole('alert').textContent).toBe('現在連不上，商品還在。連線恢復後會自動更新');
  expect(screen.getByText('藍色檯燈')).toBeTruthy();
  answer = () => shopMore; await pass(30_000); expect(screen.getByText('木頭書架')).toBeTruthy(); expect(screen.queryByRole('alert')).toBeNull();
});
it('guest shop 404 is not retried and never says taken down', async () => {
  answer = path => path.startsWith('/listings/') ? listing : new ApiError(404);
  render(<GuestExploreScreen apiUrl="https://wishlist.example" active onSignIn={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '開啟商品' })); await pass();
  fireEvent.click(screen.getByRole('button', { name: '看賣場' })); await pass();
  expect(screen.getByRole('alert').textContent).toBe('這個賣場已停止公開或連結無效');
  const calls = api.mock.calls.filter(([p]) => p.includes('storefront')).length;
  await pass(120_000); expect(api.mock.calls.filter(([p]) => p.includes('storefront')).length).toBe(calls);
});

it('guest shop next page 404 is read once, says the shop is gone, and keeps what is shown', async () => {
  answer = path => path.startsWith('/listings/') ? listing : path.includes('cursor=') ? new ApiError(404) : shop;
  render(<GuestExploreScreen apiUrl="https://wishlist.example" active onSignIn={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '開啟商品' })); await pass();
  fireEvent.click(screen.getByRole('button', { name: '看賣場' })); await pass();
  expect(screen.getByText('藍色檯燈')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '載入更多商品' })); await pass();
  expect(screen.getByRole('alert').textContent).toBe('這個賣場已停止公開或連結無效');
  expect(screen.getByText('藍色檯燈')).toBeTruthy();
  const calls = api.mock.calls.filter(([p]) => p.includes('cursor=')).length;
  await pass(120_000); expect(api.mock.calls.filter(([p]) => p.includes('cursor=')).length).toBe(calls);
});
