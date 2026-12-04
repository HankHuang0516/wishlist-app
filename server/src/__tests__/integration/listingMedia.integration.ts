import express from 'express';
import { createServer } from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import prisma from '../../lib/prisma';
import listingRoutes from '../../routes/listingRoutes';
import mediaRoutes from '../../routes/listingMediaRoutes';
import wishRoutes from '../../routes/nativeWishRoutes';
import { drainMediaErasureTasks } from '../../lib/accountErasure';
import { FlickrMediaUnavailable, ListingFlickrStorage } from '../../lib/listingFlickrStorage';
import { clearFreshUploads } from '../../controllers/listingMediaController';

const { assertTestDatabase } = require('../../../../scripts/assert-test-database.cjs');
assertTestDatabase(process.env.TEST_DATABASE_URL);
if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw new Error('Explicit matching test database configuration required');
const secret = 'media-integration-only-test-secret'; process.env.JWT_SECRET = secret;
const app = express(); app.set('trust proxy', 1); app.use(express.json());
app.use('/api/listings', listingRoutes); app.use('/api/listing-media', mediaRoutes); app.use('/api/native-wishes', wishRoutes);
// One owned loopback listener avoids transient per-request listen/close races.
const server = createServer(app);
let seller: number, third: number, root: string, jpeg: Buffer, sequence = 1;
const savedRoot = process.env.LISTING_MEDIA_STORAGE_ROOT;
const savedMode = process.env.NODE_ENV;
const savedProvider = process.env.LISTING_MEDIA_STORAGE_PROVIDER;
const savedPilotUserId = process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID;
const savedThumbnailAge = process.env.MEDIA_THUMBNAIL_MAX_AGE_S;
const token = (id: number) => jwt.sign({ id }, secret, { expiresIn: '1h' });
const upload = (id = seller, clientUploadId: string = randomUUID(), input?: Buffer, mime = 'image/jpeg',
    purpose?: 'MANUAL_PHOTO' | 'BATCH_ITEM') => {
    const req = request(server).post('/api/listing-media').set('Authorization', 'Bearer ' + token(id))
        .set('X-Forwarded-For', '198.51.100.' + (sequence++ % 250 + 1)).field('clientUploadId', clientUploadId);
    if (purpose) req.field('capturePurpose', purpose);
    return req.attach('image', input ?? jpeg, { filename: '../../private-address.jpg', contentType: mime });
};
const image = (id: string, variant = 'image', user?: number) => {
    const r = request(server).get(`/api/listing-media/${id}/${variant}`); return user ? r.set('Authorization', 'Bearer ' + token(user)) : r;
};
const del = (id: string, user = seller) => request(server).delete('/api/listing-media/' + id).set('Authorization', 'Bearer ' + token(user));
const listingBody = (mediaId: string, publish = true) => ({ clientListingId: randomUUID(), title: '測試商品照片', description: '合成測試圖片與商品', brand: '測試品牌', category: 'other', condition: 'USED',
    price: 99, deliveryMethods: ['MEETUP'], mediaIds: [mediaId], location: { county: '台北市', district: '中山區', latitude: 25.05, longitude: 121.52 }, publish, consentToMap: publish });

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    process.env.NODE_ENV = 'test'; root = await fs.mkdtemp(path.join(os.tmpdir(), 'wishlist-media-api-test-')); process.env.LISTING_MEDIA_STORAGE_ROOT = root;
    delete process.env.MEDIA_THUMBNAIL_MAX_AGE_S;
    const run = randomUUID(); const users = await Promise.all(['seller', 'third'].map(role => prisma.user.create({ data: { phoneNumber: `${run}-${role}`, password: 'synthetic-unused-password', isEmailVerified: true } })));
    [seller, third] = users.map(x => x.id);
    jpeg = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#cc8855' } }).jpeg()
        .withExif({ IFD0: { Artist: 'PRIVATE_TEST_OWNER' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '25/1 3/1 1/1', GPSLongitudeRef: 'E', GPSLongitude: '121/1 31/1 1/1' } }).toBuffer();
});
beforeEach(async () => {
    await prisma.wishlist.deleteMany({ where: { userId: { in: [seller, third] } } });
    await prisma.wishCreateReceipt.deleteMany({ where: { userId: { in: [seller, third] } } });
    await prisma.listing.deleteMany({ where: { ownerUserId: { in: [seller, third] } } });
    await prisma.listingMedia.deleteMany({ where: { ownerUserId: { in: [seller, third] } } });
});
afterAll(async () => {
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    if (seller) await prisma.user.deleteMany({ where: { id: { in: [seller, third] } } });
    await prisma.$disconnect();
    if (savedRoot === undefined) delete process.env.LISTING_MEDIA_STORAGE_ROOT; else process.env.LISTING_MEDIA_STORAGE_ROOT = savedRoot;
    if (savedMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = savedMode;
    if (savedProvider === undefined) delete process.env.LISTING_MEDIA_STORAGE_PROVIDER; else process.env.LISTING_MEDIA_STORAGE_PROVIDER = savedProvider;
    if (savedPilotUserId === undefined) delete process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID; else process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = savedPilotUserId;
    if (savedThumbnailAge === undefined) delete process.env.MEDIA_THUMBNAIL_MAX_AGE_S; else process.env.MEDIA_THUMBNAIL_MAX_AGE_S = savedThumbnailAge;
    if (root) await fs.rm(root, { recursive: true, force: true }); // Exactly this suite's generated temp folder.
});

describe('real listing photo upload / private read / PostgreSQL', () => {
    it('reports AI availability for the signed-in account without exposing the pilot ID', async () => {
        const saved = { enabled: process.env.MINIMAX_LISTING_AI_ENABLED, pilot: process.env.MINIMAX_LISTING_AI_PILOT_USER_ID,
            callback: process.env.WISHLIST_MINIMAX_CALLBACK_TOKEN };
        const endpoint = '/api/listing-media/ai-availability';
        const check = (user: number) => request(server).get(endpoint).set('Authorization', 'Bearer ' + token(user));
        try {
            expect((await request(server).get(endpoint)).status).toBe(401);
            delete process.env.MINIMAX_LISTING_AI_ENABLED;
            expect((await check(seller)).body).toEqual({ available: false });
            process.env.MINIMAX_LISTING_AI_ENABLED = '1';
            process.env.WISHLIST_MINIMAX_CALLBACK_TOKEN = 'synthetic-listing-ai-worker-token-at-least-32-chars';
            process.env.MINIMAX_LISTING_AI_PILOT_USER_ID = String(seller);
            const pilot = await check(seller), other = await check(third);
            expect(pilot.status).toBe(200); expect(pilot.body).toEqual({ available: true });
            expect(pilot.headers['cache-control']).toBe('private, no-store');
            expect(other.status).toBe(200); expect(other.body).toEqual({ available: false });
            expect(JSON.stringify(other.body)).not.toContain(String(seller));
            delete process.env.MINIMAX_LISTING_AI_PILOT_USER_ID;
            expect((await check(third)).body).toEqual({ available: true });
        } finally {
            for (const [key, value] of Object.entries({ MINIMAX_LISTING_AI_ENABLED: saved.enabled,
                MINIMAX_LISTING_AI_PILOT_USER_ID: saved.pilot, WISHLIST_MINIMAX_CALLBACK_TOKEN: saved.callback })) {
                if (value === undefined) delete process.env[key]; else process.env[key] = value;
            }
        }
    });
    it('pages every owner-only private batch draft without repeating or leaking another purpose', async () => {
        const createdAt = new Date();
        const batchIds = Array.from({ length: 32 }, () => randomUUID());
        const olderBatchId = randomUUID();
        await prisma.listingMedia.createMany({ data: [
            ...batchIds.map(id => ({ id, ownerUserId: seller, capturePurpose: 'BATCH_ITEM' as const,
                imageUrl: `https://example.invalid/${id}/image`, thumbnailUrl: `https://example.invalid/${id}/thumbnail`,
                contentHash: 'a'.repeat(64), clientUploadId: randomUUID(), createdAt })),
            { id: olderBatchId, ownerUserId: seller, capturePurpose: 'BATCH_ITEM' as const,
                imageUrl: 'https://example.invalid/old-batch/image', thumbnailUrl: 'https://example.invalid/old-batch/thumbnail',
                contentHash: 'a'.repeat(64), clientUploadId: randomUUID(), createdAt: new Date(Date.now() - 45 * 86_400_000) },
            { id: randomUUID(), ownerUserId: seller, capturePurpose: 'MANUAL_PHOTO' as const,
                imageUrl: 'https://example.invalid/manual/image', thumbnailUrl: 'https://example.invalid/manual/thumbnail',
                contentHash: 'b'.repeat(64), clientUploadId: randomUUID(), createdAt },
            { id: randomUUID(), ownerUserId: third, capturePurpose: 'BATCH_ITEM' as const,
                imageUrl: 'https://example.invalid/third/image', thumbnailUrl: 'https://example.invalid/third/thumbnail',
                contentHash: 'c'.repeat(64), clientUploadId: randomUUID(), createdAt },
        ] });
        const list = (user: number, cursor?: string) => request(server).get('/api/listing-media/unused')
            .set('Authorization', 'Bearer ' + token(user)).query({ purpose: 'BATCH_ITEM', ...(cursor ? { cursor } : {}) });
        const first = await list(seller);
        expect(first.status).toBe(200);
        expect(first.headers['cache-control']).toBe('private, no-store');
        expect(first.body.items).toHaveLength(30);
        expect(first.body.nextCursor).toBe(first.body.items[29].id);
        const second = await list(seller, first.body.nextCursor);
        expect(second.status).toBe(200);
        expect(second.body.items).toHaveLength(3);
        expect(second.body.nextCursor).toBeNull();
        expect(new Set([...first.body.items, ...second.body.items].map((row: { id: string }) => row.id)))
            .toEqual(new Set([...batchIds, olderBatchId]));
        expect((await list(third, first.body.nextCursor)).status).toBe(400);
        expect((await list(seller, randomUUID())).status).toBe(400);
        expect((await request(server).get('/api/listing-media/unused').set('Authorization', 'Bearer ' + token(seller))
            .query({ purpose: 'BATCH_ITEM', cursor: 'bad-id' })).status).toBe(400);
    });
    it('keeps manual multi-angle photos out of batch recovery and adopts legacy photos only on explicit owner action', async () => {
        const batchUploadId = randomUUID();
        const batch = (await upload(seller, batchUploadId, undefined, 'image/jpeg', 'BATCH_ITEM')).body;
        const manual = (await upload(seller, randomUUID(), undefined, 'image/jpeg', 'MANUAL_PHOTO')).body;
        const legacy = (await upload()).body;
        const list = (purpose: string, user = seller) => request(server).get('/api/listing-media/unused')
            .set('Authorization', 'Bearer ' + token(user)).query({ purpose });
        expect((await list('BATCH_ITEM')).body.items.map((item: { id: string }) => item.id)).toEqual([batch.id]);
        expect((await list('BATCH_ITEM')).body.items[0].clientUploadId).toBe(batchUploadId);
        expect((await list('MANUAL_PHOTO')).body.items.map((item: { id: string }) => item.id)).toEqual([manual.id]);
        expect((await list('LEGACY_UNKNOWN')).body.items.map((item: { id: string }) => item.id)).toEqual([legacy.id]);
        expect((await list('BATCH_ITEM', third)).body.items).toEqual([]);
        expect((await list('BATCH_ITEM,MANUAL_PHOTO')).status).toBe(400);
        const endpoint = `/api/listing-media/${legacy.id}/capture-purpose`;
        expect((await request(server).put(endpoint).send({ capturePurpose: 'BATCH_ITEM' })).status).toBe(401);
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(third))
            .send({ capturePurpose: 'BATCH_ITEM' })).status).toBe(404);
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ capturePurpose: 'MANUAL_PHOTO' })).status).toBe(400);
        expect((await request(server).put(`/api/listing-media/${manual.id}/capture-purpose`)
            .set('Authorization', 'Bearer ' + token(seller)).send({ capturePurpose: 'BATCH_ITEM' })).status).toBe(404);
        const adopted = await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ capturePurpose: 'BATCH_ITEM' });
        expect(adopted.status).toBe(200);
        expect(adopted.body).toEqual({ mediaId: legacy.id, capturePurpose: 'BATCH_ITEM' });
        expect((await list('BATCH_ITEM')).body.items.map((item: { id: string }) => item.id)).toEqual(expect.arrayContaining([batch.id, legacy.id]));
        expect((await list('MANUAL_PHOTO')).body.items.map((item: { id: string }) => item.id)).toEqual([manual.id]);
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ capturePurpose: 'BATCH_ITEM' })).status).toBe(404);
        const attached = (await upload()).body;
        expect((await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller))
            .send(listingBody(attached.id, false))).status).toBe(201);
        expect((await request(server).put(`/api/listing-media/${attached.id}/capture-purpose`)
            .set('Authorization', 'Bearer ' + token(seller)).send({ capturePurpose: 'BATCH_ITEM' })).status).toBe(404);
        const reused = randomUUID();
        expect((await upload(seller, reused, undefined, 'image/jpeg', 'BATCH_ITEM')).status).toBe(201);
        expect((await upload(seller, reused)).status).toBe(200); // older clients omit the tag on retries
        expect((await upload(seller, reused, undefined, 'image/jpeg', 'MANUAL_PHOTO')).status).toBe(409);
    });
    it('requires real authentication before receiving any upload', async () => {
        const r = await request(server).post('/api/listing-media').attach('image', jpeg, 'photo.jpg'); expect(r.status).toBe(401);
        expect(await prisma.listingMedia.count({ where: { ownerUserId: seller } })).toBe(0);
    });
    it('persists only encoded WebP and thumbnail; original names and metadata do not escape', async () => {
        const r = await upload(); expect(r.status).toBe(201);
        expect(r.body).toMatchObject({ width: 640, height: 480 });
        expect(JSON.stringify(r.body)).not.toContain('private-address'); expect(JSON.stringify(r.body)).not.toContain(root);
        const files = (await fs.readdir(path.join(root, r.body.id))).sort(); expect(files).toEqual(['image.webp', 'thumbnail.webp']);
        const actual = await image(r.body.id, 'image', seller); expect(actual.status).toBe(200);
        expect(actual.headers['content-type']).toBe('image/webp'); expect(actual.headers['cache-control']).toBe('private, no-store'); expect(actual.headers['x-content-type-options']).toBe('nosniff');
        const metadata = await sharp(actual.body).metadata(); expect(metadata.exif).toBeUndefined(); expect(metadata.xmp).toBeUndefined();
        expect(actual.body.includes(Buffer.from('PRIVATE_TEST_OWNER'))).toBe(false);
        expect(await sharp((await image(r.body.id, 'thumbnail', seller)).body).metadata()).toMatchObject({ width: 320, height: 320 });
    });
    it('does not expose unbound/draft photos to anonymous users or another authenticated user', async () => {
        const photo = (await upload()).body;
        expect((await image(photo.id)).status).toBe(404); expect((await image(photo.id, 'image', third)).status).toBe(404);
        const draft = await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller)).send(listingBody(photo.id, false)); expect(draft.status).toBe(201);
        expect((await image(photo.id)).status).toBe(404); expect((await image(photo.id, 'thumbnail', third)).status).toBe(404);
        const own = await image(photo.id, 'thumbnail', seller); expect(own.status).toBe(200);
        expect(own.headers['cache-control']).toBe('private, no-store'); // only its owner may read it: no browser is told to keep it
    });
    it('queues only the owner’s unbound photo for listing AI and grants the worker a temporary image read', async () => {
        const saved = { enabled: process.env.MINIMAX_LISTING_AI_ENABLED, pilot: process.env.MINIMAX_LISTING_AI_PILOT_USER_ID,
            token: process.env.WISHLIST_MINIMAX_CALLBACK_TOKEN };
        const workerToken = 'synthetic-listing-ai-worker-token-at-least-32-chars';
        try {
            const photo = (await upload()).body;
            const url = `/api/listing-media/${photo.id}/ai-draft`;
            expect((await request(server).post(url)).status).toBe(401);
            expect((await request(server).post(url).set('Authorization', 'Bearer ' + token(third))).status).toBe(404);
            expect((await request(server).post(url).set('Authorization', 'Bearer ' + token(seller))).status).toBe(503);
            process.env.MINIMAX_LISTING_AI_ENABLED = '1'; process.env.MINIMAX_LISTING_AI_PILOT_USER_ID = String(seller);
            process.env.WISHLIST_MINIMAX_CALLBACK_TOKEN = workerToken;
            const queued = await request(server).post(url).set('Authorization', 'Bearer ' + token(seller));
            expect(queued.status).toBe(202); expect(queued.body).toMatchObject({ mediaId: photo.id, status: 'PENDING', draft: null });
            expect((await request(server).post(url).set('Authorization', 'Bearer ' + token(seller))).status).toBe(200);
            // A waiting photo reports its place in the vision queue: an older waiting photo is ahead of it.
            expect(queued.body.queue).toMatchObject({ state: 'WAITING', ahead: 0, since: null });
            const older = (await upload()).body;
            await prisma.listingMedia.update({ where: { id: older.id }, data: { aiDraftStatus: 'PENDING', createdAt: new Date(Date.now() - 3_600_000) } });
            const behind = await request(server).get(url).set('Authorization', 'Bearer ' + token(seller));
            expect(behind.body.queue).toMatchObject({ state: 'WAITING', ahead: 1 });
            expect(behind.body.queue.etaSeconds).toBeGreaterThan(queued.body.queue.etaSeconds);
            // A stalled older photo goes back in line at its place, so it still counts.
            await prisma.listingMedia.update({ where: { id: older.id }, data: { aiDraftStatus: 'PROCESSING', aiDraftUpdatedAt: new Date(Date.now() - 11 * 60_000) } });
            expect((await request(server).get(url).set('Authorization', 'Bearer ' + token(seller))).body.queue).toMatchObject({ ahead: 1 });
            await prisma.listingMedia.update({ where: { id: older.id }, data: { aiDraftStatus: 'PROCESSING', aiDraftUpdatedAt: new Date() } });
            expect((await request(server).get(url).set('Authorization', 'Bearer ' + token(seller))).body.queue).toMatchObject({ ahead: 0 });
            await prisma.listingMedia.update({ where: { id: older.id }, data: { aiDraftStatus: 'SKIPPED' } });
            expect((await request(server).get(url).set('Authorization', 'Bearer ' + token(third))).status).toBe(404);
            const unused = await request(server).get('/api/listing-media/unused').set('Authorization', 'Bearer ' + token(seller));
            expect(unused.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: photo.id, aiDraftStatus: 'PENDING' })]));
            expect((await image(photo.id)).status).toBe(404);
            expect((await request(server).get(`/api/listing-media/${photo.id}/image`).set('Authorization', `Bearer ${workerToken}`)).status).toBe(404);
            await prisma.listingMedia.update({ where: { id: photo.id }, data: { aiDraftStatus: 'PROCESSING', aiDraftJobId: randomUUID() } });
            expect((await request(server).get(`/api/listing-media/${photo.id}/image`).set('Authorization', `Bearer ${workerToken}`)).status).toBe(200);
            expect((await request(server).get(`/api/listing-media/${photo.id}/thumbnail`).set('Authorization', `Bearer ${workerToken}`)).status).toBe(404);
            expect((await request(server).get(url).set('Authorization', 'Bearer ' + token(seller))).body.queue).toMatchObject({ state: 'WORKING', ahead: 0 });
            await prisma.listingMedia.update({ where: { id: photo.id }, data: { aiDraftStatus: 'COMPLETED', aiDraftJobId: null } });
            // After three recognitions the server says so with the status, and refuses another with a fixed code.
            await prisma.listingMedia.update({ where: { id: photo.id }, data: { aiDraftStatus: 'FAILED', aiDraftAttempts: 3 } });
            expect((await request(server).get(url).set('Authorization', 'Bearer ' + token(seller))).body).toMatchObject({ status: 'FAILED', retryLimitReached: true });
            const refused = await request(server).post(url).set('Authorization', 'Bearer ' + token(seller));
            expect(refused.status).toBe(429); expect(refused.body.errorCode).toBe('LISTING_AI_RETRY_LIMIT');
            expect(refused.body.error).not.toMatch(/重試/);
            await prisma.listingMedia.update({ where: { id: photo.id }, data: { aiDraftStatus: 'COMPLETED', aiDraftAttempts: 1 } });
            expect((await request(server).get(`/api/listing-media/${photo.id}/image`).set('Authorization', `Bearer ${workerToken}`)).status).toBe(404);
        } finally {
            for (const [key, value] of Object.entries({ MINIMAX_LISTING_AI_ENABLED: saved.enabled,
                MINIMAX_LISTING_AI_PILOT_USER_ID: saved.pilot, WISHLIST_MINIMAX_CALLBACK_TOKEN: saved.token })) {
                if (value === undefined) delete process.env[key]; else process.env[key] = value;
            }
        }
    });
    it('restores seller edits for an unused photo and fences other users, stale versions and published media', async () => {
        const photo = (await upload()).body;
        const endpoint = `/api/listing-media/${photo.id}/seller-draft`;
        const draft = { clientListingId: randomUUID(), form: { title: '藍色杯子', description: '可見杯口缺角，請買家確認。',
            brand: '', category: 'home', condition: 'USED', price: '120' }, touched: { title: true, price: true } };
        expect((await request(server).put(endpoint).send({ expectedVersion: 0, draft })).status).toBe(401);
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(third))
            .send({ expectedVersion: 0, draft })).status).toBe(404);
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ expectedVersion: 0, draft: { ...draft, latitude: '25.033' } })).status).toBe(400);
        const saved = await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ expectedVersion: 0, draft });
        expect(saved.status).toBe(200); expect(saved.body).toEqual({ mediaId: photo.id, version: 1 });
        const restored = await request(server).get('/api/listing-media/unused').set('Authorization', 'Bearer ' + token(seller));
        expect(restored.headers['cache-control']).toBe('private, no-store');
        expect(restored.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: photo.id,
            sellerDraftVersion: 1, sellerDraft: draft })]));
        expect((await request(server).get('/api/listing-media/unused').set('Authorization', 'Bearer ' + token(third))).body.items)
            .not.toEqual(expect.arrayContaining([expect.objectContaining({ id: photo.id })]));
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ expectedVersion: 0, draft })).status).toBe(409);
        const listing = await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller))
            .send(listingBody(photo.id));
        expect(listing.status).toBe(201);
        expect((await request(server).put(endpoint).set('Authorization', 'Bearer ' + token(seller))
            .send({ expectedVersion: 1, draft })).status).toBe(404);
        expect((await prisma.listingMedia.findUniqueOrThrow({ where: { id: photo.id } })).sellerDraft).toBeNull();
    });
    it('attaches a camera/gallery upload to one wish, exposes its opaque image to EClaw, and erases it on deletion', async () => {
        const photo = (await upload()).body;
        expect((await image(photo.id)).status).toBe(404);
        const list = await request(server).post('/api/native-wishes/lists').set('Authorization', 'Bearer ' + token(seller))
            .send({ clientRequestId: randomUUID(), title: '合成照片願望' });
        expect(list.status).toBe(201);
        const body = { clientRequestId: randomUUID(), name: '待辨識商品', mediaId: photo.id };
        const create = () => request(server).post(`/api/native-wishes/lists/${list.body.resource.id}/items`)
            .set('Authorization', 'Bearer ' + token(seller)).send(body);
        const first = await create(), repeat = await create();
        expect(first.status).toBe(201); expect(first.body.replayed).toBe(false);
        expect(first.body.resource).toMatchObject({ imageUrl: photo.imageUrl, aiStatus: 'PENDING' });
        expect(repeat.status).toBe(201); expect(repeat.body.replayed).toBe(true);
        expect((await image(photo.id)).status).toBe(200);
        const wishThumbnail = await image(photo.id, 'thumbnail'); expect(wishThumbnail.status).toBe(200);
        expect(wishThumbnail.headers['cache-control']).toBe('private, no-store'); // a wish photo is not a listing on sale
        expect((await request(server).post(`/api/native-wishes/lists/${list.body.resource.id}/items`).set('Authorization', 'Bearer ' + token(third))
            .send({ clientRequestId: randomUUID(), name: 'steal', mediaId: photo.id })).status).toBe(404);
        expect((await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller)).send(listingBody(photo.id))).status).not.toBe(201);
        expect((await del(photo.id)).status).toBe(404);
        const removed = await request(server).delete(`/api/native-wishes/items/${first.body.resource.id}`).set('Authorization', 'Bearer ' + token(seller));
        expect(removed.status).toBe(200);
        expect((await image(photo.id)).status).toBe(404);
        expect(await prisma.mediaErasureTask.findUnique({ where: { mediaId: photo.id } })).not.toBeNull();
        await drainMediaErasureTasks();
        await expect(fs.stat(path.join(root, photo.id))).rejects.toThrow();
    });
    it('refuses to attach another user’s unbound photo', async () => {
        const photo = (await upload(third)).body;
        const list = await request(server).post('/api/native-wishes/lists').set('Authorization', 'Bearer ' + token(seller))
            .send({ clientRequestId: randomUUID(), title: '合成清單' });
        const result = await request(server).post(`/api/native-wishes/lists/${list.body.resource.id}/items`)
            .set('Authorization', 'Bearer ' + token(seller)).send({ clientRequestId: randomUUID(), name: '不應建立', mediaId: photo.id });
        expect(result.status).toBe(409);
        expect(await prisma.item.count({ where: { wishlistId: list.body.resource.id } })).toBe(0);
        expect((await image(photo.id)).status).toBe(404);
    });
    it('shows published photos publicly and stops public reads immediately on removal/expiry', async () => {
        const photo = (await upload()).body;
        const listing = await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller)).send(listingBody(photo.id)); expect(listing.status).toBe(201);
        const full = await image(photo.id); expect(full.status).toBe(200); expect(full.headers['cache-control']).toBe('private, no-store');
        // On sale, so everyone sees it: the thumbnail may stay in the viewer's browser for ten minutes, whoever asks.
        for (const reader of [undefined, third, seller]) {
            const shown = await image(photo.id, 'thumbnail', reader); expect(shown.status).toBe(200);
            expect(shown.headers['cache-control']).toBe('private, max-age=600'); expect(shown.headers['content-type']).toBe('image/webp');
        }
        process.env.MEDIA_THUMBNAIL_MAX_AGE_S = '0';
        try { expect((await image(photo.id, 'thumbnail')).headers['cache-control']).toBe('private, no-store'); }
        finally { delete process.env.MEDIA_THUMBNAIL_MAX_AGE_S; }
        await prisma.listing.update({ where: { id: listing.body.id }, data: { publishedAt: new Date('2020-01-01'), expiresAt: new Date('2020-02-01') } });
        expect((await image(photo.id)).status).toBe(404); expect((await image(photo.id, 'image', seller)).status).toBe(200);
        // Off sale it is the owner's alone again, and not kept.
        expect((await image(photo.id, 'thumbnail')).status).toBe(404);
        const ownerOnly = await image(photo.id, 'thumbnail', seller); expect(ownerOnly.status).toBe(200); expect(ownerOnly.headers['cache-control']).toBe('private, no-store');
        await prisma.listing.update({ where: { id: listing.body.id }, data: { status: 'REMOVED' } }); expect((await image(photo.id)).status).toBe(404);
    });
    it('returns the same photo after an upload retry and rejects key reuse with different pixels', async () => {
        const key = randomUUID(); const first = await upload(seller, key); const retry = await upload(seller, key);
        expect(first.status).toBe(201); expect(retry.status).toBe(200); expect(retry.body.id).toBe(first.body.id);
        const other = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#111111' } }).jpeg().toBuffer();
        expect((await upload(seller, key, other)).status).toBe(409);
        expect(await prisma.listingMedia.count({ where: { ownerUserId: seller } })).toBe(1);
    });
    it('recovers uncertain upload results only for the owner through the client upload key', async () => {
        const key = randomUUID(); const photo = (await upload(seller, key)).body;
        const lookup = (user?: number, value = key) => {
            const r = request(server).get('/api/listing-media/by-upload-id/' + value); return user ? r.set('Authorization', 'Bearer ' + token(user)) : r;
        };
        expect((await lookup()).status).toBe(401); expect((await lookup(third)).status).toBe(404);
        const unused = await lookup(seller);
        expect(unused.body).toMatchObject({ id: photo.id, listingId: null, wishItemId: null });
        const draft = await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller))
            .send(listingBody(photo.id, false));
        expect(draft.status).toBe(201);
        expect((await lookup(seller)).body).toMatchObject({ id: photo.id, listingId: draft.body.id, wishItemId: null });
        expect((await lookup(seller, randomUUID())).status).toBe(404);
    });
    it('rejects unsupported, forged and oversized files and malformed multipart IDs', async () => {
        expect((await upload(seller, randomUUID(), Buffer.from('<svg/>'), 'image/svg+xml')).status).toBe(400);
        expect((await upload(seller, randomUUID(), Buffer.from('not jpeg'))).status).toBe(400);
        expect((await upload(seller, 'invalid')).status).toBe(400);
        expect((await upload(seller, randomUUID(), Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
        const extra = await request(server).post('/api/listing-media').set('Authorization', 'Bearer ' + token(seller)).field('clientUploadId', randomUUID()).field('ownerUserId', third.toString()).attach('image', jpeg, 'photo.jpg');
        expect(extra.status).toBe(400); expect(await prisma.listingMedia.count({ where: { ownerUserId: seller } })).toBe(0);
    });
    it('only deletes the owner’s unbound photo and keeps another user’s data intact', async () => {
        const photo = (await upload()).body;
        expect((await del(photo.id, third)).status).toBe(404); expect((await image(photo.id, 'image', seller)).status).toBe(200);
        expect((await del(photo.id)).status).toBe(204); expect((await image(photo.id, 'image', seller)).status).toBe(404);
        await expect(fs.stat(path.join(root, photo.id))).rejects.toThrow();
    });
    it('refuses deleting a photo attached to a listing even if its owner requests it', async () => {
        const photo = (await upload()).body;
        const draft = await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller)).send(listingBody(photo.id, false)); expect(draft.status).toBe(201);
        expect((await del(photo.id)).status).toBe(404); expect((await image(photo.id, 'image', seller)).status).toBe(200);
    });
    it('stores a new APP wish on Flickr, proxies its photo, and durably erases the remote ID', async () => {
        process.env.LISTING_MEDIA_STORAGE_PROVIDER = 'flickr';
        process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = String(seller);
        const ready = jest.spyOn(ListingFlickrStorage.prototype, 'ready').mockResolvedValue();
        const uploadRemote = jest.spyOn(ListingFlickrStorage.prototype, 'upload').mockResolvedValue({ photoId: '123456',
            imageSource: 'https://live.staticflickr.com/22/123456_abc_h.jpg', thumbnailSource: 'https://live.staticflickr.com/22/123456_abc_n.jpg' });
        const readRemote = jest.spyOn(ListingFlickrStorage.prototype, 'read').mockResolvedValue(await sharp(jpeg).jpeg().toBuffer());
        const removeRemote = jest.spyOn(ListingFlickrStorage.prototype, 'remove').mockResolvedValue();
        try {
            const uploaded = await upload(); expect(uploaded.status).toBe(201);
            expect(uploadRemote).toHaveBeenCalledTimes(1);
            const row = await prisma.listingMedia.findUniqueOrThrow({ where: { id: uploaded.body.id } });
            expect(row).toMatchObject({ flickrPhotoId: '123456', imageUrl: uploaded.body.imageUrl });
            await expect(fs.stat(path.join(root, row.id))).rejects.toMatchObject({ code: 'ENOENT' });
            expect((await image(row.id)).status).toBe(404);
            const list = await request(server).post('/api/native-wishes/lists').set('Authorization', 'Bearer ' + token(seller))
                .send({ clientRequestId: randomUUID(), title: 'Flickr wish' });
            const wish = await request(server).post(`/api/native-wishes/lists/${list.body.resource.id}/items`)
                .set('Authorization', 'Bearer ' + token(seller)).send({ clientRequestId: randomUUID(), name: '待辨識', mediaId: row.id });
            expect(wish.status).toBe(201);
            expect((await image(row.id)).status).toBe(200);
            expect(readRemote).toHaveBeenCalledWith(row.flickrImageUrl, '123456');
            await request(server).delete(`/api/native-wishes/items/${wish.body.resource.id}`).set('Authorization', 'Bearer ' + token(seller));
            expect(await prisma.mediaErasureTask.findUnique({ where: { mediaId: row.id } })).toMatchObject({ flickrPhotoId: '123456' });
            await drainMediaErasureTasks();
            expect(removeRemote).toHaveBeenCalledWith('123456');
            expect(await prisma.mediaErasureTask.findUnique({ where: { mediaId: row.id } })).toBeNull();
            const otherUserUpload = await upload(third);
            expect(otherUserUpload.status).toBe(201);
            expect(uploadRemote).toHaveBeenCalledTimes(1);
            expect(await prisma.listingMedia.findUniqueOrThrow({ where: { id: otherUserUpload.body.id } })).toMatchObject({ flickrPhotoId: null });
            expect((await fs.readdir(path.join(root, otherUserUpload.body.id))).sort()).toEqual(['image.webp', 'thumbnail.webp']);
        } finally {
            ready.mockRestore(); uploadRemote.mockRestore(); readRemote.mockRestore(); removeRemote.mockRestore();
            if (savedProvider === undefined) delete process.env.LISTING_MEDIA_STORAGE_PROVIDER; else process.env.LISTING_MEDIA_STORAGE_PROVIDER = savedProvider;
            if (savedPilotUserId === undefined) delete process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID; else process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = savedPilotUserId;
        }
    });
    // 2026-12-04: Flickr serves a just-uploaded photo's full-size rendition only after a short while; the photo AI worker
    // reads it seconds after upload and every draft failed with 404.
    it('serves a just-uploaded photo from the bytes it sent to Flickr until Flickr can serve it, after the same access check', async () => {
        process.env.LISTING_MEDIA_STORAGE_PROVIDER = 'flickr';
        process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = String(seller);
        const ready = jest.spyOn(ListingFlickrStorage.prototype, 'ready').mockResolvedValue();
        const uploadRemote = jest.spyOn(ListingFlickrStorage.prototype, 'upload').mockResolvedValue({ photoId: '654321',
            imageSource: 'https://live.staticflickr.com/22/654321_abc_h.jpg', thumbnailSource: 'https://live.staticflickr.com/22/654321_abc_n.jpg' });
        const readRemote = jest.spyOn(ListingFlickrStorage.prototype, 'read').mockRejectedValue(new FlickrMediaUnavailable());
        try {
            const uploaded = await upload(); expect(uploaded.status).toBe(201);
            const fresh = await image(uploaded.body.id, 'image', seller);
            expect(fresh.status).toBe(200);
            expect(fresh.headers['content-type']).toBe('image/webp');
            expect(fresh.headers['cache-control']).toBe('private, no-store');
            expect(fresh.body.subarray(8, 12).toString('ascii')).toBe('WEBP');
            expect((await image(uploaded.body.id, 'thumbnail', seller)).status).toBe(200);
            expect((await image(uploaded.body.id)).status).toBe(404);                      // anonymous: same access check
            expect((await image(uploaded.body.id, 'image', third)).status).toBe(404);      // another account
            const removed = await upload(); expect(removed.status).toBe(201);
            expect((await image(removed.body.id, 'image', seller)).status).toBe(200);
            await prisma.listingMedia.delete({ where: { id: removed.body.id } });
            expect((await image(removed.body.id, 'image', seller)).status).toBe(404);     // removed: nothing from memory
            clearFreshUploads();
            expect((await image(uploaded.body.id, 'image', seller)).status).toBe(404);     // past the window, Flickr still down
            readRemote.mockResolvedValue(await sharp(jpeg).jpeg().toBuffer());
            const later = await image(uploaded.body.id, 'image', seller);
            expect(later.status).toBe(200); expect(later.headers['content-type']).toBe('image/jpeg');
        } finally {
            clearFreshUploads();
            ready.mockRestore(); uploadRemote.mockRestore(); readRemote.mockRestore();
            if (savedProvider === undefined) delete process.env.LISTING_MEDIA_STORAGE_PROVIDER; else process.env.LISTING_MEDIA_STORAGE_PROVIDER = savedProvider;
            if (savedPilotUserId === undefined) delete process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID; else process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = savedPilotUserId;
        }
    });
    it('proxies a Flickr-stored listing on sale with a short browser lifetime for its thumbnail and answers a revalidation with 304', async () => {
        process.env.LISTING_MEDIA_STORAGE_PROVIDER = 'flickr';
        process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = String(seller);
        const sources = { imageSource: 'https://live.staticflickr.com/22/223344_abc_h.jpg', thumbnailSource: 'https://live.staticflickr.com/22/223344_abc_n.jpg' };
        const ready = jest.spyOn(ListingFlickrStorage.prototype, 'ready').mockResolvedValue();
        const uploadRemote = jest.spyOn(ListingFlickrStorage.prototype, 'upload').mockResolvedValue({ photoId: '223344', ...sources });
        const readRemote = jest.spyOn(ListingFlickrStorage.prototype, 'read').mockResolvedValue(await sharp(jpeg).jpeg().toBuffer());
        try {
            const photo = (await upload()).body;
            const draft = await image(photo.id, 'thumbnail', seller); expect(draft.status).toBe(200);
            expect(draft.headers['cache-control']).toBe('private, no-store');
            expect((await request(server).post('/api/listings').set('Authorization', 'Bearer ' + token(seller)).send(listingBody(photo.id))).status).toBe(201);
            const shown = await image(photo.id, 'thumbnail'); expect(shown.status).toBe(200);
            expect(shown.headers['content-type']).toBe('image/jpeg'); expect(shown.headers['cache-control']).toBe('private, max-age=600');
            expect(readRemote).toHaveBeenLastCalledWith(sources.thumbnailSource, '223344'); expect(shown.headers.etag).toBeTruthy();
            const again = await image(photo.id, 'thumbnail').set('If-None-Match', shown.headers.etag);
            expect(again.status).toBe(304); expect(again.headers['cache-control']).toBe('private, max-age=600'); expect(again.text || '').toBe('');
            const full = await image(photo.id); expect(full.status).toBe(200); expect(full.headers['cache-control']).toBe('private, no-store');
            expect(readRemote).toHaveBeenLastCalledWith(sources.imageSource, '223344');
        } finally {
            ready.mockRestore(); uploadRemote.mockRestore(); readRemote.mockRestore();
            if (savedProvider === undefined) delete process.env.LISTING_MEDIA_STORAGE_PROVIDER; else process.env.LISTING_MEDIA_STORAGE_PROVIDER = savedProvider;
            if (savedPilotUserId === undefined) delete process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID; else process.env.LISTING_MEDIA_FLICKR_PILOT_USER_ID = savedPilotUserId;
        }
    });
    it('returns generic404 for missing/invalid variants, missing files and traversal attempts', async () => {
        expect((await image(randomUUID())).status).toBe(404); expect((await image('invalid')).status).toBe(404);
        const photo = (await upload()).body; expect((await image(photo.id, 'original', seller)).status).toBe(404);
        await fs.unlink(path.join(root, photo.id, 'image.webp')); expect((await image(photo.id, 'image', seller)).status).toBe(404);
    });
    it('disables production uploads without durable storage instead of losing files on deployment', async () => {
        const mount = process.env.RAILWAY_VOLUME_MOUNT_PATH; delete process.env.RAILWAY_VOLUME_MOUNT_PATH; process.env.NODE_ENV = 'production';
        try { const r = await upload(); expect(r.status).toBe(503); expect(r.body.errorCode).toBe('PHOTO_STORAGE_UNAVAILABLE'); }
        finally { process.env.NODE_ENV = 'test'; if (mount !== undefined) process.env.RAILWAY_VOLUME_MOUNT_PATH = mount; }
        expect(await prisma.listingMedia.count({ where: { ownerUserId: seller } })).toBe(0);
    });
});
