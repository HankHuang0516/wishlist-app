import express from 'express';
import path from 'path';
import {createLoopbackRequest} from './integration/loopbackHttp';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { createListingSharePageRoutes } from '../routes/listingSharePageRoutes';
import type { ListingShareData } from '../lib/listingShareMeta';

jest.mock('../lib/prisma', () => ({ __esModule: true, default: { listing: { findUnique: jest.fn() } } }));

const listingId = 'f1300fe1-ab57-4a4e-aeee-35f9852f36f3';
const photoId = 'ae09254b-1da0-4ac0-9ffc-fe6d34e41658';
const fakeListing = (changes: Partial<ListingShareData> = {}): ListingShareData => ({
    id: listingId, title: '來自北極的禮物', description: '保存良好，歡迎洽詢', condition: 'USED',
    price: new Prisma.Decimal('275'), status: 'ACTIVE', expiresAt: new Date('2099-01-01'), version: 3,
    media: [{ id: photoId, capturePurpose: 'MANUAL_PHOTO' }], ...changes,
});
const app = express();
app.use('/listings', createListingSharePageRoutes(path.resolve(__dirname, '../../../client/index.html')));
const http=createLoopbackRequest(app);
const findUnique = prisma.listing.findUnique as jest.Mock;

beforeEach(() => findUnique.mockResolvedValue(fakeListing()));

it('serves each live product’s own name, price and real thumbnail in the initial HTML', async () => {
    const response = await http.get(`/listings/${listingId}`).set('User-Agent', 'facebookexternalhit/1.1');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).toContain('<meta property="og:title" content="來自北極的禮物｜NT$ 275｜Wishlist.ai" />');
    expect(response.text).toContain('<meta property="og:description" content="二手商品 · NT$ 275 · 保存良好，歡迎洽詢" />');
    expect(response.text).toContain(`<meta property="og:image" content="https://wishlist.eclawbot.com/api/listing-media/${photoId}/thumbnail" />`);
    expect(response.text).toContain(`<meta property="og:url" content="https://wishlist.eclawbot.com/listings/${listingId}?v=3" />`);
    expect(response.text).not.toContain('<meta property="og:image" content="https://wishlist.eclawbot.com/og-image.png" />');
    expect(response.text.match(/<meta property="og:image"/g)).toHaveLength(1);
    // SEO: canonical without the version query, JSON-LD Product, crawlable body.
    expect(response.text).toContain(`<link rel="canonical" href="https://wishlist.eclawbot.com/listings/${listingId}" />`);
    expect(response.text).toContain('"@type":"Product"');
    expect(response.text).toMatch(/<h1 style="[^"]*">來自北極的禮物<\/h1>/);
});

it('uses the current public version for both preview caches despite stale or untrusted query parameters', async () => {
    findUnique.mockResolvedValue(fakeListing({ version: 4, title: '已更新的商品', price: new Prisma.Decimal('280.5'), status: 'RESERVED' }));
    const response = await http.get(`/listings/${listingId}?v=3&token=SYNTHETIC_PRIVATE_QUERY`);
    expect(response.status).toBe(200);
    expect(response.text).toContain(`<meta property="og:url" content="https://wishlist.eclawbot.com/listings/${listingId}?v=4" />`);
    expect(response.text).toContain(`<meta property="twitter:url" content="https://wishlist.eclawbot.com/listings/${listingId}?v=4" />`);
    expect(response.text).toContain('已更新的商品｜NT$ 280.5');
    expect(response.text).not.toContain('SYNTHETIC_PRIVATE_QUERY');
    expect(response.headers['cache-control']).toBe('no-store');
});

it('prefers an original seller photo over selected AI marketing artwork', async () => {
    findUnique.mockResolvedValue(fakeListing({ media: [
        { id: 'b5509492-26d5-460d-ae47-c281bb313c1c', capturePurpose: 'AI_MARKETING' },
        { id: photoId, capturePurpose: 'MANUAL_PHOTO' },
    ] }));
    const response = await http.get(`/listings/${listingId}`);
    expect(response.status).toBe(200);
    expect(response.text).toContain(`/api/listing-media/${photoId}/thumbnail`);
    // The artwork is never the preview picture. It is still the first picture of the page's gallery (see below).
    expect(response.text).not.toMatch(/<meta [^>]*b5509492-26d5-460d-ae47-c281bb313c1c/);
});

it('names the first picture of the gallery so the browser can fetch it alongside the page’s code', async () => {
    const hint = (id: string) => `<link rel="preload" as="image" href="/api/listing-media/${id}/image" referrerpolicy="no-referrer" />`;
    const single = await http.get(`/listings/${listingId}`);
    expect(single.text).toContain(hint(photoId));
    expect(single.text.match(/rel="preload"/g)).toHaveLength(1);
    // The gallery opens on whatever is positioned first, also when that is the selected artwork.
    findUnique.mockResolvedValue(fakeListing({ media: [
        { id: 'b5509492-26d5-460d-ae47-c281bb313c1c', capturePurpose: 'AI_MARKETING' },
        { id: photoId, capturePurpose: 'MANUAL_PHOTO' },
    ] }));
    const artworkFirst = await http.get(`/listings/${listingId}`);
    expect(artworkFirst.text).toContain(hint('b5509492-26d5-460d-ae47-c281bb313c1c'));
    expect(artworkFirst.text).not.toContain(hint(photoId));
    expect(artworkFirst.text.match(/rel="preload"/g)).toHaveLength(1);
    // Inside the block the page replaces, so it can never be left behind for another product.
    const block = artworkFirst.text.slice(artworkFirst.text.indexOf('LISTING_SHARE_META_START'), artworkFirst.text.indexOf('LISTING_SHARE_META_END'));
    expect(block).toContain('rel="preload"');
    findUnique.mockResolvedValue(fakeListing({ media: [] }));
    expect((await http.get(`/listings/${listingId}`)).text).not.toContain('rel="preload"');
    findUnique.mockResolvedValue(null);
    expect((await http.get(`/listings/${listingId}`)).text).not.toContain('rel="preload"');
});

it.each([
    ['priced', new Prisma.Decimal('275'), 'NT$ 275'],
    ['free', new Prisma.Decimal('0'), '免費贈送'],
    ['price unknown', null, '價格洽詢'],
])('keeps %s photo-less product metadata without presenting website art as its photo', async (_label, price, displayPrice) => {
    findUnique.mockResolvedValue(fakeListing({ media: [], price }));
    const response = await http.get(`/listings/${listingId}?v=1`);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.text).toContain(`來自北極的禮物｜${displayPrice}｜Wishlist.ai`);
    expect(response.text).toContain(`/listings/${listingId}?v=3`);
    expect(response.text).not.toMatch(/(?:og:image|twitter:image)/);
    expect(response.text).not.toContain('/og-image.png');
    expect(response.text).toContain('<meta property="twitter:card" content="summary" />');
});

it('describes selected AI-only artwork as marketing imagery, not a product photograph', async () => {
    findUnique.mockResolvedValue(fakeListing({ media: [{ id: photoId, capturePurpose: 'AI_MARKETING' }] }));
    const response = await http.get(`/listings/${listingId}`);
    expect(response.status).toBe(200);
    expect(response.text).toContain(`/api/listing-media/${photoId}/thumbnail`);
    expect(response.text).toContain('<meta property="og:image:alt" content="來自北極的禮物商品行銷示意圖" />');
    expect(response.text).not.toContain('來自北極的禮物商品照片');
});

it('escapes user-supplied text and formats free or missing prices honestly', async () => {
    findUnique.mockResolvedValue(fakeListing({ title: '漫畫 "限定" <script>', description: '盒裝 & 附件 <b>完整</b>', price: new Prisma.Decimal('0') }));
    const free = await http.get(`/listings/${listingId}`);
    expect(free.text).toContain('漫畫 &quot;限定&quot; &lt;script&gt;｜免費贈送');
    expect(free.text).toContain('盒裝 &amp; 附件 &lt;b&gt;完整&lt;/b&gt;');
    expect(free.text).not.toContain('<script>｜免費贈送');
    findUnique.mockResolvedValue(fakeListing({ price: null }));
    const noPrice = await http.get(`/listings/${listingId}`);
    expect(noPrice.text).toContain('來自北極的禮物｜價格洽詢｜Wishlist.ai');
});

it.each([
    ['not found', null],
    ['draft', fakeListing({ status: 'DRAFT' })],
    ['expired', fakeListing({ expiresAt: new Date('2020-01-01') })],
    ['removed', fakeListing({ status: 'REMOVED' })],
    ['sold', fakeListing({ status: 'SOLD' })],
])('does not expose %s product metadata', async (_label, listing) => {
    findUnique.mockResolvedValue(listing);
    const response = await http.get(`/listings/${listingId}`);
    expect(response.status).toBe(404);
    expect(response.text).not.toContain('來自北極的禮物');
    expect(response.text).toContain('/og-image.png');
});

it.each([0, 2147483648])('fails without product metadata for invalid stored version %s', async version => {
    findUnique.mockResolvedValue(fakeListing({ version }));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
        const response = await http.get(`/listings/${listingId}`);
        expect(response.status).toBe(503);
        expect(response.text).not.toContain('來自北極的禮物');
        expect(response.text).not.toContain(photoId);
    } finally { log.mockRestore(); }
});

it('rejects malformed IDs without querying the database', async () => {
    const response = await http.get('/listings/not-a-uuid');
    expect(response.status).toBe(404);
    expect(findUnique).not.toHaveBeenCalled();
});
