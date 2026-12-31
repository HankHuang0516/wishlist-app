// 商品瀏覽次數 route (board 1447): the client reports one open after the detail is shown. A product
// that is not publicly there is not counted, bots and opted-out visitors are not counted, and the
// product read the store app already uses answers exactly as before (no new field is sent to it).
import express from 'express';
import request from 'supertest';

const ID = '0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a11';
const product = { key: `source:${ID}`, kind: 'source', id: ID, title: 'Lamp' };

jest.mock('../middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/discovery', () => ({
  countyOptions: () => [],
  loadDiscovery: async () => [product],
  loadDiscoveryPart: async () => ({ products: [], whole: true }),
  discoveryPage: (items: unknown[]) => ({ items, total: items.length, counts: { listing: 0, source: 1, external: 0 }, nextCursor: null }),
  discoveryQuery: () => ({}),
  DiscoveryError: class DiscoveryError extends Error {
    constructor(public status: number, public code: string) { super(code); }
  },
  recommendedDiscovery: async () => [],
  filterDiscovery: (items: unknown[]) => items,
  wishMatchGroups: async () => ({ groups: [] }),
}));
jest.mock('../lib/discoveryCp', () => ({ attachCp: async (p: unknown) => p, evaluateCp: async () => ({}), cpTargets: () => [] }));
jest.mock('../lib/retailPrices', () => ({ retailReferences: async () => new Map() }));
jest.mock('../lib/publicCatalog', () => ({
  catalogCounties: async () => [],
  catalogDiscoveryPage: async () => ({ items: [] }),
  catalogProduct: async (key: string) => (key === product.key ? product : null),
  catalogReady: async () => true,
}));
jest.mock('../lib/privateStorePreview', () => ({ privateStorePreviewProducts: async () => null }));
jest.mock('../lib/mediaWarm', () => ({ warmThumbnails: () => {} }));
jest.mock('../lib/noAreaCopy', () => ({ shownProducts: (items: unknown[]) => items }));

import { createDiscoveryRoutes } from '../routes/discoveryRoutes';
import { productViews } from '../lib/productViewCounts';

const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';

function site() {
  const app = express();
  app.use(express.json());
  app.use('/api/discovery', createDiscoveryRoutes());
  return app;
}

describe('POST /api/discovery/products/:kind/:id/view', () => {
  let record: jest.SpyInstance;
  beforeEach(() => { record = jest.spyOn(productViews, 'record').mockImplementation(() => {}); });
  afterEach(() => record.mockRestore());

  it('counts one reported open of a public product, answering with nothing new', async () => {
    const response = await request(site()).post(`/api/discovery/products/source/${ID}/view`).set('User-Agent', BROWSER);
    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(`source:${ID}`);
  });

  it('does not count a product that is not there', async () => {
    const missing = '0e3c5a56-6d2f-4a0b-9d9b-6d6f1c2b7a12';
    const response = await request(site()).post(`/api/discovery/products/source/${missing}/view`).set('User-Agent', BROWSER);
    expect(response.status).toBe(404);
    expect(record).not.toHaveBeenCalled();
  });

  it('does not count bots or visitors who turned usage statistics off', async () => {
    const app = site();
    const bot = await request(app).post(`/api/discovery/products/source/${ID}/view`)
      .set('User-Agent', 'Mozilla/5.0 (compatible; Googlebot/2.1)');
    const optedOut = await request(app).post(`/api/discovery/products/source/${ID}/view`)
      .set('User-Agent', BROWSER).set('DNT', '1');
    expect(bot.status).toBe(204);
    expect(optedOut.status).toBe(204);
    expect(record).not.toHaveBeenCalled();
  });

  it('the product read answers as before, with no view count added', async () => {
    const response = await request(site()).get(`/api/discovery/products/source/${ID}`).set('User-Agent', BROWSER);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [product], total: 1, counts: { listing: 0, source: 1, external: 0 }, nextCursor: null,
    });
    expect(record).not.toHaveBeenCalled();
  });
});
