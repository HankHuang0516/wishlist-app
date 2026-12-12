import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { refreshBilling, verifiedPremium } from '../lib/billingService';
import { getAiUsageInfo } from '../lib/usageService';
import userRoutes from '../routes/userRoutes';

jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/billingService', () => ({
  ...jest.requireActual('../lib/billingService'),
  refreshBilling: jest.fn(),
  verifiedPremium: jest.fn(),
}));
jest.mock('../lib/usageService', () => ({
  ...jest.requireActual('../lib/usageService'),
  getAiUsageInfo: jest.fn(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    user: { findUnique: jest.fn() },
    item: { findMany: jest.fn() },
    purchase: { findMany: jest.fn() },
    follow: { findUnique: jest.fn() },
  },
}));

const app = express();
app.use('/api/users', userRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const date = '2026-12-12T00:00:00.000Z';

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
});
async function withoutExpectedErrorLog(run: () => Promise<void>) {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try { await run(); } finally { log.mockRestore(); }
}

it('returns the synthetic settings profile without inventing a contact phone and returns 404 for a missing account', async () => {
  const profile = { id: 71, name: '合成帳號', phoneNumber: null, isPremium: false };
  db.user.findUnique.mockResolvedValueOnce(profile as never).mockResolvedValueOnce(null);
  jest.mocked(verifiedPremium).mockResolvedValueOnce(true);
  const ok = await http.get('/api/users/me');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ ...profile, isPremium: true, phoneNumber: 'account:71', contactPhoneNumber: null, phoneNumberIsLegacyIdentifier: true });
  const select = db.user.findUnique.mock.calls[0][0]?.select;
  expect(select).not.toHaveProperty('password');
  expect(select).not.toHaveProperty('apiKey');
  expect(refreshBilling).toHaveBeenCalledWith(71);
  const missing = await http.get('/api/users/me');
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('USER_NOT_FOUND');
  expect(refreshBilling).toHaveBeenCalledTimes(1);
});

it('returns a limited claim history entry after another owner makes the wishlist private', async () => {
  const row = { id: 31, name: '合成願望', price: null, currency: null, link: null, imageUrl: null, updatedAt: new Date(date), isHidden: false,
    wishlist: { title: '合成清單', userId: 72, isPublic: true, user: { id: 72, name: '合成店家', nicknames: null, avatarUrl: 'https://example.invalid/qa.png', isAvatarVisible: false } } };
  db.item.findMany.mockResolvedValueOnce([row] as never).mockResolvedValueOnce([{ ...row, wishlist: { ...row.wishlist, isPublic: false } }] as never);
  const ok = await http.get('/api/users/me/purchases');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual([{ id: 31, name: row.name, price: null, currency: null, link: null, imageUrl: null, updatedAt: date, unavailable: false,
    wishlist: { title: row.wishlist.title, user: { id: 72, name: row.wishlist.user.name, nicknames: null, avatarUrl: null } } }]);
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { purchasedById: 71 } }));
  const privateList = await http.get('/api/users/me/purchases');
  expect(privateList.status).toBe(200);
  expect(privateList.body).toEqual([{ id: 31, updatedAt: date, unavailable: true }]);
});

it('returns synthetic transaction summaries and distinguishes unavailable history from an empty history', async () => {
  const transaction = { id: 'qa-transaction', type: 'TEST', amount: 100, currency: 'TWD', status: 'COMPLETED', createdAt: new Date(date) };
  db.purchase.findMany.mockResolvedValueOnce([transaction] as never).mockRejectedValueOnce(Error('synthetic outage'));
  const ok = await http.get('/api/users/me/transaction-history');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual([{ ...transaction, createdAt: date }]);
  expect(db.purchase.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 71 },
    select: { id: true, type: true, amount: true, currency: true, status: true, createdAt: true } }));
  await withoutExpectedErrorLog(async () => {
    const unavailable = await http.get('/api/users/me/transaction-history');
    expect(unavailable.status).toBe(500);
    expect(unavailable.body).toEqual({ error: 'History unavailable', errorCode: 'INTERNAL_ERROR' });
  });
});

it('returns usage for the synthetic signed-in account and does not substitute zero on error', async () => {
  const usage = { used: 3, limit: 10, remaining: 7 };
  jest.mocked(getAiUsageInfo).mockResolvedValueOnce(usage as never).mockRejectedValueOnce(Error('synthetic outage'));
  const ok = await http.get('/api/users/me/ai-usage');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(usage);
  expect(getAiUsageInfo).toHaveBeenCalledWith(71);
  await withoutExpectedErrorLog(async () => {
    const unavailable = await http.get('/api/users/me/ai-usage');
    expect(unavailable.status).toBe(500);
    expect(unavailable.body).toEqual({ error: 'Failed to fetch AI usage', errorCode: 'INTERNAL_ERROR' });
  });
});

it('returns a synthetic public profile without private fields and rejects an invalid target before reading', async () => {
  db.user.findUnique.mockResolvedValueOnce({ id: 72, name: '合成店家', nicknames: null,
    realName: '合成姓名', address: '合成地址', birthday: new Date(date), phoneNumber: 'synthetic-phone',
    avatarUrl: 'https://example.invalid/qa.png', isRealNameVisible: false, isAddressVisible: false,
    isBirthdayVisible: false, isPhoneVisible: false, isAvatarVisible: true } as never);
  db.follow.findUnique.mockResolvedValueOnce({ followerId: 71 } as never);
  const ok = await http.get('/api/users/72');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ id: 72, name: '合成店家', nicknames: null, realName: null, address: null, birthday: null,
    phoneNumber: null, avatarUrl: 'https://example.invalid/qa.png', isFollowing: true });
  expect(db.follow.findUnique).toHaveBeenCalledWith({ where: { followerId_followingId: { followerId: 71, followingId: 72 } } });
  const invalid = await http.get('/api/users/0');
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('INVALID_INPUT');
  expect(db.user.findUnique).toHaveBeenCalledTimes(1);
});
