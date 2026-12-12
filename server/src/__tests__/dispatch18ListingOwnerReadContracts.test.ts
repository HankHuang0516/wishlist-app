import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import listingRoutes from '../routes/listingRoutes';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
// Receipt response tests start after the authentication boundary. No credentials are supplied or inspected.
jest.mock('../lib/listingCreation', () => ({
  ...jest.requireActual('../lib/listingCreation'),
  listingCreationGate: jest.fn(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    listing: { findFirst: jest.fn(), findMany: jest.fn() },
    item: { findFirst: jest.fn(), findMany: jest.fn() },
    listingCreateReceipt: { findUnique: jest.fn() },
    listingManagementReceipt: { findUnique: jest.fn() },
  },
}));

const app = express();
app.use('/api/listings', listingRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const actionId = '123e4567-e89b-42d3-a456-426614174000';
const listing = { id: '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ownerUserId: 71, title: '合成刊登' };
const wish = { id: 31, name: '一', maxPrice: null, priceCurrency: null, wishlist: { id: 15, title: '合成願望清單', isPublic: false } };
const createdAt = new Date('2026-12-01T00:00:00Z');

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (action: (tx: typeof prisma) => Promise<unknown>) => action(prisma));
});

it('my listings returns the synthetic owner’s page and rejects an invalid size', async () => {
  db.listing.findMany.mockResolvedValueOnce([listing] as never);
  const ok = await http.get('/api/listings/mine?limit=1');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [listing], nextCursor: null });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.listing.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerUserId: 71 }, take: 2 }));
  const invalid = await http.get('/api/listings/mine?limit=0');
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('INVALID_LISTING_INPUT');
  expect(db.listing.findMany).toHaveBeenCalledTimes(1);
});

it('matchable wishes returns a synthetic wish page and distinguishes a missing page cursor', async () => {
  db.item.findMany.mockResolvedValueOnce([wish] as never);
  db.item.findFirst.mockResolvedValueOnce(null);
  const ok = await http.get('/api/listings/match-wishes?limit=1');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [wish], nextCursor: null });
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { wishlist: { userId: 71 }, isHidden: false, isPurchased: false }, take: 2,
  }));
  const missing = await http.get('/api/listings/match-wishes?cursor=32');
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '找不到願望分頁' });
  expect(db.item.findMany).toHaveBeenCalledTimes(1);
});

it('single-wish matches shows the insufficient-name state and handles a missing wish', async () => {
  db.item.findFirst.mockResolvedValueOnce(wish as never).mockResolvedValueOnce(null);
  const url = '/api/listings/matches?wishItemId=31';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [], nextCursor: null, scannedCandidates: 0 });
  expect(ok.body.notice).toContain('願望名稱資訊不足');
  expect(db.item.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 31, wishlist: { userId: 71 }, isHidden: false, isPurchased: false },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('WISH_MATCH_NOT_FOUND');
  expect(db.listing.findMany).not.toHaveBeenCalled();
});

it('home matches groups a synthetic wish and rejects an invalid match limit', async () => {
  db.item.findMany.mockResolvedValueOnce([wish] as never);
  const ok = await http.get('/api/listings/home-matches?limit=1&matchLimit=1');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({
    groups: [{ wish, items: [], nextCursor: null }], matchLimit: 1, nextCursor: null, scope: { bbox: '117,20,123.8,26.6' },
  });
  const invalid = await http.get('/api/listings/home-matches?matchLimit=0');
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('INVALID_WISH_MATCH_INPUT');
  expect(db.item.findMany).toHaveBeenCalledTimes(1);
  expect(db.listing.findMany).not.toHaveBeenCalled();
});

it('creation receipt returns a known synthetic listing and handles an absent receipt', async () => {
  const receipt = { clientListingId: actionId, requestHash: '0'.repeat(64), state: 'CREATED', listingId: listing.id, createdAt };
  db.listingCreateReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  db.listing.findFirst.mockResolvedValueOnce(listing as never);
  const url = '/api/listings/creation-receipts/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: createdAt.toISOString() }, listing });
  expect(db.listing.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: listing.id, ownerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('LISTING_CREATE_NOT_FOUND');
  expect(db.listing.findFirst).toHaveBeenCalledTimes(1);
});

it('management receipt returns a known synthetic edit result and handles an absent receipt', async () => {
  const receipt = {
    clientActionId: actionId, listingId: listing.id, kind: 'EDIT', expectedVersion: 1,
    requestHash: '0'.repeat(64), state: 'APPLIED', reason: null, appliedVersion: 2, createdAt,
  };
  db.listingManagementReceipt.findUnique.mockResolvedValueOnce({ ...receipt, mapVisibleUntil: null } as never)
    .mockResolvedValueOnce(null);
  const url = '/api/listings/management-operations/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: createdAt.toISOString() } });
  expect(db.listingManagementReceipt.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId_clientActionId: { userId: 71, clientActionId: actionId } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('MANAGEMENT_NOT_FOUND');
  expect(db.listingManagementReceipt.findUnique).toHaveBeenCalledTimes(2);
});
