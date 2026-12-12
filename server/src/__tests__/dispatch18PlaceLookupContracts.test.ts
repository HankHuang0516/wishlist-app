import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { resetPlaceLookup } from '../lib/placeLookup';
import placeRoutes from '../routes/placeRoutes';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../config/constants', () => ({ getClientUrl: () => 'https://example.invalid' }));

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/places', placeRoutes);
const http = createLoopbackRequest(app);
let provider: jest.SpyInstance;

beforeEach(() => {
  resetPlaceLookup();
  // The real lookup code reaches this fake responder; no fetch leaves the process.
  provider = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected synthetic lookup'));
});
afterEach(() => {
  provider.mockRestore();
  resetPlaceLookup();
});

function outboundPath(kind: string) {
  const [url] = provider.mock.calls[0];
  const outbound = new URL(String(url));
  expect(outbound.pathname.endsWith('/' + kind)).toBe(true);
  return outbound.searchParams;
}

it('place search checks the body, strips synthetic house and floor numbers, and returns a normalized district', async () => {
  provider.mockResolvedValueOnce(new Response(JSON.stringify([{
    lat: '25.01', lon: '121.46', display_name: '合成道路, 板橋區, 新北市, 台灣',
    address: { city: '新北市', district: '板橋區' },
  }]), { status: 200 }));
  const ok = await http.post('/api/places/search').send({ query: '合成道路 123號 8樓' });
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ results: [{
    label: '合成道路，板橋區，新北市', county: '新北市', district: '板橋區', latitude: 25.01, longitude: 121.46,
  }] });
  expect(outboundPath('search').get('q')).toBe('合成道路');
  const invalid = await http.post('/api/places/search').send({ query: '路' });
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('PLACE_QUERY_INVALID');
  expect(provider).toHaveBeenCalledTimes(1);
});

it('reverse lookup rounds synthetic coordinates before looking up the district and rejects an out-of-range point', async () => {
  provider.mockResolvedValueOnce(new Response(JSON.stringify({
    address: { city: '新北市', district: '板橋區' },
  }), { status: 200 }));
  const ok = await http.post('/api/places/reverse').send({ latitude: 25.01234, longitude: 121.45678 });
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ county: '新北市', district: '板橋區' });
  const sent = outboundPath('reverse');
  expect(sent.get('lat')).toBe('25.012');
  expect(sent.get('lon')).toBe('121.457');
  const invalid = await http.post('/api/places/reverse').send({ latitude: 0, longitude: 0 });
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('PLACE_POINT_INVALID');
  expect(provider).toHaveBeenCalledTimes(1);
});

it.each([
  ['/api/places/search', { query: '合成道路' }],
  ['/api/places/reverse', { latitude: 25.01, longitude: 121.46 }],
])('keeps a simulated provider outage distinct from no results for %s', async (path, input) => {
  provider.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const unavailable = await http.post(path).send(input);
  expect(unavailable.status).toBe(503);
  expect(unavailable.body).toEqual({
    error: '地址查詢暫時連不上，仍可在地圖上拖曳大頭針選位', errorCode: 'PLACE_LOOKUP_UNAVAILABLE',
  });
  expect(provider).toHaveBeenCalledTimes(1);
});
