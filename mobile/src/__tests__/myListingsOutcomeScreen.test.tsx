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


// Board card 1477: the real screen, every seller change, every unknown answer.
describe('outcome unknown on the real screen', () => {
  const failures: [string, () => unknown][] = [
    ['斷線', () => offline()], ['502', () => new ApiError(502)], ['回答傳到一半', () => null],
  ];
  const actions: [string, () => void][] = [
    ['標記保留', () => { press('藍色檯燈的更多操作'); press('標記保留'); confirm('標記已保留'); }],
    ['標記售出', () => { press('藍色檯燈的更多操作'); press('標記售出'); confirm('標記已售出'); }],
    ['移除商品', () => { press('藍色檯燈的更多操作'); press('移除商品'); confirm('移除商品'); }],
    ['延長期限', () => { press('藍色檯燈的更多操作'); press('延長期限'); press('選好新日期'); confirm('確認延長'); }],
    ['儲存修改（改價）', () => { press('編輯資訊'); press('儲存修改'); }],
    ['在地圖顯示', () => { press('藍色檯燈的更多操作'); press('在地圖顯示'); confirm('在地圖顯示'); }],
  ];
  for (const [name, act_] of actions) for (const [fname, failure] of failures) {
    it(`${name} × ${fname}:只送一次，自動重讀，不說資料不正確`, async () => {
      render(show()); await pass();
      answer = (_p, o) => o?.method && o.method !== 'GET' ? failure() : page(item(1, '藍色檯燈'));
      const beforeReads = reads(); act_(); await pass(60_000);
      expect(sends()).toHaveLength(1);
      expect(reads()).toBeGreaterThan(beforeReads);
      const alert = screen.getByRole('alert').textContent || '';
      expect(alert).toMatch(/操作結果尚未確認|操作沒有變更/);
      expect(alert).not.toContain('我的商品資料不正確');
    });
  }
  it('恢復在售 × 回答傳到一半:只送一次', async () => {
    answer = (_p, o) => o?.method && o.method !== 'GET' ? null
      : page(item(1, '藍色檯燈', { status: 'RESERVED' }));
    render(show()); await pass(); press(/已保留 \(1\)/);
    press('藍色檯燈的更多操作'); press('恢復在售'); confirm('恢復在售'); await pass(60_000);
    expect(sends()).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).not.toContain('我的商品資料不正確');
  });
  it('重讀已生效:版本加一狀態如預期，說已完成', async () => {
    render(show()); await pass(); let sent = false;
    answer = (_p, o) => { if (o?.method && o.method !== 'GET') { sent = true; return offline(); }
      return page(item(1, '藍色檯燈', sent ? { status: 'RESERVED', version: 2 } : {})); };
    press('藍色檯燈的更多操作'); press('標記保留'); confirm('標記已保留'); await pass(60_000);
    expect(sends()).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toMatch(/已標記已保留|已保留/);
  });
  it('版本又被改過:保留尚未確認', async () => {
    render(show()); await pass(); let sent = false;
    answer = (_p, o) => { if (o?.method && o.method !== 'GET') { sent = true; return offline(); }
      return page(item(1, '藍色檯燈', sent ? { status: 'RESERVED', version: 3 } : {})); };
    press('藍色檯燈的更多操作'); press('標記保留'); confirm('標記已保留'); await pass(60_000);
    expect(screen.getByRole('alert').textContent).toContain('操作結果尚未確認');
  });
  it('商品不在第一頁:不說成功或失敗', async () => {
    render(show()); await pass(); let sent = false;
    answer = (_p, o) => { if (o?.method && o.method !== 'GET') { sent = true; return offline(); }
      return sent ? page(item(2, '別的商品')) : page(item(1, '藍色檯燈')); };
    press('藍色檯燈的更多操作'); press('標記保留'); confirm('標記已保留'); await pass(60_000);
    expect(screen.getByRole('alert').textContent).toContain('操作結果尚未確認');
  });
  it('編輯到一半重讀回來:已打的字還在', async () => {
    render(show()); await pass(); answer = offline; press('重新載入'); await pass(12_000);
    press('編輯資訊');
    fireEvent.change(screen.getByLabelText('編輯商品名稱'), { target: { value: '打到一半' } });
    answer = () => page(item(1, '伺服器的名字', { version: 2 })); await pass(30_000);
    expect((screen.getByLabelText('編輯商品名稱') as HTMLInputElement).value).toBe('打到一半');
  });
});
