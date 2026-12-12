import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { listingCreationGate } from '../lib/listingCreation';
import marketingRoutes from '../routes/marketingRoutes';

jest.mock('../middleware/auth', () => ({
  ...jest.requireActual('../middleware/auth'),
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/listingCreation', () => ({
  ...jest.requireActual('../lib/listingCreation'), listingCreationGate: jest.fn(),
}));
jest.mock('../lib/marketingGeneratorPause', () => ({
  ...jest.requireActual('../lib/marketingGeneratorPause'), expirePausedMarketingJobs: jest.fn(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    marketingJob: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    marketingRequestReceipt: { findUnique: jest.fn(), create: jest.fn() },
    marketingApprovalReceipt: { findUnique: jest.fn(), create: jest.fn() },
  },
}));

const app = express();
app.use('/api/marketing', marketingRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const sourceMediaId = '123e4567-e89b-42d3-a456-426614174000';
const jobId = '123e4567-e89b-42d3-a456-426614174001';
const actionId = '123e4567-e89b-42d3-a456-426614174002';
const date = '2026-12-12T00:00:00.000Z';
const requestHash = 'a'.repeat(64);

beforeEach(() => {
  jest.resetAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
});
afterEach(() => {
  expect(db.marketingJob.create).not.toHaveBeenCalled();
  expect(db.marketingJob.update).not.toHaveBeenCalled();
  expect(db.marketingRequestReceipt.create).not.toHaveBeenCalled();
  expect(db.marketingApprovalReceipt.create).not.toHaveBeenCalled();
});

it('returns the latest synthetic job for the source photo and rejects invalid photo IDs before reading', async () => {
  const job = { id: jobId, status: 'REVIEW' };
  db.marketingJob.findFirst.mockResolvedValueOnce(job as never);
  const ok = await http.get('/api/marketing/jobs').query({ sourceMediaId });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ job });
  expect(db.marketingJob.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerUserId: 71, sourceMediaId }, orderBy: { createdAt: 'desc' } }));
  const invalid = await http.get('/api/marketing/jobs').query({ sourceMediaId: 'invalid' });
  expect(invalid.status).toBe(400);
  expect(listingCreationGate).toHaveBeenCalledTimes(1);
  expect(db.marketingJob.findFirst).toHaveBeenCalledTimes(1);
});

it('returns synthetic review media and the standard not-found response for a missing job', async () => {
  const media = { id: sourceMediaId, marketingSlot: 1, marketingSelected: true, position: 0 };
  const job = { id: jobId, sourceMediaId, status: 'REVIEW', parentJobId: null, generatedMedia: [media] };
  db.marketingJob.findFirst.mockResolvedValueOnce(job as never).mockResolvedValueOnce(null);
  const url = '/api/marketing/jobs/' + jobId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ ...job, previousMedia: [], selectedMediaIds: [sourceMediaId], imageCount: 1 });
  expect(db.marketingJob.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: jobId, ownerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '行銷工作不存在' });
});

it('returns a request receipt with its job and does not read a job if no receipt exists', async () => {
  const receipt = { clientRequestId: actionId, sourceMediaId, requestHash, state: 'CREATED', jobId, createdAt: new Date(date) };
  const job = { id: jobId, status: 'REVIEW', sourceMediaId, listingId: null, parentJobId: null };
  db.marketingRequestReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  db.marketingJob.findFirst.mockResolvedValueOnce(job as never);
  const url = '/api/marketing/requests/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: date }, job });
  expect(db.marketingRequestReceipt.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_clientRequestId: { userId: 71, clientRequestId: actionId } } }));
  expect(db.marketingJob.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: jobId, ownerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('MARKETING_REQUEST_NOT_FOUND');
  expect(db.marketingJob.findFirst).toHaveBeenCalledTimes(1);
});

it('reads an approval receipt scoped to the synthetic account and reports when it is missing', async () => {
  const receipt = { clientActionId: actionId, sourceMediaId, jobId, requestHash, state: 'APPLIED', appliedVersion: 4, createdAt: new Date(date) };
  db.marketingApprovalReceipt.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  const url = '/api/marketing/approvals/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: date } });
  expect(db.marketingApprovalReceipt.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_clientActionId: { userId: 71, clientActionId: actionId } } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('APPROVAL_NOT_FOUND');
});
