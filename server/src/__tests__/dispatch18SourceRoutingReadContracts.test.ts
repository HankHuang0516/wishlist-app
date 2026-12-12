import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { createSourceLeadRoutes, createSourceLeadAdmin } from '../routes/sourceLeadRoutes';
import externalListingRoutes from '../routes/externalListingRoutes';

jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../middleware/marketplaceAdmin', () => ({
  marketplaceAdmin: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/sourcePublicComment', () => ({
  ...jest.requireActual('../lib/sourcePublicComment'),
  relayIdentity: () => ({ preferredPageId: 'qa-preferred', fallbackPageId: 'qa-fallback', requiresNormalUiAndReadback: true }),
}));
jest.mock('../lib/sourcePlatformRelay', () => ({
  ...jest.requireActual('../lib/sourcePlatformRelay'),
  platformRelayIdentity: () => [{ platform: 'QA', channel: 'QA_UI' }],
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    sourceLeadInquiry: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    item: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));
const app = express();
app.use('/api/source-leads', createSourceLeadRoutes());
app.use('/api/source-lead-admin', createSourceLeadAdmin());
app.use('/api/external-listings', externalListingRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const leadId = '123e4567-e89b-42d3-a456-426614174000';
const roomId = '123e4567-e89b-42d3-a456-426614174001';
const requestId = '123e4567-e89b-42d3-a456-426614174002';
const now = '2026-12-12T00:00:00.000Z';
const lead = { id: leadId, status: 'PRIVATE_PENDING', title: '合成來源', canonicalUrl: 'https://example.invalid/qa',
  sellerRoute: null, evidence: {}, contentHash: 'a'.repeat(64), archiveItemId: 'qa-lead' };
const events = [{ requestId, action: 'ASK', text: '合成提問', at: now }];
const room = { id: roomId, leadId, state: 'INQUIRY', createdAt: new Date(now), events, delivery: null,
  leadContentHash: lead.contentHash, lead, replySequence: 3, lastReadReplySequence: 1 };
const oldSource = process.env.SOURCE_LEADS_PUBLIC_ENABLED;
const oldExternal = process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED;
beforeEach(() => {
  jest.resetAllMocks();
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1';
  process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED = '1';
});
afterEach(() => {
  if (oldSource === undefined) delete process.env.SOURCE_LEADS_PUBLIC_ENABLED; else process.env.SOURCE_LEADS_PUBLIC_ENABLED = oldSource;
  if (oldExternal === undefined) delete process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED; else process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED = oldExternal;
  expect(db.sourceLeadInquiry.create).not.toHaveBeenCalled();
  expect(db.sourceLeadInquiry.update).not.toHaveBeenCalled();
});

it('combines the synthetic relay identity and platform descriptors without sending a message', async () => {
  const ok = await http.get('/api/source-lead-admin/relay-identity');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ preferredPageId: 'qa-preferred', fallbackPageId: 'qa-fallback',
    requiresNormalUiAndReadback: true, platforms: [{ platform: 'QA', channel: 'QA_UI' }] });
});

it('reads scoped buyer inquiry summaries and rejects an invalid cursor before querying', async () => {
  db.sourceLeadInquiry.findMany.mockResolvedValueOnce([room] as never).mockResolvedValueOnce([room] as never);
  const ok = await http.get('/api/source-leads/inquiries/mine');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [{ id: roomId, leadId, unreadCount: 2, context: { id: leadId, title: lead.title, media: [] } }], nextCursor: null });
  expect(db.sourceLeadInquiry.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { buyerUserId: 71 } }));
  expect(db.sourceLeadInquiry.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { buyerUserId: 71, id: { in: [roomId] } } }));
  const invalid = await http.get('/api/source-leads/inquiries/mine?cursor=invalid');
  expect(invalid.status).toBe(404);
  expect(db.sourceLeadInquiry.findMany).toHaveBeenCalledTimes(2);
});

it('reads the buyer’s synthetic inquiry without treating an unverified route as a delivery', async () => {
  db.sourceLeadInquiry.findUnique.mockResolvedValueOnce(room as never);
  const ok = await http.get('/api/source-leads/' + leadId + '/inquiry');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ id: roomId, leadId, state: 'INQUIRY', delivered: false, routeVerified: false, orderCreated: false });
  expect(db.sourceLeadInquiry.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { leadId_buyerUserId: { leadId, buyerUserId: 71 } } }));
  const invalid = await http.get('/api/source-leads/invalid/inquiry');
  expect(invalid.status).toBe(404);
  expect(db.sourceLeadInquiry.findUnique).toHaveBeenCalledTimes(1);
});

it('reads the original question receipt and returns 404 when the scoped room is missing', async () => {
  db.sourceLeadInquiry.findFirst.mockResolvedValueOnce(room as never).mockResolvedValueOnce(null);
  const url = '/api/source-leads/' + leadId + '/inquiry/' + roomId + '/actions/' + requestId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toMatchObject({ leadId, roomId, operation: { requestId, action: 'ASK', text: '合成提問' } });
  expect(db.sourceLeadInquiry.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: roomId, leadId, buyerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
});

it('reads the operator inquiry inbox without returning the profile record', async () => {
  db.sourceLeadInquiry.findMany.mockResolvedValueOnce([{ ...room, buyer: { id: 71, name: '合成買方', email: 'qa@example.invalid' } }] as never);
  const ok = await http.get('/api/source-lead-admin/inquiries');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [{ id: roomId, source: { id: leadId } }], nextCursor: null });
  expect(ok.body.items[0]).not.toHaveProperty('buyer');
  const invalid = await http.get('/api/source-lead-admin/inquiries?cursor=invalid');
  expect(invalid.status).toBe(409);
  expect(invalid.body.errorCode).toBe('INVALID_CURSOR');
  expect(db.sourceLeadInquiry.findMany).toHaveBeenCalledTimes(1);
});

it('gives an insufficient-name notice before catalog lookup and distinguishes a missing wish', async () => {
  db.item.findFirst.mockResolvedValueOnce({ id: 31, name: '一', maxPrice: null, priceCurrency: null } as never).mockResolvedValueOnce(null);
  const url = '/api/external-listings/matches?wishItemId=31';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ enabled: true, items: [], nextCursor: null, notice: '願望名稱資訊不足，請補充名稱或型號後再比對' });
  expect(db.item.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 31, wishlist: { userId: 71 }, isHidden: false, isPurchased: false } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('WISH_MATCH_NOT_FOUND');
  expect(db.$queryRaw).not.toHaveBeenCalled();
});
