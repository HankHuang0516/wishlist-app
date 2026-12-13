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

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (action: (tx: typeof prisma) => Promise<unknown>) => action(prisma));
});

it('returns error text and a structured code for a missing seller draft receipt', async () => {
  db.sellerDraftReceipt.findUnique.mockResolvedValueOnce(null);
  const result = await http.get('/api/listing-media/seller-draft-operations/' + id);
  expect(result.status).toBe(404);
  expect(result.headers['cache-control']).toBe('private, no-store');
  expect(result.headers['content-type']).toMatch(/^application\/json/);
  expect(result.body).toEqual({error: '私人草稿原操作仍需查核', errorCode: 'SELLER_DRAFT_RECEIPT_NOT_FOUND'});
  expect(db.sellerDraftReceipt.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: {userId_clientActionId: {userId: 71, clientActionId: id}},
  }));
  expect(db.listingMedia.findFirst).not.toHaveBeenCalled();
});
