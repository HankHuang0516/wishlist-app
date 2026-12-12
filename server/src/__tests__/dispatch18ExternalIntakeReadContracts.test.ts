import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { createExternalIntakeRoutes } from '../routes/externalIntakeRoutes';

// Synthetic administrator admission; no credentials or external service.
jest.mock('../middleware/marketplaceAdmin', () => ({
  marketplaceAdmin: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    externalListingSource: { findMany: jest.fn(), findUnique: jest.fn() },
    externalIntakeBatch: { findUnique: jest.fn(), findMany: jest.fn() },
    externalListingCandidate: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    externalCandidateReviewEvent: { findMany: jest.fn() },
  },
}));
const app = express();
app.use('/api/external-intake', createExternalIntakeRoutes());
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const id = '123e4567-e89b-42d3-a456-426614174000';
const otherId = '123e4567-e89b-42d3-a456-426614174001';
const cursor = '123e4567-e89b-42d3-a456-426614174002';
const root = '/api/external-intake';
const source = { id, name: '合成來源' };
beforeEach(() => jest.resetAllMocks());

it('lists synthetic sources with a bounded page and distinguishes an unavailable read', async () => {
  db.externalListingSource.findMany.mockResolvedValueOnce([source] as never).mockRejectedValueOnce(Error('synthetic outage'));
  const ok = await http.get(root + '/sources');
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ items: [source] });
  expect(db.externalListingSource.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: 'desc' }, take: 100 });
  const failed = await http.get(root + '/sources');
  expect(failed.status).toBe(503);
  expect(failed.body.errorCode).toBe('EXTERNAL_INTAKE_UNAVAILABLE');
});

it('returns the selected synthetic source and a missing-source response', async () => {
  db.externalListingSource.findUnique.mockResolvedValueOnce(source as never).mockResolvedValueOnce(null);
  const ok = await http.get(root + '/sources/' + id);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(source);
  expect(db.externalListingSource.findUnique).toHaveBeenCalledWith({ where: { id } });
  const missing = await http.get(root + '/sources/' + id);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '來源不存在' });
});

it('lists one source’s intake batches and rejects a cursor from another source', async () => {
  const batch = { id: cursor, sourceId: id };
  db.externalListingSource.findUnique.mockResolvedValue(source as never);
  db.externalIntakeBatch.findMany.mockResolvedValueOnce([batch] as never);
  db.externalIntakeBatch.findUnique.mockResolvedValueOnce({ sourceId: otherId } as never);
  const url = root + '/sources/' + id + '/intake-batches';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [batch], nextCursor: null });
  expect(db.externalIntakeBatch.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { sourceId: id }, take: 26 }));
  const invalid = await http.get(url).query({ cursor });
  expect(invalid.status).toBe(400);
  expect(invalid.body).toMatchObject({ errorCode: 'EXTERNAL_INTAKE_INPUT', field: 'cursor' });
  expect(db.externalIntakeBatch.findMany).toHaveBeenCalledTimes(1);
});

it('keeps a candidate page in the same source and review state when validating its cursor', async () => {
  const item = { id: otherId, sourceId: id, status: 'PENDING_REVIEW' };
  db.externalListingCandidate.findMany.mockResolvedValueOnce([item, { ...item, id: cursor }] as never);
  db.externalListingCandidate.findFirst.mockResolvedValueOnce(null);
  const ok = await http.get(root + '/candidates').query({ sourceId: id, limit: 1 });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [item], nextCursor: otherId });
  const where = { sourceId: id, status: 'PENDING_REVIEW' };
  expect(db.externalListingCandidate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where, take: 2 }));
  const invalid = await http.get(root + '/candidates').query({ sourceId: id, limit: 1, cursor });
  expect(invalid.status).toBe(400);
  expect(invalid.body).toMatchObject({ field: 'cursor', errorCode: 'EXTERNAL_INTAKE_INPUT' });
  expect(db.externalListingCandidate.findFirst).toHaveBeenCalledWith({ where: { ...where, id: cursor }, select: { id: true } });
  expect(db.externalListingCandidate.findMany).toHaveBeenCalledTimes(1);
});

it('returns a synthetic review history and does not list events when the candidate is missing', async () => {
  const event = { id: cursor, candidateId: id, reason: '合成審核' };
  db.externalListingCandidate.findUnique.mockResolvedValueOnce({ id } as never).mockResolvedValueOnce(null);
  db.externalCandidateReviewEvent.findMany.mockResolvedValueOnce([event] as never);
  const url = root + '/candidates/' + id + '/reviews';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [event] });
  expect(db.externalCandidateReviewEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { candidateId: id }, take: 100 }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '候選商品不存在' });
  expect(db.externalCandidateReviewEvent.findMany).toHaveBeenCalledTimes(1);
});
