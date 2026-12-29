import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { createRetailPriceAdmin } from '../routes/retailPriceRoutes';
jest.mock('../lib/prisma', () => ({ __esModule: true, default: { retailPriceObservation: { findMany: jest.fn() } } }));
const KEY = 'test-admin-key';
const PK = 'listing:123e4567-e89b-42d3-a456-426614174000';
const app = express(); app.use(express.json());
app.use('/retail', createRetailPriceAdmin(() => KEY));
const http = createLoopbackRequest(app);
const db = prisma as unknown as { retailPriceObservation: { findMany: jest.Mock } };
test('history needs admin key and a valid productKey', async () => {
  expect((await http.get(`/retail/observations?productKey=${PK}`)).status).toBe(401);
  expect((await http.get('/retail/observations?productKey=nope').set('X-Admin-Key', KEY)).status).toBe(400);
  expect((await http.get('/retail/observations').set('X-Admin-Key', KEY)).status).toBe(400);
});
test('history returns expired/withdrawn rows with writer notes, price, source', async () => {
  db.retailPriceObservation.findMany.mockResolvedValueOnce([
    { id: 'a', status: 'VERIFIED', originalPrice: '12900', currency: 'TWD', priceType: 'MSRP',
      sourceUrl: 'https://example.com', sourceTitle: 'momo', notes: 'muse-2 查價',
      checkedAt: new Date(), expiresAt: new Date(Date.now() - 1000), createdAt: new Date() }]);
  const r = await http.get(`/retail/observations?productKey=${PK}`).set('X-Admin-Key', KEY);
  expect(r.status).toBe(200);
  expect(r.body.items[0]).toMatchObject({ status: 'VERIFIED', originalPrice: 12900, notes: 'muse-2 查價' });
  expect(db.retailPriceObservation.findMany.mock.calls[0][0].where).toEqual({ productKey: PK });
});
// A limiter of its own, so that the tests above do not use up its minute.
const own = express(); own.use('/retail', createRetailPriceAdmin(() => KEY));
const round = createLoopbackRequest(own);
test('a pricing round of 40 products, two calls each, fits in a minute; without the key nothing does', async () => {
  const seen: number[] = [];
  for (let i = 0; i < 80; i++) seen.push((await round.get('/retail/msrp-table').set('X-Admin-Key', KEY)).status);
  expect(seen.filter(status => status !== 200)).toEqual([]);
  expect((await round.get('/retail/msrp-table')).status).toBe(401);
});
