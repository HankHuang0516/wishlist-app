import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import productInterestRoutes from '../routes/productInterestRoutes';

jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  // Signed-in receipt handling starts after login. The snapshot uses the real guest path.
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/listingCreation', () => ({
  ...jest.requireActual('../lib/listingCreation'),
  listingCreationGate: jest.fn(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(), $queryRaw: jest.fn(),
    listing: { findMany: jest.fn() },
    productInterest: { findMany: jest.fn(), findUnique: jest.fn(), upsert: jest.fn() },
    productInterestOperation: { findUnique: jest.fn(), create: jest.fn() },
  },
}));

const app = express();
app.use('/api/product-interest', productInterestRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const visibleId = '123e4567-e89b-42d3-a456-426614174000';
const missingId = '123e4567-e89b-42d3-a456-426614174001';
const actionId = '123e4567-e89b-42d3-a456-426614174002';
const key = 'listing:' + visibleId;
const absentKey = 'listing:' + missingId;
const receipt = {
  clientActionId: actionId, productKey: key, state: 'APPLIED',
  appliedVersion: 1, createdAt: '2026-12-12T00:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
});
afterEach(() => {
  expect(db.productInterest.upsert).not.toHaveBeenCalled();
  expect(db.productInterestOperation.create).not.toHaveBeenCalled();
});

it('returns public counts for visible products only and rejects duplicate keys before reading', async () => {
  db.listing.findMany.mockResolvedValueOnce([
    { id: visibleId, ownerUserId: 84, status: 'ACTIVE', expiresAt: new Date('2099-01-01T00:00:00Z') },
  ] as never);
  db.$queryRaw.mockResolvedValueOnce([{ productKey: key, count: BigInt(3) }])
    .mockResolvedValueOnce([{ productKey: key, count: BigInt(2) }]).mockResolvedValueOnce([]);
  const ok = await http.get('/api/product-interest').query({ keys: key + ',' + absentKey });
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({
    capturedAt: expect.any(String), windowDays: 7,
    items: [{ productKey: key, canLike: false, likedCount: 3, inquiringCount: 2, inquiryKind: 'DIRECT', own: null }],
  });
  expect(db.listing.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({
      id: expect.objectContaining({ in: [visibleId, missingId] }),
      OR: [{ status: { in: ['ACTIVE', 'RESERVED'] }, expiresAt: { gt: expect.any(Date) } }],
    }),
  }));
  expect(db.$queryRaw).toHaveBeenCalledTimes(3);
  for (const [query] of db.$queryRaw.mock.calls) {
    expect(query).toMatchObject({ values: expect.arrayContaining([key]) });
    expect(query).not.toMatchObject({ values: expect.arrayContaining([absentKey]) });
  }
  expect(db.productInterest.findMany).not.toHaveBeenCalled();
  const duplicate = await http.get('/api/product-interest').query({ keys: key + ',' + key });
  expect(duplicate.status).toBe(400);
  expect(duplicate.body).toEqual({ errorCode: 'INTEREST_INPUT_REJECTED' });
  expect(db.$transaction).toHaveBeenCalledTimes(1);
});

it('reads a synthetic action receipt with its current state and rejects an inconsistent product key', async () => {
  db.productInterestOperation.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(receipt as never);
  db.productInterest.findUnique.mockResolvedValueOnce({ liked: false, version: 2 } as never);
  const url = '/api/product-interest/operations/' + actionId;
  const ok = await http.get(url).query({ productKey: key });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt, current: { liked: false, version: 2 } });
  expect(db.productInterestOperation.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId_clientActionId: { userId: 71, clientActionId: actionId } },
  }));
  expect(db.productInterest.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId_productKey: { userId: 71, productKey: key } },
  }));
  const mismatch = await http.get(url).query({ productKey: absentKey });
  expect(mismatch.status).toBe(400);
  expect(mismatch.body).toEqual({ errorCode: 'INTEREST_INPUT_REJECTED' });
  expect(db.productInterest.findUnique).toHaveBeenCalledTimes(1);
});
