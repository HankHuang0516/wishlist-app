// @vitest-environment jsdom
import { FetchError } from 'expo/src/winter/fetch/FetchErrors';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

const appState = vi.hoisted(() => ({ currentState: 'active', heard: new Set<(s: string) => void>() }));
const alerts = vi.hoisted(() => [] as { title: string; buttons: { text: string; onPress?: () => void }[] }[]);
// The real screen drawn with plain page elements: enough to read what it says and press what it offers.
vi.mock('react-native', async () => {
  const { createElement: h, Fragment } = await import('react');
  const box = ({ children, accessibilityRole }: any) => h('div', { role: accessibilityRole === 'alert' ? 'alert' : undefined }, children);
  return {
    View: box, Text: box, ScrollView: box, KeyboardAvoidingView: box, ActivityIndicator: () => h('i'),
    TextInput: ({ accessibilityLabel, value, onChangeText }: any) =>
      h('input', { 'aria-label': accessibilityLabel, value, onChange: (e: any) => onChangeText(e.target.value) }),
    Pressable: ({ children, onPress, disabled, accessibilityLabel }: any) =>
      h('button', { onClick: onPress, disabled: !!disabled, 'aria-label': accessibilityLabel }, typeof children === 'function' ? null : children),
    FlatList: ({ data, renderItem, keyExtractor, ListEmptyComponent, ListFooterComponent }: any) =>
      h('div', {}, data.length ? data.map((item: any) => h(Fragment, { key: keyExtractor(item) }, renderItem({ item }))) : ListEmptyComponent, ListFooterComponent),
    StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 },
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    AppState: { get currentState() { return appState.currentState; },
      addEventListener: (_: string, f: (s: string) => void) => { appState.heard.add(f); return { remove: () => appState.heard.delete(f) }; } },
    Platform: { OS: 'ios' },
    Alert: { alert: (title: string, _message: string, buttons: { text: string; onPress?: () => void }[]) => { alerts.push({ title, buttons }); } },
    Share: { share: async () => ({}) },
  };
});
vi.mock('react-native-safe-area-context', async () => {
  const { createElement: h } = await import('react');
  return { SafeAreaView: ({ children }: any) => h('div', {}, children) };
});
vi.mock('../ProductInterestView', () => ({ ProductInterest: () => null }));
vi.mock('../PrivateListingPhoto', () => ({ PrivateListingPhoto: () => null }));
vi.mock('../MarketingAssistant', () => ({ MarketingAssistant: () => null }));
vi.mock('../ListingLocationPicker', () => ({ ListingLocationPicker: () => null }));
vi.mock('../ListingExpiryPicker', async () => {
  const { createElement: h } = await import('react');
  return { ListingExpiryPicker: ({ onApply }: any) => h('button', { onClick: () => onApply(new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10)) }, '選好新日期') };
});
vi.mock('../NativeActionMenu', async () => {
  const { createElement: h } = await import('react');
  return { NativeActionMenu: ({ actions }: any) => h('div', {}, actions.map((a: any) =>
    h('button', { key: a.label, onClick: a.onPress }, a.label))) };
});
vi.stubGlobal('__DEV__', false);
const { MyListingsScreen } = await import('../MyListingsScreen');
const { ApiError } = await import('../api');

const site = 'https://wishlist.example';
// Fixture dates stay relative to the run date: a fixed expiry turns the
// listing into an expired one once the calendar passes it.
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const id = (n: number) => '12345678-1234-4234-8234-' + String(n).padStart(12, '0');
// One of the seller's own listings, as the server sends it.
const item = (n: number, title: string, extra: Record<string, unknown> = {}) => ({
  id: id(n), ownerUserId: 42, owner: { id: 42 }, version: 1, title, description: '說明', status: 'ACTIVE',
  condition: 'USED', category: null, price: '900', currency: 'TWD',
  createdAt: inDays(-51), publishedAt: inDays(-51), expiresAt: inDays(30),
  location: { county: '臺南市', district: '東區', publicLatitude: 22.99, publicLongitude: 120.22 },
  mapVisibleUntil: null, mapUntilListingEnd: false, media: [], ...extra,
});
const page = (...items: unknown[]) => ({ items, nextCursor: null });
const nextPage = (first: ReturnType<typeof item>) => ({ items: [first], nextCursor: first.id });
// What the App's own fetch (Expo) really throws without a connection; a browser throws a TypeError.
const offline = () => new FetchError('The network connection was lost.');
let answer: (path: string, options?: { method?: string }) => unknown;
let api: Mock<(path: string, options?: { method?: string }) => Promise<unknown>>;
const show = (extra = {}) => <MyListingsScreen api={api as never} apiUrl={site} userId={42} token="fixture" onClose={() => {}} {...extra} />;
const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const reads = () => api.mock.calls.filter(([path]) => path.startsWith('/listings/mine')).length;
const sends = () => api.mock.calls.filter(([, options]) => options?.method && options.method !== 'GET');
const confirm = (label: string) => {
  const alert = alerts.at(-1); expect(alert).toBeTruthy();
  const button = alert!.buttons.find(b => b.text === label); expect(button).toBeTruthy();
  act(() => button!.onPress?.());
};
beforeEach(() => {
  vi.useFakeTimers(); appState.currentState = 'active'; alerts.length = 0;
  answer = () => page(item(1, '藍色檯燈'));
  api = vi.fn(async (path: string, options?: { method?: string }) => {
    const value = answer(path, options); if (value instanceof Error) throw value; return value;
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('reading my listings again by itself', () => {
  it('says it cannot connect yet, never that there is nothing, then loads by itself', async () => {
    answer = offline; render(show()); await pass();
    expect(screen.getByText('連線不穩，正在重新連線')).toBeTruthy();
    await pass(12_000);
    expect(screen.getByText('現在連不上，連線恢復後會自動載入')).toBeTruthy();
    expect(screen.queryByText(/沒有已載入商品/)).toBeNull(); expect(reads()).toBe(4);
    answer = () => page(item(1, '藍色檯燈')); await pass(30_000);
    expect(screen.getByText('藍色檯燈')).toBeTruthy(); expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
  });
  it('keeps the shown listings while down and updates them by itself', async () => {
    render(show()); await pass(); expect(screen.getByText('藍色檯燈')).toBeTruthy();
    answer = offline; press('重新載入'); await pass(12_000);
    expect(screen.getByText('現在連不上，商品還在。連線恢復後會自動更新')).toBeTruthy();
    expect(screen.getByText('藍色檯燈')).toBeTruthy();
    answer = () => page(item(1, '藍色檯燈（新）')); await pass(30_000);
    expect(screen.getByText('藍色檯燈（新）')).toBeTruthy(); expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
  });
  it('tries the next page again by itself and appends it once', async () => {
    answer = path => path.includes('cursor=') ? page(item(2, '木頭書架')) : nextPage(item(1, '藍色檯燈'));
    render(show()); await pass(); answer = offline; press('載入更多我的商品'); await pass(12_000);
    expect(screen.getByText('現在連不上，商品還在。連線恢復後會自動更新')).toBeTruthy();
    expect(screen.getByText('藍色檯燈')).toBeTruthy();
    answer = path => path.includes('cursor=') ? page(item(2, '木頭書架')) : nextPage(item(1, '藍色檯燈'));
    await pass(30_000);
    expect(screen.getByText('木頭書架')).toBeTruthy(); expect(screen.getAllByText('藍色檯燈')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '載入更多我的商品' })).toBeNull();
  });
  it('tries at once when the App is in front again', async () => {
    answer = offline; render(show()); await pass(12_000);
    expect(screen.getByText('現在連不上，連線恢復後會自動載入')).toBeTruthy();
    answer = () => page(item(1, '藍色檯燈'));
    await act(async () => { appState.heard.forEach(f => f('active')); await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText('藍色檯燈')).toBeTruthy();
  });
  it.each([[401, '登入已失效，請重新登入。'], [429, '無法取得我的商品，請確認連線後重試。']])(
    'takes %i as the answer and does not try again', async (code, words) => {
      answer = () => new ApiError(code); render(show()); await pass(120_000);
      expect(screen.getByRole('alert').textContent).toBe(words); expect(reads()).toBe(1);
    });
  it('stops when the screen is left, however late the answer', async () => {
    const view = render(show()); await pass(); answer = offline; press('重新載入'); await pass(12_000);
    const before = reads(); view.unmount(); answer = () => page(item(1, '不該出現')); await pass(120_000);
    expect(reads()).toBe(before);
  });
  it('a newer read replaces a waiting one, and the old answer cannot cover it', async () => {
    render(show()); await pass(); answer = offline; press('重新載入'); await pass(12_000);
    answer = () => page(item(1, '新的清單')); press('重新載入'); await pass(60_000);
    expect(screen.getByText('新的清單')).toBeTruthy(); expect(screen.queryByText(/連不上|連線不穩/)).toBeNull();
  });
});

describe('a change is sent exactly once', () => {
  // Every send the screen offers, against every way the connection can fail it.
  const failures = [() => offline(), () => new ApiError(502), () => new ApiError(503), () => new ApiError(504)];
  const actions: [string, () => void][] = [
    ['標記保留', () => { press('藍色檯燈的更多操作'); press('標記保留'); confirm('標記已保留'); }],
    ['標記售出', () => { press('藍色檯燈的更多操作'); press('標記售出'); confirm('標記已售出'); }],
    ['移除商品', () => { press('藍色檯燈的更多操作'); press('移除商品'); confirm('移除商品'); }],
    ['延長期限', () => { press('藍色檯燈的更多操作'); press('延長期限'); press('選好新日期'); confirm('確認延長'); }],
    ['儲存修改', () => { press('編輯資訊'); press('儲存修改'); }],
    ['在地圖顯示', () => { press('藍色檯燈的更多操作'); press('在地圖顯示'); confirm('在地圖顯示'); }],
  ];
  for (const [name, act_] of actions) for (const [index, failure] of failures.entries()) {
    it(`${name} is sent once when it fails (${index === 0 ? 'offline' : [502, 503, 504][index - 1]})`, async () => {
      render(show()); await pass();
      answer = (_path, options) => options?.method && options.method !== 'GET' ? failure() : page(item(1, '藍色檯燈'));
      act_(); await pass(120_000);
      expect(sends()).toHaveLength(1);
      expect(screen.getByRole('alert').textContent).toMatch(/操作結果尚未確認|操作沒有變更|商品已被更新/);
    });
  }
  it('恢復在售 is sent once when it fails offline', async () => {
    answer = (_path, options) => options?.method && options.method !== 'GET' ? offline()
      : page(item(1, '藍色檯燈', { status: 'RESERVED' }));
    render(show()); await pass(); press(/已保留 \(1\)/);
    press('藍色檯燈的更多操作'); press('恢復在售'); confirm('恢復在售'); await pass(120_000);
    expect(sends()).toHaveLength(1);
  });
});

describe('the seller is never locked out by a waiting read', () => {
  it('上下架 answers while a read is waiting, and the late read cannot overwrite it', async () => {
    render(show()); await pass(); answer = offline; press('重新載入'); await pass(12_000);
    expect(screen.getByText(/現在連不上/)).toBeTruthy();
    answer = (_path, options) => options?.method && options.method !== 'GET'
      ? item(1, '藍色檯燈', { status: 'RESERVED', version: 2 }) : page(item(1, '舊的清單'));
    press('藍色檯燈的更多操作'); press('標記保留'); confirm('標記已保留'); await pass();
    expect(sends()).toHaveLength(1); expect(screen.getByText(/已標記已保留/)).toBeTruthy();
    const before = reads(); await pass(120_000);
    expect(reads()).toBe(before); expect(screen.queryByText('舊的清單')).toBeNull();
    press(/已保留 \(1\)/); expect(screen.getByText('藍色檯燈')).toBeTruthy();
  });
  it('a read landing mid-edit keeps the typed words and waits until editing closes', async () => {
    render(show()); await pass(); answer = offline; press('重新載入'); await pass(12_000);
    press('編輯資訊');
    fireEvent.change(screen.getByLabelText('編輯商品名稱'), { target: { value: '我打的新名字' } });
    answer = () => page(item(1, '伺服器的名字', { version: 2 })); await pass(30_000);
    expect((screen.getByLabelText('編輯商品名稱') as HTMLInputElement).value).toBe('我打的新名字');
    expect(screen.queryByText('伺服器的名字')).toBeNull(); expect(screen.getByText('藍色檯燈')).toBeTruthy();
    press('取消編輯'); confirm('捨棄修改並離開'); await pass();
    expect(screen.getByText('伺服器的名字')).toBeTruthy();
  });
});
