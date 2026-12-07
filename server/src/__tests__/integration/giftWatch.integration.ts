// 贈物專區 and 贈物通知 (Hank 2026-11-30): a product given away is listed in the zone, and the people who follow its type
// hear about it once, by app push (at most every 15 minutes) and by email when they asked for it.
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { createLoopbackRequest } from './loopbackHttp';
import prisma from '../../lib/prisma';
import notificationRoutes from '../../routes/notificationRoutes';
import { buildCatalog, catalogSync } from '../../lib/publicCatalog';
import { GIFT_PUSH_EVERY_MS, processGiftArrivals } from '../../lib/giftWatch';
import { processPushOutbox } from '../../lib/pushOutbox';
require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);
if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw Error('Isolated DB required');
const secret = 'gift-watch-isolated-test-only'; process.env.JWT_SECRET = secret;
const app = express(); app.set('trust proxy', 1); app.use(express.json()); app.use('/api/notifications', notificationRoutes);
const http = createLoopbackRequest(app);
const run = randomUUID().slice(0, 8), flags = { off: process.env.PUBLIC_CATALOG_DISABLED };
let ip = 1, watcher: number, mailer: number, other: number, owner: number;
const listings: string[] = [];
const token = (id: number) => jwt.sign({ id, authVersion: 0 }, secret, { expiresIn: '1h' });
const call = (method: 'get' | 'put', id?: number, query = '') => {
  const r = http[method]('/api/notifications/gift-watch' + query).set('X-Forwarded-For', '198.51.100.' + (ip++ % 250 + 1));
  return id === undefined ? r : r.set('Authorization', 'Bearer ' + token(id));
};
async function list(title: string, price: number, category = 'home') {
  const row = await prisma.listing.create({ data: { ownerUserId: owner, clientListingId: randomUUID(), requestHash: 'gift-' + run, title: title + ' ' + run, description: '合成站內商品',
    category, condition: 'USED', price, currency: 'TWD', status: 'ACTIVE', publishedAt: new Date(), expiresAt: new Date(Date.now() + 7 * 86_400_000) } });
  listings.push(row.id);
  await catalogSync();
  return 'listing:' + row.id;
}
// Email is not under test here: every pass that is not about it sends nowhere.
const ok = async () => ({ success: true });
const outbox = (userId: number) => prisma.pushOutbox.findMany({ where: { userId, kind: 'GIFT' }, orderBy: { createdAt: 'asc' } });

beforeAll(async () => {
  delete process.env.PUBLIC_CATALOG_DISABLED;
  const users = await Promise.all(['watcher', 'mailer', 'other', 'owner'].map(role => prisma.user.create({ data: { phoneNumber: 'gift-' + run + role, password: 'not-login', name: '合成' + role,
    ...(role === 'mailer' ? { email: 'gift-' + run + '@example.invalid', isEmailVerified: true } : {}) } })));
  [watcher, mailer, other, owner] = users.map(u => u.id);
  await prisma.pushDevice.create({ data: { id: randomUUID(), userId: watcher, authVersion: 0, expoPushToken: 'ExpoPushToken[gift_' + run + ']', bindingId: randomUUID(), platform: 'android', registeredAt: new Date(Date.now() - 60_000), sessionExpiresAt: new Date(Date.now() + 7 * 86_400_000) } });
  await buildCatalog();
}, 120_000);
afterAll(async () => {
  if (flags.off === undefined) delete process.env.PUBLIC_CATALOG_DISABLED; else process.env.PUBLIC_CATALOG_DISABLED = flags.off;
  await prisma.giftArrival.deleteMany({ where: { productKey: { in: listings.map(id => 'listing:' + id) } } });
  await prisma.listing.deleteMany({ where: { id: { in: listings } } });
  if (owner) await prisma.user.deleteMany({ where: { id: { in: [watcher, mailer, other, owner] } } });
  await prisma.$disconnect();
});

it('needs a signed-in account, starts with nothing followed and says which channels can reach the person', async () => {
  expect((await call('get')).status).toBe(401);
  expect((await call('get', watcher)).body).toMatchObject({ types: [], email: false, emailAvailable: false, pushDevices: 1, updatedAt: null, autoAsk: false, askPerDay: 1, askedToday: 0, allowance: { premium: false, freeRemaining: 3 } });
  expect((await call('get', mailer)).body).toMatchObject({ types: [], emailAvailable: true, pushDevices: 0 });
  // Web 2.0.864 / App 2.0.25: auto-ask has no limit, so the answer carries no count or allowance; exactly six keys.
  const v2 = (await call('get', watcher, '?v=2')).body;
  expect(Object.keys(v2).sort()).toEqual(['autoAsk', 'email', 'emailAvailable', 'pushDevices', 'types', 'updatedAt']);
  const saved = (await call('put', mailer, '?v=2').send({ types: ['kids'], email: true, autoAsk: true })).body;
  expect(saved).toEqual({ types: ['kids'], email: true, emailAvailable: true, pushDevices: 0, updatedAt: expect.any(String), autoAsk: true });
  expect((await call('put', mailer, '?v=2').send({ types: [], email: false, autoAsk: false })).body).toMatchObject({ types: [], autoAsk: false });
  for (const query of ['?v=3', '?v=2&x=1', '?x=1']) expect((await call('get', watcher, query)).status).toBe(400);
});

it('replaces the followed types whole and refuses a type that is not one of the zone', async () => {
  for (const body of [{ types: ['gifts'], email: false }, { types: ['home'] }, { types: ['home', 'home'], email: false }])
    expect((await call('put', watcher).send(body)).status).toBe(400);
  expect((await call('put', watcher).send({ types: ['home'], email: false })).body).toMatchObject({ types: ['home'], email: false, pushDevices: 1 });
  expect((await call('put', mailer).send({ types: ['kids', 'home'], email: true })).body).toMatchObject({ types: ['home', 'kids'], email: true });
  expect((await call('get', watcher)).body.updatedAt).toEqual(expect.any(String));
});

it('lists a product given away in 贈物專區 under its own category, and tells each follower of that type once', async () => {
  const sofa = await list('IKEA 三人座沙發', 0), crib = await list('嬰兒床', 0, 'toys'), sold = await list('IKEA 書桌', 300);
  const entries = await prisma.publicCatalogEntry.findMany({ where: { key: { in: [sofa, crib, sold] } }, select: { key: true, mainId: true, subId: true } });
  expect(Object.fromEntries(entries.map(e => [e.key, e.mainId + '/' + e.subId]))).toEqual({ [sofa]: 'gifts/home', [crib]: 'gifts/kids', [sold]: 'home/furniture' });
  const send = jest.fn(async () => ({ success: true }));
  await processGiftArrivals(new Date(), send);
  const pushes = await outbox(watcher);
  expect(pushes).toHaveLength(1);
  expect(pushes[0]).toMatchObject({ giftKey: sofa, giftCount: 1 });
  expect(await outbox(mailer)).toHaveLength(0); // no app signed in: nothing to push to
  expect(await outbox(other)).toHaveLength(0);
  expect(send).toHaveBeenCalledTimes(1);
  const [to, subject, html] = send.mock.calls[0] as unknown as [string, string, string];
  expect([to, subject]).toEqual(['gift-' + run + '@example.invalid', '贈物專區有 2 件你關注的新贈物']);
  expect(html).toContain('/listings/' + crib.slice(8));
  // The same gifts are never told about twice.
  await processGiftArrivals(new Date(Date.now() + GIFT_PUSH_EVERY_MS * 20), send);
  expect(await outbox(watcher)).toHaveLength(1);
  expect(send).toHaveBeenCalledTimes(1);
});

it('gathers gifts that arrive within 15 minutes of a push into the next one', async () => {
  const first = await list('實木餐桌', 0);
  const now = Date.now() + GIFT_PUSH_EVERY_MS * 20;
  await prisma.giftWatch.update({ where: { userId: watcher }, data: { pushedAt: new Date(now - 60_000) } });
  await processGiftArrivals(new Date(now), ok);
  expect(await outbox(watcher)).toHaveLength(1);
  const second = await list('床頭櫃', 0);
  await processGiftArrivals(new Date(now + GIFT_PUSH_EVERY_MS), ok);
  const pushes = await outbox(watcher);
  expect(pushes).toHaveLength(2);
  expect(pushes[1]).toMatchObject({ giftKey: second, giftCount: 2 });
  expect([first, second]).toContain(pushes[1].giftKey);
});

it('sends the push with the gift in its words, and not at all once the type is no longer followed', async () => {
  await prisma.pushOutbox.updateMany({ where: { userId: watcher, kind: 'GIFT' }, data: { processedAt: new Date() } });
  const [last] = (await outbox(watcher)).slice(-1);
  await prisma.pushOutbox.update({ where: { id: last.id }, data: { processedAt: null } });
  const fetcher = jest.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({ data: JSON.parse(String(init?.body)).map(() => ({ status: 'ok', id: randomUUID() })) }), { status: 200 }));
  await processPushOutbox(fetcher as unknown as typeof fetch);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [payload] = JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body));
  expect(payload.body).toMatch(/^贈物專區有 2 件你關注的新贈物，包括「床頭櫃 /);
  expect(payload.data).toMatchObject({ kind: 'gift', productKey: last.giftKey, type: 'home' });

  const desk = await list('電腦桌', 0);
  await processGiftArrivals(new Date(Date.now() + GIFT_PUSH_EVERY_MS * 40), ok);
  const pending = (await outbox(watcher)).find(p => p.giftKey === desk)!;
  expect(pending.processedAt).toBeNull();
  await call('put', watcher).send({ types: ['kids'], email: false });
  const quiet = jest.fn();
  await processPushOutbox(quiet as unknown as typeof fetch);
  expect(quiet).not.toHaveBeenCalled();
  expect((await prisma.pushOutbox.findUnique({ where: { id: pending.id } }))?.processedAt).not.toBeNull();
});

it('gives the gifts back to the next email when sending fails', async () => {
  const lamp = await list('落地燈', 0);
  const failed = jest.fn(async () => ({ success: false }));
  const later = Date.now() + 86_400_000;
  await processGiftArrivals(new Date(later), failed);
  expect(failed).toHaveBeenCalledTimes(1);
  const sent = jest.fn(async () => ({ success: true }));
  await processGiftArrivals(new Date(later + 60_000), sent);
  expect(sent).toHaveBeenCalledTimes(1);
  expect((sent.mock.calls[0] as unknown as [string, string, string])[2]).toContain('/listings/' + lamp.slice(8));
});

// Hank 2026-12-07: a phone whose sign-in ended no longer receives notices, so it is not offered as a channel either.
it('does not count a phone whose sign-in ended among the devices that can receive gift notices', async () => {
  await prisma.pushDevice.updateMany({ where: { userId: watcher }, data: { sessionExpiresAt: new Date(Date.now() - 1000) } });
  expect((await call('get', watcher, '?v=2')).body.pushDevices).toBe(0);
  await prisma.pushDevice.updateMany({ where: { userId: watcher }, data: { sessionExpiresAt: new Date(Date.now() + 7 * 86_400_000) } });
  expect((await call('get', watcher, '?v=2')).body.pushDevices).toBe(1);
});
