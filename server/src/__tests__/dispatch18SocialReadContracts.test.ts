import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import socialRoutes from '../routes/socialRoutes';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    user: { findMany: jest.fn(), findUnique: jest.fn() },
    follow: { findMany: jest.fn() },
    listing: { findMany: jest.fn() },
    wishlist: { findMany: jest.fn() },
  },
}));

const app = express();
app.use('/api/users', socialRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const profile = {
  id: 72, name: '合成店家', nicknames: null, phoneNumber: null, isPhoneVisible: false,
  avatarUrl: null, isAvatarVisible: false, birthday: null, isBirthdayVisible: false,
};

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (action: (tx: typeof prisma) => Promise<unknown>) => action(prisma));
});

it('user search returns a synthetic social card and rejects a blank search', async () => {
  db.user.findMany.mockResolvedValueOnce([{ ...profile, followedBy: [{ followerId: 71 }] }] as never);
  const good = await http.get('/api/users/search').query({ query: '合成店家' });
  expect(good.status).toBe(200);
  expect(good.body).toEqual([{
    id: 72, name: profile.name, nicknames: null, phoneNumber: null, avatarUrl: null, birthday: null, isFollowing: true,
  }]);
  expect(good.headers['cache-control']).toBe('private, no-store');
  expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ id: { not: 71 } }),
  }));
  const invalid = await http.get('/api/users/search').query({ query: '   ' });
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ error: 'Search query is required' });
  expect(db.user.findMany).toHaveBeenCalledTimes(1);
});

it('following returns mutual status and distinguishes an unavailable read', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    db.follow.findMany.mockResolvedValueOnce([
      { following: { ...profile, following: [{ followerId: profile.id }] } },
      { following: { ...profile, id: 73, name: '另一個合成店家', following: [] } },
    ] as never).mockRejectedValueOnce(new Error('synthetic read unavailable'));
    const ok = await http.get('/api/users/following');
    expect(ok.status).toBe(200);
    expect(ok.body.map((friend: { id: number; isMutual: boolean })=>[friend.id,friend.isMutual])).toEqual([[72,true],[73,false]]);
    expect(db.follow.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { followerId: 71 } }));
    const unavailable = await http.get('/api/users/following');
    expect(unavailable.status).toBe(500);
    expect(unavailable.body.error).toBe('Failed to get following list');
    expect(db.follow.findMany).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
  }
});

it('upcoming birthdays returns a synthetic birthday in the window and rejects unsupported options', async () => {
  const now = new Date();
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()+1));
  const birthday = new Date(Date.UTC(2000,tomorrow.getUTCMonth(),tomorrow.getUTCDate()));
  db.follow.findMany.mockResolvedValueOnce([{ following: { ...profile, birthday } }] as never);
  const ok = await http.get('/api/users/upcoming-birthdays');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual([{
    id: 72, name: profile.name, nicknames: null, avatarUrl: null,
    birthday: birthday.toISOString(), nextBirthday: tomorrow.toISOString(),
  }]);
  expect(db.follow.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { followerId: 71, following: { isBirthdayVisible: true, birthday: { not: null } } },
  }));
  const invalid = await http.get('/api/users/upcoming-birthdays').query({ days: 7 });
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ errorCode: 'INVALID_INPUT' });
  expect(db.follow.findMany).toHaveBeenCalledTimes(1);
});

it('guest storefront returns a synthetic seller page and handles a missing seller', async () => {
  const joined = new Date('2025-01-01T00:00:00Z');
  const listing = { id: '123e4567-e89b-42d3-a456-426614174000', title: '合成賣場檯燈' };
  db.user.findUnique.mockResolvedValueOnce({ ...profile, createdAt: joined, isEmailVerified: true } as never)
    .mockResolvedValueOnce(null);
  db.listing.findMany.mockResolvedValueOnce([listing] as never);
  const url = '/api/users/72/storefront';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({
    seller: { id: 72, name: profile.name, avatarUrl: null, joinedAt: joined.toISOString(), emailVerified: true },
    isFollowing: false, blockedByMe: false, blockedByOther: false, items: [listing], nextCursor: null,
  });
  expect(db.listing.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ ownerUserId: 72, status: { in: ['ACTIVE','RESERVED'] } }),
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '賣場不存在' });
  expect(db.listing.findMany).toHaveBeenCalledTimes(1);
});

it('public wishlist collection returns the visible synthetic items and rejects an invalid user ID', async () => {
  const day = new Date('2025-01-01T00:00:00Z');
  db.wishlist.findMany.mockResolvedValueOnce([{
    id: 21, title: '合成公開願望', description: null, isPublic: true,
    createdAt: day, updatedAt: day, items: [{ id: 301, name: '合成檯燈' }],
  }] as never);
  const ok = await http.get('/api/users/72/wishlists');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject([{
    id: 21, title: '合成公開願望', items: [{ id: 301, name: '合成檯燈' }], _count: { items: 1 },
  }]);
  expect(db.wishlist.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: 72, isPublic: true },
    select: expect.objectContaining({ items: expect.objectContaining({ where: { isHidden: false } }) }),
  }));
  const invalid = await http.get('/api/users/0/wishlists');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ error: 'Invalid user ID', errorCode: 'INVALID_INPUT' });
  expect(db.wishlist.findMany).toHaveBeenCalledTimes(1);
});
