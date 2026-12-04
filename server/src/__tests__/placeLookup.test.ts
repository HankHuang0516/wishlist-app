import { placeAt, resetPlaceLookup, roadLevel, searchPlaces, taiwanArea } from '../lib/placeLookup';

const response = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;

describe('listing place lookup', () => {
  beforeEach(() => resetPlaceLookup());

  it('maps geocoder address parts to this app\'s county and district names', () => {
    expect(taiwanArea(['大安區', '台北市', '106', '臺灣'])).toEqual({ county: '臺北市', district: '大安區' });
    expect(taiwanArea(['竹北市', '新竹縣'])).toEqual({ county: '新竹縣', district: '竹北市' });
    expect(taiwanArea(['Tokyo'])).toEqual({ county: '', district: '' });
  });

  it('searches Taiwan only, in Traditional Chinese, with a named agent; repeats come from the cache', async () => {
    const fetcher = jest.fn(async (_url: string, _init?: RequestInit) => response([
      { lat: '25.0330', lon: '121.5654', display_name: '台北101, 信義路五段, 信義區, 臺北市, 110, 臺灣', address: { city: '臺北市', suburb: '信義區' } },
      { lat: '35.6', lon: '139.7', display_name: 'Tokyo', address: { city: 'Tokyo' } },
    ]));
    const results = await searchPlaces('台北101', fetcher as unknown as typeof fetch);
    expect(results).toEqual([{ label: '台北101，信義路五段，信義區，臺北市', county: '臺北市', district: '信義區', latitude: 25.033, longitude: 121.5654 }]);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toContain('countrycodes=tw');
    expect(url).toContain('accept-language=zh-TW');
    expect((init!.headers as Record<string, string>)['User-Agent']).toMatch(/^WishlistAI-listing-location\//);
    await searchPlaces('台北101', fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('asks for a point rounded to ~110 m and reports the district there', async () => {
    const fetcher = jest.fn(async (_url: string) => response({ address: { suburb: '大安區', city: '臺北市' } }));
    expect(await placeAt(25.026_381, 121.543_219, fetcher as unknown as typeof fetch)).toEqual({ county: '臺北市', district: '大安區' });
    expect(fetcher.mock.calls[0][0]).toContain('lat=25.026&lon=121.543');
  });

  it('sends road-level text only: no house numbers, floors or rooms', async () => {
    expect(roadLevel('台北市大安區新生南路二段1號3樓')).toBe('台北市大安區新生南路二段');
    expect(roadLevel('忠孝東路四段100號之2')).toBe('忠孝東路四段');
    expect(roadLevel('101大樓')).toBe('101大樓');
    expect(roadLevel('合成測試路12-3號')).toBe('合成測試路');
    expect(roadLevel('中山路12之3號5樓之1')).toBe('中山路');
    const fetcher = jest.fn(async (_url: string) => response([]));
    await searchPlaces('信義路五段7號12樓', fetcher as unknown as typeof fetch);
    expect(decodeURIComponent(fetcher.mock.calls[0][0])).toContain('q=信義路五段&');
  });

  it('asks the upstream once for identical lookups made at the same time', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const fetcher = jest.fn(async (_url: string) => { await gate; return response({ address: { city: '臺北市', suburb: '大安區' } }); });
    const both = Promise.all([placeAt(25.03, 121.54, fetcher as unknown as typeof fetch), placeAt(25.03, 121.54, fetcher as unknown as typeof fetch)]);
    await new Promise(resolve => setTimeout(resolve, 10));
    release();
    expect(await both).toEqual([{ county: '臺北市', district: '大安區' }, { county: '臺北市', district: '大安區' }]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('answers at once when the queue is full instead of piling requests up', async () => {
    const fetcher = jest.fn(() => new Promise<Response>(() => undefined));
    const pending = Array.from({ length: 21 }, (_, i) => placeAt(23 + i * 0.01, 121, fetcher as unknown as typeof fetch).catch(error => error));
    const last = await pending[20];
    expect(last).toBeInstanceOf(Error);
  });

  it('reports the lookup as unavailable instead of guessing', async () => {
    const fetcher = jest.fn(async () => response({}, false));
    await expect(searchPlaces('大安森林公園', fetcher as unknown as typeof fetch)).rejects.toThrow();
  });
});
