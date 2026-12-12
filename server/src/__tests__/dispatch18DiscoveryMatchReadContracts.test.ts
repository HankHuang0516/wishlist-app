import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { catalogPart } from '../lib/publicCatalog';
import type { DiscoveryProduct } from '../lib/discovery';
import { createDiscoveryRoutes } from '../routes/discoveryRoutes';

// Start after session verification; this test never handles credentials.
jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: { item: { findMany: jest.fn() }, listing: { findMany: jest.fn() } },
}));
jest.mock('../lib/publicCatalog', () => ({
  catalogReady: jest.fn(async () => true),
  catalogPart: jest.fn(),
}));
jest.mock('../lib/privateStorePreview', () => ({ privateStorePreviewProducts: jest.fn(async () => null) }));
jest.mock('../lib/retailPrices', () => ({ retailReferences: jest.fn(async () => new Map()) }));
jest.mock('../lib/mediaWarm', () => ({ warmThumbnails: jest.fn(async () => ({ considered: 0, read: 0 })) }));

const app = express();
app.use('/api/discovery', createDiscoveryRoutes());
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const candidates = jest.mocked(catalogPart);
const wish = { id: 31, name: 'Lumina', maxPrice: 300, priceCurrency: 'TWD', wishlist: { id: 15, title: '合成清單' } };
function product(id: string, price: number, date: string): DiscoveryProduct {
  return {
    id, key: 'listing:' + id, kind: 'listing', title: 'Lumina 測試檯燈', description: '',
    mainId: 'home', subId: 'unclassified', classificationMethod: 'TITLE_RULE',
    price, priceText: String(price), currency: 'TWD', priceUnitVerified: true,
    thumbnailUrl: null, photos: [], county: null, district: null, condition: 'UNKNOWN',
    sourceLabel: '測試刊登', stockStatus: 'ACTIVE', canonicalUrl: null, detailPath: '/listings/' + id,
    date, dateBasis: 'PUBLISHED', dateEarliest: null,
  };
}
const older = product('qa-older', 300, '2026-12-01T00:00:00Z');
const newer = product('qa-newer', 250, '2026-12-02T00:00:00Z');
const expensive = product('qa-expensive', 301, '2026-12-03T00:00:00Z');
const mine = product('qa-own', 200, '2026-12-04T00:00:00Z');
const other = { ...product('qa-other', 200, '2026-12-05T00:00:00Z'), title: '其他品牌測試檯燈' };

beforeEach(() => {
  jest.clearAllMocks();
  db.item.findMany.mockResolvedValue([wish] as never);
  db.listing.findMany.mockResolvedValue([{ id: mine.id }] as never);
  candidates.mockResolvedValue([older, expensive, newer, other, mine]);
});

it('recommends candidates for the selected synthetic wish and rejects an invalid wish ID before any read', async () => {
  const ok = await http.get('/api/discovery/for-you?wish=31');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body.total).toBe(3);
  expect(ok.body.items.map((item: DiscoveryProduct) => item.id)).toEqual([mine.id, newer.id, older.id]);
  expect(ok.body.items[0].match).toEqual({ wishItemId: 31, reasons: ['NAME', 'BUDGET'], score: 100 });
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { wishlist: { userId: 71 }, isPurchased: false, isHidden: false, id: 31 },
  }));
  expect(candidates).toHaveBeenCalledWith({ words: ['lumina'] }, expect.any(Date), false, true);
  const invalid = await http.get('/api/discovery/for-you?wish=0');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ errorCode: 'INVALID_DISCOVERY_QUERY' });
  expect(db.item.findMany).toHaveBeenCalledTimes(1);
  expect(candidates).toHaveBeenCalledTimes(1);
});

it('returns home wish groups without the owner’s own listing and distinguishes unavailable from no matches', async () => {
  const ok = await http.get('/api/discovery/wish-matches');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body.complete).toBe(true);
  expect(ok.body.groups).toHaveLength(1);
  expect(ok.body.groups[0]).toMatchObject({ wish, total: 2 });
  expect(ok.body.groups[0].items.map((item: DiscoveryProduct) => item.id)).toEqual([newer.id, older.id]);
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { wishlist: { userId: 71 }, isPurchased: false, isHidden: false }, take: 50,
  }));
  expect(db.listing.findMany).toHaveBeenCalledWith({ where: { ownerUserId: 71 }, select: { id: true } });
  candidates.mockRejectedValueOnce(Error('synthetic catalog unavailable'));
  const unavailable = await http.get('/api/discovery/wish-matches');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body).toEqual({ errorCode: 'DISCOVERY_UNAVAILABLE' });
  expect(db.listing.findMany).toHaveBeenCalledTimes(1);
});
