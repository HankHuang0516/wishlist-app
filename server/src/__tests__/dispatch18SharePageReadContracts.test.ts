import express from 'express';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { catalogProduct, catalogReady } from '../lib/publicCatalog';
import { readSharedWish } from '../lib/wishShare';
import prisma from '../lib/prisma';
import { createSharePageRoutes } from '../routes/sharePageRoutes';
import { createListingSharePageRoutes } from '../routes/listingSharePageRoutes';

jest.mock('../config/constants', () => ({ getClientUrl: () => 'https://example.invalid' }));
jest.mock('../lib/prisma', () => ({ __esModule: true, default: { listing: { findUnique: jest.fn() } } }));
jest.mock('../lib/publicCatalog', () => ({ catalogProduct: jest.fn(), catalogReady: jest.fn() }));
jest.mock('../lib/wishShare', () => ({ readSharedWish: jest.fn() }));

const id = '123e4567-e89b-42d3-a456-426614174000';
const fixtureShareId = 'qa-synthetic-share';
const imageId = '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const template = '<!doctype html><html><head><!-- LISTING_SHARE_META_START --><title>QA generic shell</title>' +
  '<!-- LISTING_SHARE_META_END --></head><body><main id="root"></main></body></html>';
const dir = mkdtempSync(join(tmpdir(), 'dispatch18-share-'));
const html = join(dir, 'index.html');

const app = express();
app.use('/listings', createListingSharePageRoutes(html));
app.use(createSharePageRoutes(html));
// Model the real SPA fallback without importing the server entry point and its background workers.
app.get('/{*splat}', (_req,res) => res.sendFile(html));
beforeAll(() => writeFileSync(html, template));
const http = createLoopbackRequest(app);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(catalogReady).mockResolvedValue(true);
});

it('source product share returns synthetic metadata and falls back to generic HTML when missing', async () => {
  jest.mocked(catalogProduct).mockResolvedValueOnce({
    id, kind: 'source', title: '合成商品 A & B', description: '合成商品說明',
    price: 300, currency: 'TWD', priceText: '300', thumbnailUrl: '/qa/mock-photo.webp',
  } as never).mockResolvedValueOnce(null);
  const url = '/products/source/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.type).toBe('text/html');
  expect(ok.headers['cache-control']).toBe('no-store');
  expect(ok.text).toContain('property="og:title" content="合成商品 A &amp; B｜NT$ 300｜Wishlist.ai"');
  expect(ok.text).toContain('property="og:image" content="https://example.invalid/qa/mock-photo.webp"');
  expect(ok.text).toContain('庫存待確認');
  expect(ok.text).toContain('<main id="root">');
  expect(catalogProduct).toHaveBeenCalledWith('source:' + id, expect.any(Date), true);
  const fallback = await http.get(url);
  expect(fallback.status).toBe(200);
  expect(fallback.text).toBe(template);
  expect(fallback.text).not.toContain('合成商品');
});

it('listing-kind share redirects to the listing page without a catalog read', async () => {
  const redirect = await http.get('/products/listing/' + id).redirects(0);
  expect(redirect.status).toBe(302);
  expect(redirect.headers.location).toBe('/listings/' + id);
  expect(catalogProduct).not.toHaveBeenCalled();
  expect(catalogReady).not.toHaveBeenCalled();
});

it('shared wish HTML returns the synthetic name and budget, and falls back on a missing wish', async () => {
  jest.mocked(readSharedWish).mockResolvedValueOnce({ name: '合成兒童書', maxPrice: 350, priceCurrency: 'TWD' })
    .mockResolvedValueOnce(null);
  const url = '/shared-wishes/' + fixtureShareId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('no-store');
  expect(ok.headers['referrer-policy']).toBe('no-referrer');
  expect(ok.text).toContain('property="og:title" content="願望：合成兒童書｜Wishlist.ai"');
  expect(ok.text).toContain('預算 TWD 350');
  expect(ok.text).not.toContain('property="og:image"');
  expect(readSharedWish).toHaveBeenCalledWith(fixtureShareId);
  const fallback = await http.get(url);
  expect(fallback.status).toBe(200);
  expect(fallback.text).toBe(template);
  expect(fallback.text).not.toContain('合成兒童書');
});

it('listing share uses the current synthetic version and thumbnail and hides an expired item', async () => {
  const listing = {
    id, title: '合成刊登檯燈', description: '本機合成資料', condition: 'USED', price: new Prisma.Decimal(250),
    version: 3, status: 'ACTIVE', expiresAt: new Date(Date.now() + 86_400_000),
    media: [{ id: imageId, capturePurpose: 'MANUAL_PHOTO' }],
  };
  jest.mocked(prisma.listing.findUnique).mockResolvedValueOnce(listing as never)
    .mockResolvedValueOnce({ ...listing, expiresAt: new Date(0) } as never);
  const url = '/listings/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('no-store');
  expect(ok.text).toContain('property="og:title" content="合成刊登檯燈｜NT$ 250｜Wishlist.ai"');
  expect(ok.text).toContain('property="og:url" content="https://example.invalid/listings/' + id + '?v=3"');
  expect(ok.text).toContain('property="og:image" content="https://example.invalid/api/listing-media/' + imageId + '/thumbnail"');
  const expired = await http.get(url);
  expect(expired.status).toBe(404);
  expect(expired.text).toBe(template);
  expect(expired.text).not.toContain('合成刊登檯燈');
});
