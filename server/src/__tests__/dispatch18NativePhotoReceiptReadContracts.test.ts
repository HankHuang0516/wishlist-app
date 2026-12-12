import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import nativeWishRoutes from '../routes/nativeWishRoutes';
jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => { req.user = { id: 71 }; next(); },
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true, default: {
    $transaction: jest.fn(), wishPhotoRemovalReceipt: { findUnique: jest.fn(), create: jest.fn() },
    mediaErasureTask: { count: jest.fn(), create: jest.fn() }, listingMedia: { delete: jest.fn() },
  },
}));
const app = express();
app.use('/api/native-wishes', nativeWishRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);

it('reads a synthetic photo removal receipt without deleting anything or creating a cleanup task', async () => {
  const clientUploadId = '123e4567-e89b-42d3-a456-426614174000';
  const mediaId = '123e4567-e89b-42d3-a456-426614174001';
  const removedAt = '2026-12-12T00:00:00.000Z';
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  db.wishPhotoRemovalReceipt.findUnique.mockResolvedValueOnce({ clientUploadId, mediaId, removedAt: new Date(removedAt) } as never).mockResolvedValueOnce(null);
  db.mediaErasureTask.count.mockResolvedValueOnce(1);
  const url = '/api/native-wishes/photo-removals/' + clientUploadId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ clientUploadId, mediaId, removed: true, removedAt, cleanupPending: true });
  expect(db.wishPhotoRemovalReceipt.findUnique).toHaveBeenCalledWith({ where: { userId_clientUploadId: { userId: 71, clientUploadId } } });
  expect(db.mediaErasureTask.count).toHaveBeenCalledWith({ where: { mediaId } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('WISH_PHOTO_REMOVAL_REJECTED');
  expect(db.mediaErasureTask.count).toHaveBeenCalledTimes(1);
  expect(db.mediaErasureTask.create).not.toHaveBeenCalled();
  expect(db.wishPhotoRemovalReceipt.create).not.toHaveBeenCalled();
  expect(db.listingMedia.delete).not.toHaveBeenCalled();
});
