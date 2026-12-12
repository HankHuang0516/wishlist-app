import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { createDiscoveryRoutes } from '../routes/discoveryRoutes';
import { catalogDiscoveryPage, catalogProduct } from '../lib/publicCatalog';

jest.mock('../lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('../lib/publicCatalog', () => ({
  catalogReady: jest.fn(async () => true),
  catalogDiscoveryPage: jest.fn(),
  catalogProduct: jest.fn(),
  catalogCounties: jest.fn(async () => []),
}));
jest.mock('../lib/privateStorePreview', () => ({ privateStorePreviewProducts: jest.fn(async () => null) }));
jest.mock('../lib/retailPrices', () => ({ retailReferences: jest.fn(async () => new Map()) }));
jest.mock('../lib/mediaWarm', () => ({ warmThumbnails: jest.fn(async () => ({ considered: 0, read: 0 })) }));
jest.mock('../lib/discovery', () => ({
  ...jest.requireActual('../lib/discovery'),
  loadDiscoveryPart: jest.fn(async () => ({ products: [], whole: true })),
}));

const id = '123e4567-e89b-42d3-a456-426614174000';
const product = {
  kind: 'source', id, key: 'source:' + id, title: '合成二手檯燈',
  description: '測試用資料', mainId: 'home', subId: 'unclassified', classificationMethod: 'TITLE_RULE',
  price: 200, priceText: '200', currency: 'TWD', priceUnitVerified: true, thumbnailUrl: null,
  photos: [], county: '臺北市', district: null, condition: 'UNKNOWN', sourceLabel: '測試來源',
  stockStatus: 'UNKNOWN', canonicalUrl: null, detailPath: '/explore',
  date: '2026-10-24T00:00:00Z', dateBasis: 'SOURCE_POST_RANGE', dateEarliest: null,
};

const app = express();
app.use('/api/discovery', createDiscoveryRoutes());
const http = createLoopbackRequest(app);
const page = catalogDiscoveryPage as jest.Mock;
const direct = catalogProduct as jest.Mock;

it('serves the public discovery page and keeps an unavailable catalog distinct from empty results', async () => {
  page.mockResolvedValueOnce({ items: [product], total: 1, nextCursor: null });
  const ok = await http.get('/api/discovery?limit=10');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [{ id, title: product.title }], total: 1, nextCursor: null });
  page.mockRejectedValueOnce(Error('synthetic catalog unavailable'));
  const unavailable = await http.get('/api/discovery?limit=10');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body).toEqual({ errorCode: 'DISCOVERY_UNAVAILABLE' });
});

it('returns a public product and reports when the same synthetic listing is no longer available', async () => {
  direct.mockResolvedValueOnce(product).mockResolvedValueOnce(null);
  const url = '/api/discovery/products/source/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body.items.map((item: { id: string }) => item.id)).toEqual([id]);
  const gone = await http.get(url);
  expect(gone.status).toBe(404);
  expect(gone.body).toEqual({ errorCode: 'DISCOVERY_PRODUCT_UNAVAILABLE' });
});

it('shows an empty CP shortlist and rejects a price range with max below min', async () => {
  const ok = await http.get('/api/discovery/cp');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [], cpStatus: { evaluated: 0, scored: 0, threshold: 75 } });
  const bad = await http.get('/api/discovery/cp?min=200&max=100');
  expect(bad.status).toBe(400);
  expect(bad.body).toEqual({ errorCode: 'INVALID_DISCOVERY_QUERY' });
});
