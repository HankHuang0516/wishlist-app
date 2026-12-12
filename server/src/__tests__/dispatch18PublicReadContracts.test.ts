import express from 'express';
import { Prisma } from '@prisma/client';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { parseExternalCandidate } from '../lib/externalListingIntake';
import prisma from '../lib/prisma';
import { readSharedWish } from '../lib/wishShare';
import externalListingRoutes from '../routes/externalListingRoutes';
import listingRoutes from '../routes/listingRoutes';
import { createSharedWishRoutes } from '../routes/sharedWishRoutes';

jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    listing: { findMany: jest.fn(), findUnique: jest.fn() },
    externalListingCandidate: { findMany: jest.fn(), findUnique: jest.fn() },
  },
}));
jest.mock('../lib/wishShare', () => ({ readSharedWish: jest.fn() }));

const app = express();
app.use('/api/shared-wishes', createSharedWishRoutes());
app.use('/api/listings', listingRoutes);
app.use('/api/external-listings', externalListingRoutes);
const http = createLoopbackRequest(app);

const wishRead = jest.mocked(readSharedWish);
const listingList = jest.mocked(prisma.listing.findMany);
const listingRead = jest.mocked(prisma.listing.findUnique);
const externalList = jest.mocked(prisma.externalListingCandidate.findMany);
const externalRead = jest.mocked(prisma.externalListingCandidate.findUnique);
const id = '123e4567-e89b-42d3-a456-426614174000';
const previousFlag = process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED;

beforeEach(() => {
  jest.resetAllMocks();
  process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED = '1';
});
afterAll(() => {
  if (previousFlag === undefined) delete process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED;
  else process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED = previousFlag;
});

it('shared-wish read returns synthetic public facts, distinguishes missing and unavailable', async () => {
  const fixture = { name: '合成願望：檯燈', maxPrice: 300, priceCurrency: 'TWD' };
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    wishRead.mockResolvedValueOnce(fixture).mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('synthetic outage'));
    const url = '/api/shared-wishes/qa-fixture';
    const read = await http.get(url);
    expect(read.status).toBe(200);
    expect(read.body).toEqual(fixture);
    expect(read.headers['cache-control']).toBe('no-store');
    const missing = await http.get(url);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ errorCode: 'SHARED_WISH_UNAVAILABLE' });
    const unavailable = await http.get(url);
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toEqual({ errorCode: 'SHARED_WISH_READ_FAILED' });
    expect(wishRead.mock.calls).toEqual(Array.from({ length: 3 }, () => ['qa-fixture']));
  } finally {
    log.mockRestore();
  }
});

function listingFixture() {
  return {
    id, ownerUserId: 71, title: '合成測試檯燈', status: 'ACTIVE' as const,
    expiresAt: new Date(Date.now() + 86_400_000),
  };
}

it('listing search returns synthetic results and rejects an invalid page size before querying', async () => {
  const fixture = listingFixture();
  listingList.mockResolvedValueOnce([fixture as never]);
  const read = await http.get('/api/listings?limit=1');
  expect(read.status).toBe(200);
  expect(read.body).toMatchObject({ items: [{ id, title: fixture.title }], nextCursor: null });
  expect(read.headers['cache-control']).toBe('no-store');
  expect(listingList).toHaveBeenCalledWith(expect.objectContaining({ take: 2 }));
  const invalid = await http.get('/api/listings?limit=0');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toMatchObject({ errorCode: 'INVALID_LISTING_INPUT' });
  expect(listingList).toHaveBeenCalledTimes(1);
});

it('listing detail returns an active synthetic item and its normal not-found response', async () => {
  const fixture = listingFixture();
  listingRead.mockResolvedValueOnce(fixture as never).mockResolvedValueOnce(null);
  const url = '/api/listings/' + id;
  const read = await http.get(url);
  expect(read.status).toBe(200);
  expect(read.body).toMatchObject({ id, title: fixture.title, status: 'ACTIVE' });
  expect(read.headers['cache-control']).toBe('private, no-store');
  expect(listingRead).toHaveBeenCalledWith(expect.objectContaining({ where: { id } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.error).toBe('商品不存在或已停止刊登');
  expect(listingRead).toHaveBeenCalledTimes(2);
});

function externalFixture() {
  const now = new Date();
  const source = {
    kind: 'PARTNER_FEED', enabled: true, enabledAt: new Date(now.getTime() - 86_400_000),
    authorizationExpiresAt: null, textReuseAllowed: true, imageReuseAllowed: true,
    aiProcessingAllowed: false, authorizationRef: 'contract:qa-fixture',
    canonicalHost: 'partner.example.com', imageHost: 'images.example.com',
  };
  // Reserved example hosts are returned as fixture strings only, never requested.
  const parsed = parseExternalCandidate({
    sourceItemId: 'qa-browser-fixture', canonicalUrl: 'https://partner.example.com/items/qa',
    imageUrl: 'https://images.example.com/qa.jpg', thumbnailUrl: 'https://images.example.com/qa-320.jpg',
    title: '合成來源檯燈', description: '本機測試用資料。', priceTwd: 560, condition: 'USED',
    county: '臺北市', district: '中山區', observedAt: new Date(now.getTime() - 3600_000).toISOString(),
    expiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
  }, source, now);
  return {
    ...parsed, id, status: 'APPROVED', source, priceTwd: new Prisma.Decimal(560),
    approvedContentHash: parsed.contentHash, approvedAuthorizationRef: source.authorizationRef,
  };
}

it('external catalog returns an approved synthetic result and distinguishes an unavailable index', async () => {
  const fixture = externalFixture();
  externalList.mockResolvedValueOnce([fixture as never]).mockRejectedValueOnce(new Error('synthetic outage'));
  const url = '/api/external-listings?county=' + encodeURIComponent('臺北市');
  const read = await http.get(url);
  expect(read.status).toBe(200);
  expect(read.body).toMatchObject({
    items: [{ id, title: fixture.title, priceTwd: '560', locationPrecision: 'DISTRICT_ONLY' }],
    nextCursor: null, enabled: true,
  });
  expect(read.headers['cache-control']).toBe('no-store');
  const unavailable = await http.get(url);
  expect(unavailable.status).toBe(503);
  expect(unavailable.body).toMatchObject({ errorCode: 'EXTERNAL_INDEX_UNAVAILABLE' });
  expect(externalList).toHaveBeenCalledTimes(2);
});

it('external detail returns an approved synthetic item and stops returning it upon normal withdrawal', async () => {
  const fixture = externalFixture();
  externalRead.mockResolvedValueOnce(fixture as never)
    .mockResolvedValueOnce({ ...fixture, status: 'WITHDRAWN' } as never);
  const url = '/api/external-listings/' + id;
  const read = await http.get(url);
  expect(read.status).toBe(200);
  expect(read.body).toMatchObject({ id, title: fixture.title, inAppSeller: false });
  expect(read.body).not.toHaveProperty('source.authorizationRef');
  expect(read.headers['cache-control']).toBe('no-store');
  const withdrawn = await http.get(url);
  expect(withdrawn.status).toBe(404);
  expect(withdrawn.body).toEqual({ error: '外部商品已失效或停止公開' });
  expect(externalRead).toHaveBeenCalledTimes(2);
});
