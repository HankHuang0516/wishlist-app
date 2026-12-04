import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ListingLocationPicker from './ListingLocationPicker';
import { publicAreaCircle, type ListingLocation } from '../lib/listingLocation';

type Handler = (event?: unknown) => void;
// The fake map and markers below record what the picker did; tests read them loosely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const maps = vi.hoisted(() => ({ list: [] as any[], markers: [] as any[] }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: '/synthetic-map-worker.js' }));
vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  Map: class {
    handlers: Record<string, Handler> = {}; sources: Record<string, { setData: ReturnType<typeof vi.fn> }> = {};
    constructor() { maps.list.push(this); }
    on = (name: string, handler: Handler) => { this.handlers[name] = handler; };
    easeTo = vi.fn(); remove = vi.fn(); addLayer = vi.fn();
    addSource = vi.fn((id: string) => { this.sources[id] = { setData: vi.fn(async () => undefined) }; });
    getSource = (id: string) => this.sources[id];
  },
  Marker: class {
    handlers: Record<string, Handler> = {}; at: [number, number] = [0, 0]; draggable: boolean; removed = false;
    constructor(options: { draggable: boolean }) { this.draggable = options.draggable; maps.markers.push(this); }
    setLngLat(point: [number, number]) { this.at = point; return this; }
    addTo() { return this; }
    on(name: string, handler: Handler) { this.handlers[name] = handler; return this; }
    setDraggable(value: boolean) { this.draggable = value; return this; }
    getLngLat() { return { lng: this.at[0], lat: this.at[1] }; }
    remove() { this.removed = true; }
  },
}));

const empty: ListingLocation = { county: '', district: '', latitude: '', longitude: '' };
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value });
const unavailable = () => ({ ok: false, status: 503, json: async () => ({ error: '地址查詢暫時連不上', errorCode: 'PLACE_LOOKUP_UNAVAILABLE' }) });
type Reply = { ok: boolean; status: number; json: () => Promise<unknown> };
function stubPlaces(search: (query: string) => Reply | Promise<Reply>, reverse: (point: { latitude: number; longitude: number }) => Reply | Promise<Reply> = () => unavailable()) {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (url.endsWith('/places/search')) return search(body.query);
    if (url.endsWith('/places/reverse')) return reverse(body);
    throw Error('unexpected ' + url);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
const calls = (fetcher: ReturnType<typeof stubPlaces>, path: string) => fetcher.mock.calls.filter(([url]) => String(url).endsWith(path)).map(([, init]) => JSON.parse(String(init?.body)));
function Harness({ initial = empty, changes }: { initial?: ListingLocation; changes: ListingLocation[] }) {
  const [value, setValue] = useState(initial);
  return <ListingLocationPicker value={value} token="synthetic-session" disabled={false} onChange={next => { changes.push(next); setValue(next); }} />;
}
const forbidden = /重試|稍後再試|再試一次/;

beforeEach(() => { localStorage.setItem('user-locale', 'zh-TW'); maps.list = []; maps.markers = []; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.removeItem('user-locale'); });

describe('linked listing location picker', () => {
  it('searches only on explicit submit, and a picked result fills county, district and the snapped point', async () => {
    const fetcher = stubPlaces(() => ok({ results: [{ label: '大安森林公園，大安區，臺北市', county: '臺北市', district: '大安區', latitude: 25.0296, longitude: 121.5358 }] }));
    const changes: ListingLocation[] = [];
    render(<Harness changes={changes} />);
    act(() => maps.list[0].handlers.load());
    fireEvent.change(screen.getByLabelText('輸入路名或地標（不用填門牌）'), { target: { value: '大安森林公園' } });
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '搜尋' }));
    fireEvent.click(await screen.findByRole('button', { name: /大安森林公園，大安區，臺北市/ }));
    expect(calls(fetcher, '/places/search')).toEqual([{ query: '大安森林公園' }]);
    expect(fetcher.mock.calls[0][1]?.method).toBe('POST');
    expect(String(fetcher.mock.calls[0][0])).not.toContain('大安');
    // Only the ~2 km grid point leaves the picker; the exact result point stays inside it.
    expect(changes.at(-1)).toEqual({ county: '臺北市', district: '大安區', latitude: '25.03', longitude: '121.53' });
    expect(screen.getByLabelText('縣市')).toHaveValue('臺北市');
    expect(screen.getByLabelText('行政區')).toHaveValue('大安區');
    expect(screen.getByText('商品位置：臺北市大安區附近')).toBeInTheDocument();
    expect(maps.list[0].easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [121.5358, 25.0296], zoom: 13 }));
    expect(maps.markers.at(-1)).toMatchObject({ at: [121.5358, 25.0296], draggable: true, removed: false });
    const area = maps.list[0].sources['listing-public-area'].setData.mock.calls.at(-1)[0];
    expect(area.features[0].geometry.coordinates[0]).toHaveLength(49);
    expect(screen.getByText('淡藍色圓圈是公開位置的大約範圍：買家只看得到這一帶（約 2 公里），看不到大頭針的精確位置。')).toBeInTheDocument();
    expect(screen.getByLabelText('輸入路名或地標（不用填門牌）')).toHaveAttribute('placeholder', '例如：大安森林公園');
    // Enter submits too.
    fireEvent.keyDown(screen.getByLabelText('輸入路名或地標（不用填門牌）'), { key: 'Enter' });
    await waitFor(() => expect(calls(fetcher, '/places/search')).toHaveLength(2));
  });

  it('a district places the pin at its centre, and dragging or tapping lets county and district follow the pin', async () => {
    const fetcher = stubPlaces(query => ok({ results: query === '臺北市大安區' ? [{ label: '大安區，臺北市', county: '臺北市', district: '大安區', latitude: 25.0263, longitude: 121.5436 }] : [{ label: '臺北市', county: '臺北市', district: '', latitude: 25.0375, longitude: 121.5637 }] }),
      point => ok(point.longitude > 121.56 ? { county: '臺北市', district: '信義區' } : { county: '新北市', district: '永和區' }));
    const changes: ListingLocation[] = [];
    render(<Harness changes={changes} />);
    fireEvent.change(screen.getByLabelText('縣市'), { target: { value: '臺北市' } });
    expect(changes.at(-1)).toEqual({ county: '臺北市', district: '', latitude: '', longitude: '' });
    await waitFor(() => expect(maps.list[0].easeTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 10 })));
    expect(maps.markers).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('行政區'), { target: { value: '大安區' } });
    expect(await screen.findByText('已放在大安區中心，可拖曳大頭針調整')).toBeInTheDocument();
    expect(calls(fetcher, '/places/search').map(row => row.query)).toEqual(['臺北市', '臺北市大安區']);
    expect(changes.at(-1)).toEqual({ county: '臺北市', district: '大安區', latitude: '25.03', longitude: '121.55' });
    expect(maps.list[0].easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [121.5436, 25.0263], zoom: 13 }));

    let release!: (reply: Reply) => void;
    fetcher.mockImplementationOnce(async () => new Promise<Reply>(resolve => { release = resolve; }));
    fireEvent.change(screen.getByLabelText('輸入路名或地標（不用填門牌）'), { target: { value: '未送出的文字' } });
    act(() => maps.list[0].handlers.click({ lngLat: { lng: 121.5652, lat: 25.0339 } }));
    expect(await screen.findByText('正在確認行政區…')).toBeInTheDocument();
    // While the district is being checked the old one is gone, so the new point cannot be saved with it.
    expect(changes.at(-1)).toEqual({ county: '', district: '', latitude: '25.03', longitude: '121.57' });
    expect(screen.getByLabelText('縣市')).toHaveValue('');
    expect(screen.getByLabelText('輸入路名或地標（不用填門牌）')).toHaveValue('');
    await act(async () => release(ok({ county: '臺北市', district: '信義區' })));
    expect(changes.at(-1)).toEqual({ county: '臺北市', district: '信義區', latitude: '25.03', longitude: '121.57' });
    expect(calls(fetcher, '/places/reverse').at(-1)).toEqual({ latitude: 25.034, longitude: 121.565 });

    const pin = maps.markers.at(-1);
    pin.setLngLat([121.5146, 25.0018]);
    await act(async () => pin.handlers.dragend());
    await waitFor(() => expect(changes.at(-1)).toEqual({ county: '新北市', district: '永和區', latitude: '25.01', longitude: '121.51' }));
    expect(screen.getByLabelText('縣市')).toHaveValue('新北市');
  });

  it('keeps the pin and lets the menus be chosen by hand when district lookup is unavailable', async () => {
    const fetcher = stubPlaces(() => unavailable(), () => unavailable());
    const changes: ListingLocation[] = [];
    render(<Harness changes={changes} />);
    act(() => maps.list[0].handlers.click({ lngLat: { lng: 121.5436, lat: 25.0263 } }));
    expect(await screen.findByText('行政區查詢暫時連不上，請在上方選擇縣市與行政區')).toBeInTheDocument();
    expect(changes.at(-1)).toEqual({ county: '', district: '', latitude: '25.03', longitude: '121.55' });
    expect(maps.markers.at(-1)).toMatchObject({ removed: false });
    fireEvent.change(screen.getByLabelText('縣市'), { target: { value: '臺北市' } });
    fireEvent.change(screen.getByLabelText('行政區'), { target: { value: '大安區' } });
    expect(changes.at(-1)).toEqual({ county: '臺北市', district: '大安區', latitude: '25.03', longitude: '121.55' });
    expect(calls(fetcher, '/places/search')).toEqual([]);
    expect(maps.markers.at(-1)).toMatchObject({ removed: false });
    expect(screen.getByText('商品位置：臺北市大安區附近')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(forbidden);
  });

  it('says plainly when address search is unavailable or finds nothing, and clears everything on request', async () => {
    let reply: Reply = unavailable();
    stubPlaces(() => reply);
    const changes: ListingLocation[] = [];
    render(<Harness changes={changes} initial={{ county: '臺北市', district: '大安區', latitude: '25.03', longitude: '121.55' }} />);
    expect(maps.markers.at(-1)).toMatchObject({ at: [121.55, 25.03] });
    fireEvent.change(screen.getByLabelText('輸入路名或地標（不用填門牌）'), { target: { value: '某個地址' } });
    fireEvent.click(screen.getByRole('button', { name: '搜尋' }));
    expect(await screen.findByText('地址查詢暫時連不上，可以在下方選擇縣市與行政區，或直接在地圖上點選')).toBeInTheDocument();
    reply = ok({ results: [] });
    fireEvent.click(screen.getByRole('button', { name: '搜尋' }));
    expect(await screen.findByText('找不到這個路名或地標；換個寫法，或直接在地圖上點選')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(forbidden);
    // 清除地點 also ends a search that is still running.
    let release!: (value: Reply) => void;
    reply = new Promise<Reply>(resolve => { release = resolve; }) as unknown as Reply;
    fireEvent.click(screen.getByRole('button', { name: '搜尋' }));
    expect(await screen.findByRole('button', { name: '搜尋中…' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '清除地點' }));
    expect(screen.getByRole('button', { name: '搜尋' })).toBeEnabled();
    expect(screen.getByLabelText('輸入路名或地標（不用填門牌）')).toHaveValue('');
    await act(async () => release(ok({ results: [{ label: '晚到的結果', county: '臺北市', district: '大安區', latitude: 25.03, longitude: 121.55 }] })));
    expect(screen.queryByRole('button', { name: /晚到的結果/ })).toBeNull();
    expect(changes.at(-1)).toEqual(empty);
    expect(maps.markers.at(-1)).toMatchObject({ removed: true });
    expect(screen.getByText('尚未選位置；可以先儲存草稿')).toBeInTheDocument();
  });

  it('uses a district centre only when the result is inside that district, otherwise asks for a tap there', async () => {
    const fetcher = stubPlaces(query => ok({ results: query === '臺北市大安區' ? [{ label: '信義區，臺北市', county: '臺北市', district: '信義區', latitude: 25.033, longitude: 121.565 }] : [] }));
    const changes: ListingLocation[] = [];
    render(<Harness changes={changes} />);
    fireEvent.change(screen.getByLabelText('輸入路名或地標（不用填門牌）'), { target: { value: '未送出的文字' } });
    fireEvent.change(screen.getByLabelText('縣市'), { target: { value: '臺北市' } });
    expect(screen.getByLabelText('輸入路名或地標（不用填門牌）')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('行政區'), { target: { value: '大安區' } });
    expect(await screen.findByText('請在地圖上點選大安區裡的大約位置')).toBeInTheDocument();
    expect(calls(fetcher, '/places/search').map(row => row.query)).toEqual(['臺北市', '臺北市大安區']);
    expect(changes.at(-1)).toEqual({ county: '臺北市', district: '大安區', latitude: '', longitude: '' });
    expect(maps.markers).toHaveLength(0);
    expect(screen.getByText('商品位置：還差地圖上的位置，請在地圖上點選')).toBeInTheDocument();
  });

  it('ignores a superseded district lookup and never lets it overwrite a later menu pick', async () => {
    let release!: (reply: Reply) => void;
    stubPlaces(() => ok({ results: [] }), () => new Promise<Reply>(resolve => { release = resolve; }));
    const changes: ListingLocation[] = [];
    render(<Harness changes={changes} />);
    act(() => maps.list[0].handlers.click({ lngLat: { lng: 121.5436, lat: 25.0263 } }));
    expect(await screen.findByText('正在確認行政區…')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('縣市'), { target: { value: '新北市' } });
    expect(screen.queryByText('正在確認行政區…')).toBeNull();
    expect(changes.at(-1)).toEqual({ county: '新北市', district: '', latitude: '', longitude: '' });
    await act(async () => release(ok({ county: '臺北市', district: '大安區' })));
    expect(changes.at(-1)).toEqual({ county: '新北市', district: '', latitude: '', longitude: '' });
    expect(screen.getByLabelText('縣市')).toHaveValue('新北市');
  });

  it('draws the public circle around the grid cell centre, not the exact pin', () => {
    const ring = publicAreaCircle({ lng: 121.5436, lat: 25.0263 }).geometry.coordinates[0];
    expect(ring).toHaveLength(49);
    const lngs = ring.map(point => point[0]), lats = ring.map(point => point[1]);
    expect((Math.max(...lngs) + Math.min(...lngs)) / 2).toBeCloseTo(121.55, 6);
    expect((Math.max(...lats) + Math.min(...lats)) / 2).toBeCloseTo(25.03, 6);
    expect((Math.max(...lats) - Math.min(...lats)) * 111_320 / 2).toBeCloseTo(1600, -1);
  });
});

describe('address text sent for lookup', () => {
  it('drops house numbers, floors and rooms before anything leaves the browser', async () => {
    const { roadLevel } = await import('../lib/placeLookupWeb');
    expect(roadLevel('合成測試路12-3號')).toBe('合成測試路');
    expect(roadLevel('中山路12之3號5樓之1')).toBe('中山路');
    expect(roadLevel('民生東路三段20巷5弄8號')).toBe('民生東路三段20巷5弄');
    expect(roadLevel('101大樓')).toBe('101大樓');
  });
});
