import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { verifyPublicCode } from '../lib/eclawBridge';
import itemRoutes from '../routes/itemRoutes';

jest.mock('../lib/eclawBridge', () => ({ ...jest.requireActual('../lib/eclawBridge'), verifyPublicCode: jest.fn() }));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    item: { findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  },
}));

const app = express();
app.use('/api/items', itemRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const verify = jest.mocked(verifyPublicCode);
const item = { id: 31, name: '合成檯燈', wishlistId: 15, wishlist: { id: 15, title: '合成清單', isPublic: true } };
const code = 'qa1234';

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  db.item.findMany.mockResolvedValue([item] as never);
  db.item.count.mockResolvedValue(1);
});
afterEach(() => {
  expect(db.item.create).not.toHaveBeenCalled();
  expect(db.item.update).not.toHaveBeenCalled();
  expect(db.item.delete).not.toHaveBeenCalled();
});

it('returns the guest public wish feed and distinguishes a database error from an empty feed', async () => {
  const ok = await http.get('/api/items/public');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('no-store');
  expect(ok.body).toEqual([item]);
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { isHidden: false, wishlist: { isPublic: true } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  }));
  const fields = db.item.findMany.mock.calls[0][0]?.select;
  expect(fields?.wishlist).toEqual({ select: { id: true, title: true, isPublic: true } });
  expect(fields).not.toHaveProperty('proxy_end_user_id');
  db.item.findMany.mockRejectedValueOnce(Error('synthetic database unavailable'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const unavailable = await http.get('/api/items/public');
    expect(unavailable.status).toBe(500);
    expect(unavailable.body).toEqual({ error: 'Internal server error', errorCode: 'INTERNAL_ERROR' });
  } finally { log.mockRestore(); }
});

it('bounds the public search page and rejects a blank query without reading the database', async () => {
  const ok = await http.get('/api/items/search').query({ q: ' 檯燈 ', limit: 500, offset: 4 });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ query: '檯燈', limit: 50, offset: 4, total: 1, count: 1, items: [item] });
  const where = { isHidden: false, wishlist: { is: { isPublic: true } },
    OR: [{ name: { contains: '檯燈', mode: 'insensitive' } }, { notes: { contains: '檯燈', mode: 'insensitive' } }] };
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({ where, take: 50, skip: 4 }));
  expect(db.item.count).toHaveBeenCalledWith({ where });
  expect(db.item.findMany.mock.calls[0][0]?.select).not.toHaveProperty('proxy_end_user_id');
  const blank = await http.get('/api/items/search').query({ q: '   ' });
  expect(blank.status).toBe(400);
  expect(blank.body.errorCode).toBe('INVALID_INPUT');
  expect(db.item.findMany).toHaveBeenCalledTimes(1);
  expect(db.item.count).toHaveBeenCalledTimes(1);
});

it('reads public items for a synthetic verified seller and separates unknown seller from verification outage', async () => {
  const entity = { publicCode: code, name: '合成賣家', character: '合成角色' };
  verify.mockResolvedValueOnce({ ok: true, entity } as never)
    .mockResolvedValueOnce({ ok: false, reason: 'not_found' } as never)
    .mockResolvedValueOnce({ ok: false, reason: 'upstream_error' } as never);
  const sellerItem = { id: item.id, name: item.name, wishlistId: item.wishlistId };
  db.item.findMany.mockResolvedValueOnce([sellerItem] as never);
  const url = '/api/items/by-eclaw/' + code.toUpperCase();
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(verify).toHaveBeenCalledWith(code);
  expect(ok.body).toEqual({ seller: entity, limit: 20, offset: 0, total: 1, count: 1, items: [sellerItem] });
  const where = { isHidden: false, proxy_end_user_id: 'eclaw:' + code, wishlist: { is: { isPublic: true } } };
  expect(db.item.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  expect(db.item.findMany.mock.calls[0][0]?.select).not.toHaveProperty('proxy_end_user_id');
  const absent = await http.get(url);
  expect(absent.status).toBe(404);
  expect(absent.body.errorCode).toBe('USER_NOT_FOUND');
  const unavailable = await http.get(url);
  expect(unavailable.status).toBe(502);
  expect(unavailable.body.errorCode).toBe('INTERNAL_ERROR');
  expect(db.item.findMany).toHaveBeenCalledTimes(1);
  expect(db.item.count).toHaveBeenCalledTimes(1);
});
