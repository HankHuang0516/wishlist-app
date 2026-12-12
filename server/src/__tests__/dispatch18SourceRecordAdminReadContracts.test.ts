import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { createSourceLeadAdmin } from '../routes/sourceLeadRoutes';

jest.mock('../middleware/marketplaceAdmin', () => ({
  // Handler contract only. The actual administrator authentication is not exercised.
  marketplaceAdmin: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    externalSourceLead: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn() },
    sourceLeadRecordEvent: { findMany: jest.fn(), findFirst: jest.fn() },
  },
}));
const app = express();
app.use('/api/source-lead-admin', createSourceLeadAdmin());
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const id = '123e4567-e89b-42d3-a456-426614174000';
const op = '123e4567-e89b-42d3-a456-426614174001';
const cursor = '123e4567-e89b-42d3-a456-426614174002';
const root = '/api/source-lead-admin/records';
const row = { id, archiveItemId: 'qa-record', recordRevision: 2, recordOrigin: 'DB_MASTER', title: '合成來源紀錄',
  canonicalUrl: 'https://example.invalid/qa', status: 'PRIVATE_PENDING', sourceClaimState: 'UNKNOWN', pendingFacts: null, pendingHash: null,
  updatedAt: new Date('2026-12-12T00:00:00Z') };
beforeEach(() => jest.resetAllMocks());

it('lists synthetic draft records and rejects a bad page size before reading', async () => {
  db.externalSourceLead.findMany.mockResolvedValueOnce([row] as never);
  const ok = await http.get(root).query({ status: 'PRIVATE_PENDING', limit: 1 });
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toMatchObject({ items: [{ id, status: 'PRIVATE_PENDING', qualifiedSupply: false, checkoutEnabled: false }], nextCursor: null });
  expect(db.externalSourceLead.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'PRIVATE_PENDING' }, take: 2 }));
  const invalid = await http.get(root).query({ limit: 0 });
  expect(invalid.status).toBe(409);
  expect(invalid.body).toEqual({ errorCode: 'INVALID_RECORD_QUERY' });
  expect(db.externalSourceLead.findMany).toHaveBeenCalledTimes(1);
});

it('returns an existing operation receipt and distinguishes unknown without scheduling another operation', async () => {
  const result = { id, revision: 2, status: 'PRIVATE_PENDING' };
  db.sourceLeadRecordEvent.findMany.mockResolvedValueOnce([{ operationId: op, action: 'SAVE', afterSnapshot: { result } }] as never).mockResolvedValueOnce([]);
  const url = root + '/operations/' + op;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ state: 'RECORDED', action: 'SAVE', results: [result], automaticRetry: false });
  expect(db.sourceLeadRecordEvent.findMany).toHaveBeenCalledWith({ where: { operationId: op }, orderBy: { leadId: 'asc' }, take: 21 });
  const unknown = await http.get(url);
  expect(unknown.status).toBe(404);
  expect(unknown.body).toEqual({ state: 'UNKNOWN', automaticRetry: false });
});

it('reports a draft with no pending evidence as not ready and returns 404 for a missing record', async () => {
  db.externalSourceLead.findUnique.mockResolvedValueOnce(row as never).mockResolvedValueOnce(null);
  const url = root + '/' + id + '/validation';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ id, dataReady: false, publicSnapshotCurrentlyValid: false, autoReferenceReady: false,
    autoReferenceIssue: 'NO_PENDING_FACTS', reviewApproved: false, publishAllowed: false, qualifiedSupply: false });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
});

it('reads the current draft revision and returns 404 for a missing record', async () => {
  db.externalSourceLead.findUnique.mockResolvedValueOnce(row as never).mockResolvedValueOnce(null);
  const url = root + '/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ id, recordRevision: 2, title: row.title, stateHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    stockStatus: 'UNKNOWN', checkoutEnabled: false });
  expect(db.externalSourceLead.findUnique).toHaveBeenCalledWith({ where: { id } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
});

it('reads paginated history and rejects a cursor outside the selected record', async () => {
  const event = { id: cursor, leadId: id, action: 'SAVE' };
  db.sourceLeadRecordEvent.findMany.mockResolvedValueOnce([event] as never);
  db.sourceLeadRecordEvent.findFirst.mockResolvedValueOnce(null);
  const url = root + '/' + id + '/history';
  const ok = await http.get(url).query({ limit: 1 });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [event], nextCursor: null });
  expect(db.sourceLeadRecordEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { leadId: id }, take: 2 }));
  const invalid = await http.get(url).query({ cursor });
  expect(invalid.status).toBe(409);
  expect(invalid.body).toEqual({ errorCode: 'HISTORY_CURSOR_INVALID' });
  expect(db.sourceLeadRecordEvent.findFirst).toHaveBeenCalledWith({ where: { id: cursor, leadId: id } });
  expect(db.sourceLeadRecordEvent.findMany).toHaveBeenCalledTimes(1);
});

it('exports only a synthetic backup snapshot and rejects an unsupported format before reading', async () => {
  db.externalSourceLead.findUnique.mockResolvedValueOnce(row as never);
  const url = root + '/' + id + '/export';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['content-disposition']).toBe('attachment; filename="source-record-' + id + '.json"');
  expect(ok.body).toMatchObject({ schemaVersion: 1, record: { id, recordRevision: 2 }, backupOnly: true,
    authoritativeStore: 'DATABASE', historyUrl: root + '/' + id + '/history' });
  const invalid = await http.get(url).query({ format: 'xml' });
  expect(invalid.status).toBe(409);
  expect(invalid.body).toEqual({ errorCode: 'INVALID_EXPORT_QUERY' });
  expect(db.externalSourceLead.findUnique).toHaveBeenCalledTimes(1);
});
