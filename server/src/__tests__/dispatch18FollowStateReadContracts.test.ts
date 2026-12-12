import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import socialRoutes from '../routes/socialRoutes';

jest.mock('../middleware/auth', () => ({
  // Start with synthetic verified identity; no credential is created or sent.
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/jwtConfig', () => ({
  ...jest.requireActual('../lib/jwtConfig'),
  decodeUserSessionJwt: jest.fn(() => ({ id: 71, authVersion: 2 })),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(), $queryRaw: jest.fn(),
    user: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
    follow: { count: jest.fn(), findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
    followOperationReceipt: { findUnique: jest.fn(), create: jest.fn() },
  },
}));

const app = express();
app.use('/api/users', socialRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const actionId = '123e4567-e89b-42d3-a456-426614174000';
const fresh = { followingVersion: 5, isPremium: false, maxFollowing: 10 };

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  db.$queryRaw.mockResolvedValue([{ id: 71 }, { id: 72 }]);
  (db.user.findUnique as jest.Mock).mockImplementation(async (args: { where: { id: number } }) => (
    args.where.id === 71 ? { id: 71, authVersion: 2, apiKey: null, ...fresh } :
      args.where.id === 72 ? { id: 72 } : null
  ));
  db.user.findUniqueOrThrow.mockResolvedValue(fresh as never);
  db.follow.count.mockResolvedValue(3);
  db.follow.findUnique.mockResolvedValue({ followerId: 71 } as never);
});
afterEach(() => {
  expect(db.user.update).not.toHaveBeenCalled();
  expect(db.follow.create).not.toHaveBeenCalled();
  expect(db.follow.upsert).not.toHaveBeenCalled();
  expect(db.follow.deleteMany).not.toHaveBeenCalled();
  expect(db.followOperationReceipt.create).not.toHaveBeenCalled();
});

it('returns the signed-in follower snapshot and rejects invalid target IDs before the transaction', async () => {
  const ok = await http.get('/api/users/me/follow-state/72');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ userId: 71, targetUserId: 72, targetExists: true, isFollowing: true, followingCount: 3, ...fresh });
  expect(db.follow.count).toHaveBeenCalledWith({ where: { followerId: 71 } });
  expect(db.follow.findUnique).toHaveBeenCalledWith({ where: { followerId_followingId: { followerId: 71, followingId: 72 } }, select: { followerId: true } });
  const invalid = await http.get('/api/users/me/follow-state/0');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ errorCode: 'FOLLOW_REJECTED' });
  expect(db.$transaction).toHaveBeenCalledTimes(1);
});

it('reads a prior follow receipt separately from current state and returns 404 when the receipt is missing', async () => {
  const createdAt = new Date('2026-12-12T00:00:00Z');
  const receipt = { clientActionId: actionId, targetUserId: 72, requestHash: 'b'.repeat(64),
    wanted: false, expectedVersion: 2, state: 'APPLIED', appliedVersion: 3, createdAt };
  db.followOperationReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  const url = '/api/users/me/follow-operations/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({
    receipt: { ...receipt, createdAt: createdAt.toISOString() },
    current: { userId: 71, targetUserId: 72, targetExists: true, isFollowing: true, followingCount: 3, ...fresh },
  });
  expect(db.followOperationReceipt.findUnique).toHaveBeenCalledWith({ where: { userId_clientActionId: { userId: 71, clientActionId: actionId } } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ errorCode: 'FOLLOW_REJECTED' });
  expect(db.follow.findUnique).toHaveBeenCalledTimes(1);
  expect(db.follow.count).toHaveBeenCalledTimes(1);
});
