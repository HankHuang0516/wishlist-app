import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import nativeWishRoutes from '../routes/nativeWishRoutes';
import { createProductWishRoutes } from '../routes/productWishRoutes';
import wishlistRoutes from '../routes/wishlistRoutes';

// Stub only the identity handoff, not the route or its controller. No credentials are sent.
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
  authenticateUserOrEclawAgent: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    wishlist: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
    item: { findMany: jest.fn() },
    wishCreateReceipt: { findUnique: jest.fn() },
    productWishLink: { findMany: jest.fn() },
    productWishReceipt: { findUnique: jest.fn() },
  },
}));

const app = express();
app.use('/api/native-wishes', nativeWishRoutes);
app.use('/api/wishlists', wishlistRoutes);
app.use('/api/product-wishes', createProductWishRoutes());
const http = createLoopbackRequest(app);

const db = jest.mocked(prisma);
const requestId = '123e4567-e89b-42d3-a456-426614174000';
const list = { id: 21, userId: 71, title: '合成願望清單', isPublic: false, maxItems: 10, _count: { items: 1 } };
const item = { id: 301, wishlistId: list.id, name: '合成音響' };

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (action: (tx: typeof prisma) => Promise<unknown>) => action(prisma));
});

it('native wish list reads a bounded synthetic page and rejects an invalid cursor', async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({ ...list, id: i + 22 }));
  db.wishlist.findMany.mockResolvedValueOnce(rows as never);
  const ok = await http.get('/api/native-wishes/lists?cursor=21');
  expect(ok.status).toBe(200);
  expect(ok.body.items.map((row: { id: number }) => row.id)).toEqual(rows.slice(0,25).map(row=>row.id));
  expect(ok.body.nextCursor).toBe(46);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.wishlist.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 71, id: { gt: 21 } }, take: 26 }));
  const invalid = await http.get('/api/native-wishes/lists?cursor=0');
  expect(invalid.status).toBe(400);
  expect(db.wishlist.findMany).toHaveBeenCalledTimes(1);
});

it('native wish detail returns a list with items, then returns not found for a missing list', async () => {
  db.wishlist.findFirst.mockResolvedValueOnce(list as never).mockResolvedValueOnce(null);
  db.item.findMany.mockResolvedValueOnce([item] as never);
  const url = '/api/native-wishes/lists/21';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ list, items: [item], nextCursor: null });
  expect(db.wishlist.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 21, userId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(db.item.findMany).toHaveBeenCalledTimes(1);
});

it('native wish receipt distinguishes a recorded removed list from an absent receipt', async () => {
  db.wishCreateReceipt.findUnique.mockResolvedValueOnce({ kind: 'LIST', resourceId: list.id } as never).mockResolvedValueOnce(null);
  db.wishlist.findFirst.mockResolvedValueOnce(null);
  const url = '/api/native-wishes/receipts/' + requestId;
  const known = await http.get(url);
  expect(known.status).toBe(200);
  expect(known.body).toEqual({ clientRequestId: requestId, kind: 'LIST', resourceId: list.id, deleted: true, resource: null });
  expect(db.wishCreateReceipt.findUnique).toHaveBeenCalledWith({ where: { userId_clientRequestId: { userId: 71, clientRequestId: requestId } } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(db.wishlist.findFirst).toHaveBeenCalledTimes(1);
});

it('legacy wishlist collection keeps a read failure distinct from returned data', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    db.wishlist.findMany.mockResolvedValueOnce([{ ...list, items: [item] }] as never).mockRejectedValueOnce(new Error('synthetic read unavailable'));
    const ok = await http.get('/api/wishlists');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual([{ ...list, items: [item] }]);
    expect(ok.headers['cache-control']).toBe('private, no-store');
    expect(db.wishlist.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 71 } }));
    const unavailable = await http.get('/api/wishlists');
    expect(unavailable.status).toBe(500);
    expect(unavailable.body.error).toBe('Internal server error');
    expect(db.wishlist.findMany).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
  }
});

it('legacy wishlist detail reads the selected synthetic list and handles not found', async () => {
  db.wishlist.findUnique.mockResolvedValueOnce({ ...list, items: [item] } as never).mockResolvedValueOnce(null);
  const url = '/api/wishlists/21';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ id: list.id, title: list.title, items: [item] });
  expect(db.wishlist.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 21 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.error).toBe('Wishlist not found');
  expect(db.wishlist.findUnique).toHaveBeenCalledTimes(2);
});

it('product wishes return lists and saved pointers without confusing an outage with an empty list', async () => {
  const productKey = 'listing:' + requestId;
  db.wishlist.findMany.mockResolvedValueOnce([list] as never).mockRejectedValueOnce(new Error('synthetic read unavailable'));
  db.productWishLink.findMany.mockResolvedValueOnce([{ productKey, itemId: item.id, item: { wishlistId: list.id } }] as never)
    .mockResolvedValueOnce([] as never);
  const ok = await http.get('/api/product-wishes');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({
    lists: [{ id: list.id, title: list.title, isPublic: false, remaining: 9 }],
    saved: [{ productKey, itemId: item.id, wishlistId: list.id }],
  });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.productWishLink.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 71, item: { is: { wishlist: { userId: 71 } } } } }));
  const unavailable = await http.get('/api/product-wishes');
  expect(unavailable.status).toBe(503);
  expect(unavailable.body).toEqual({ errorCode: 'PRODUCT_WISH_READ_UNAVAILABLE' });
  expect(db.wishlist.findMany).toHaveBeenCalledTimes(2);
});

it('saved-product receipt returns a known synthetic operation and handles an absent receipt', async () => {
  const receipt = { clientRequestId: requestId, productKey: 'listing:' + requestId, itemId: item.id, wishlistId: list.id, action: 'ADD' };
  db.productWishReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  const url = '/api/product-wishes/receipts/' + requestId;
  const known = await http.get(url);
  expect(known.status).toBe(200);
  expect(known.body).toEqual({ ...receipt, deleted: false });
  expect(db.productWishReceipt.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_clientRequestId: { userId: 71, clientRequestId: requestId } } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(db.productWishReceipt.findUnique).toHaveBeenCalledTimes(2);
});

it('legacy wishlist detail refuses another owner’s private list without returning its contents', async () => {
  const otherPrivateList = { ...list, userId: 72, title: '別人的合成私人清單', items: [item] };
  db.wishlist.findUnique.mockResolvedValueOnce(otherPrivateList as never);

  const denied = await http.get('/api/wishlists/21');
  expect(denied.status).toBe(403);
  expect(denied.body).toEqual({ error: 'Access denied', errorCode: 'ACCESS_DENIED' });
  expect(denied.headers['cache-control']).toBe('private, no-store');
  expect(db.wishlist.findUnique).toHaveBeenCalledTimes(1);
  expect(db.$transaction).not.toHaveBeenCalled();
  expect(db.wishlist.findFirst).not.toHaveBeenCalled();
});

it('legacy wishlist detail excludes hidden wishes when viewing another owner’s public list', async () => {
  const visibleItem = { ...item, isHidden: false };
  const hiddenItem = { ...item, id: 302, name: '合成隱藏願望', isHidden: true };
  const rows = [visibleItem, hiddenItem];
  const owner = { id: 72, name: '合成清單所有人', nicknames: [] };
  const publicList = { id: list.id, title: '別人的合成公開清單', description: null, isPublic: true, user: owner };
  db.wishlist.findUnique.mockResolvedValueOnce({ ...publicList, userId: owner.id, items: rows } as never);
  // Honor the query sent by the controller, rather than stubbing an already filtered response.
  (db.wishlist.findFirst as jest.Mock).mockImplementationOnce(
    async (query: { select?: { items?: { where?: { isHidden?: boolean } } } }) => {
      const hiddenFilter = query.select?.items?.where?.isHidden;
      const items = hiddenFilter === undefined ? rows : rows.filter(row => row.isHidden === hiddenFilter);
      return { ...publicList, items };
    },
  );

  const ok = await http.get('/api/wishlists/21');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ ...publicList, items: [visibleItem] });
  expect(db.wishlist.findFirst).toHaveBeenCalledTimes(1);
  expect(db.wishlist.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: list.id, isPublic: true },
    select: expect.objectContaining({
      items: expect.objectContaining({ where: { isHidden: false } }),
    }),
  }));
});
