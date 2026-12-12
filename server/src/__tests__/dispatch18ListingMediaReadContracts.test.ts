import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import listingMediaRoutes from '../routes/listingMediaRoutes';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/listingCreation', () => ({
  ...jest.requireActual('../lib/listingCreation'),
  listingCreationGate: jest.fn(),
}));
// None of these routes needs image bytes, an upload, or an upstream storage provider.
jest.mock('../lib/listingFlickrStorage', () => ({ ListingFlickrStorage: jest.fn() }));
jest.mock('../lib/listingMediaStorage', () => ({ ListingMediaStorage: jest.fn() }));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    listingMedia: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
    photoUploadReceipt: { findUnique: jest.fn() },
    sellerDraftReceipt: { findUnique: jest.fn() },
    photoRemovalReceipt: { findUnique: jest.fn() },
    mediaErasureTask: { count: jest.fn() },
  },
}));

const app = express();
app.use('/api/listing-media', listingMediaRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const id = '123e4567-e89b-42d3-a456-426614174000';
const mediaId = '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const media = { id: mediaId, ownerUserId: 71, capturePurpose: 'BATCH_ITEM', listingId: null, wishItemId: null };
const createdAt = new Date('2026-12-01T00:00:00Z');

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (action: (tx: typeof prisma) => Promise<unknown>) => action(prisma));
});

it('upload lookup returns the synthetic owner’s metadata and reports an absent upload', async () => {
  db.listingMedia.findUnique.mockResolvedValueOnce(media as never).mockResolvedValueOnce(null);
  const url = '/api/listing-media/by-upload-id/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(media);
  expect(db.listingMedia.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { ownerUserId_clientUploadId: { ownerUserId: 71, clientUploadId: id } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '照片不存在' });
  expect(db.listingMedia.findUnique).toHaveBeenCalledTimes(2);
});

it('unused photos returns a synthetic batch page and rejects an invalid purpose', async () => {
  const saved = { ...media, aiDraftStatus: 'FAILED', aiDraft: { title: '未完成的合成結果' } };
  db.listingMedia.findMany.mockResolvedValueOnce([saved] as never);
  const ok = await http.get('/api/listing-media/unused?purpose=BATCH_ITEM');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [{ ...saved, aiDraft: null }], nextCursor: null });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.listingMedia.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { ownerUserId: 71, listingId: null, wishItemId: null, capturePurpose: 'BATCH_ITEM' }, take: 31,
  }));
  const invalid = await http.get('/api/listing-media/unused?purpose=UNKNOWN');
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('INVALID_MEDIA_PURPOSE');
  expect(db.listingMedia.findMany).toHaveBeenCalledTimes(1);
});

it('completed recognition draft is returned as metadata and not found when absent', async () => {
  const draft = { title: '合成測試照片草稿' };
  db.listingMedia.findFirst.mockResolvedValueOnce({
    id: mediaId, aiDraftStatus: 'COMPLETED', aiDraft: draft, aiDraftUpdatedAt: createdAt, aiDraftAttempts: 1,
  } as never).mockResolvedValueOnce(null);
  const url = '/api/listing-media/' + mediaId + '/ai-draft';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ mediaId, status: 'COMPLETED', draft, updatedAt: createdAt.toISOString(), retryLimitReached: false });
  expect(db.listingMedia.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: mediaId, ownerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '照片不存在' });
  expect(db.listingMedia.findFirst).toHaveBeenCalledTimes(2);
});

it('upload receipt reads the known synthetic operation and distinguishes no receipt', async () => {
  const receipt = { clientUploadId: id, mediaId, requestHash: '0'.repeat(64), state: 'STORED', createdAt };
  db.photoUploadReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  db.listingMedia.findFirst.mockResolvedValueOnce(media as never);
  const url = '/api/listing-media/upload-receipts/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: createdAt.toISOString() }, media });
  expect(db.photoUploadReceipt.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId_clientUploadId: { userId: 71, clientUploadId: id } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('PHOTO_UPLOAD_RECEIPT_NOT_FOUND');
  expect(db.listingMedia.findFirst).toHaveBeenCalledTimes(1);
});

it('seller draft receipt reads the synthetic edit and distinguishes no receipt', async () => {
  const receipt = { clientActionId: id, mediaId, requestHash: '0'.repeat(64), state: 'APPLIED', createdAt };
  db.sellerDraftReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  db.listingMedia.findFirst.mockResolvedValueOnce(media as never);
  const url = '/api/listing-media/seller-draft-operations/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: createdAt.toISOString() }, media });
  expect(db.listingMedia.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: mediaId, ownerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('SELLER_DRAFT_RECEIPT_NOT_FOUND');
  expect(db.listingMedia.findFirst).toHaveBeenCalledTimes(1);
});

it('photo removal receipt reports pending synthetic cleanup and distinguishes an absent receipt', async () => {
  const receipt = { clientActionId: id, mediaId, expectedVersion: 1, requestHash: '0'.repeat(64), state: 'REMOVED', createdAt };
  db.photoRemovalReceipt.findUnique.mockResolvedValueOnce({ ...receipt, removedIds: [mediaId] } as never).mockResolvedValueOnce(null);
  db.listingMedia.findFirst.mockResolvedValueOnce(null);
  db.mediaErasureTask.count.mockResolvedValueOnce(1);
  const url = '/api/listing-media/photo-removals/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: createdAt.toISOString() }, media: null, cleanupPending: true });
  expect(db.mediaErasureTask.count).toHaveBeenCalledWith({ where: { mediaId: { in: [mediaId] } } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('PHOTO_REMOVAL_NOT_FOUND');
  expect(db.mediaErasureTask.count).toHaveBeenCalledTimes(1);
});
