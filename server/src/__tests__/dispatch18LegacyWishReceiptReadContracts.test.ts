import express from 'express';
import { createHash } from 'node:crypto';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { cloneWishPhoto } from '../lib/cloneWishPhoto';
import { wakeEclawRecognitionWorker } from '../lib/eclawRecognitionQueue';
import itemRoutes from '../routes/itemRoutes';
import wishlistRoutes from '../routes/wishlistRoutes';

jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  // Use a synthetic identity after authentication. No credential is created or sent.
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/cloneWishPhoto', () => ({ cloneWishPhoto: jest.fn() }));
jest.mock('../lib/eclawRecognitionQueue', () => ({ wakeEclawRecognitionWorker: jest.fn() }));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(), $queryRaw: jest.fn(),
    item: { findFirst: jest.fn(), create: jest.fn() },
    wishlist: { update: jest.fn() },
    wishCreateReceipt: { findUnique: jest.fn(), create: jest.fn() },
    legacyWishCreateReceipt: { findUnique: jest.fn(), create: jest.fn() },
  },
}));

const app = express();
app.use('/api/items', itemRoutes);
app.use('/api/wishlists', wishlistRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const clientRequestId = '123e4567-e89b-42d3-a456-426614174000';
const item = { id: 31, wishlistId: 15, name: '合成願望' };

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
});
afterEach(() => {
  expect(db.item.create).not.toHaveBeenCalled();
  expect(db.wishlist.update).not.toHaveBeenCalled();
  expect(db.wishCreateReceipt.create).not.toHaveBeenCalled();
  expect(db.legacyWishCreateReceipt.create).not.toHaveBeenCalled();
  expect(db.$queryRaw).not.toHaveBeenCalled();
  expect(cloneWishPhoto).not.toHaveBeenCalled();
  expect(wakeEclawRecognitionWorker).not.toHaveBeenCalled();
});

it('reads the legacy creation receipt even if its item has been removed and returns 404 for no receipt', async () => {
  const row = { kind: 'LINK', wishlistId: 15, requestHash: 'a'.repeat(64), state: 'CREATED', resourceId: item.id };
  db.legacyWishCreateReceipt.findUnique.mockResolvedValueOnce(row as never).mockResolvedValueOnce(null);
  db.item.findFirst.mockResolvedValueOnce(null);
  const url = '/api/wishlists/create-receipts/' + clientRequestId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ clientRequestId, ...row, deleted: true, resource: null });
  expect(db.legacyWishCreateReceipt.findUnique).toHaveBeenCalledWith({ where: { userId_clientRequestId: { userId: 71, clientRequestId } } });
  expect(db.item.findFirst).toHaveBeenCalledWith({ where: { id: item.id, wishlistId: 15, wishlist: { userId: 71 } } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toMatchObject({ errorCode: 'WISHLIST_NOT_FOUND' });
  expect(db.item.findFirst).toHaveBeenCalledTimes(1);
});

it('reads a clone receipt for the original source and destination and rejects a mismatched destination', async () => {
  const sourceItemId = 20;
  const requestHash = createHash('sha256').update('legacy-wish-clone-v1:20:15').digest('hex');
  const recorded = { kind: 'CLONE', requestHash, resourceId: item.id };
  db.wishCreateReceipt.findUnique.mockResolvedValueOnce(recorded as never).mockResolvedValueOnce(recorded as never);
  db.item.findFirst.mockResolvedValueOnce(item as never);
  const url = '/api/items/clone-receipts/' + clientRequestId;
  const ok = await http.get(url).query({ sourceItemId, targetWishlistId: 15 });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({
    clientRequestId, sourceItemId, targetWishlistId: 15, kind: 'CLONE', state: 'CREATED',
    resourceId: item.id, deleted: false, resource: item,
  });
  expect(db.wishCreateReceipt.findUnique).toHaveBeenCalledWith({ where: { userId_clientRequestId: { userId: 71, clientRequestId } } });
  expect(db.item.findFirst).toHaveBeenCalledWith({ where: { id: item.id, wishlistId: 15, wishlist: { userId: 71 } } });
  const mismatch = await http.get(url).query({ sourceItemId, targetWishlistId: 16 });
  expect(mismatch.status).toBe(409);
  expect(mismatch.body).toMatchObject({ errorCode: 'INVALID_INPUT' });
  expect(mismatch.body).not.toHaveProperty('resource');
  expect(db.item.findFirst).toHaveBeenCalledTimes(1);
});
