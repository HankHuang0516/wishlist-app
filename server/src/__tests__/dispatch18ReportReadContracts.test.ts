import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { sendEmail } from '../lib/emailService';
import prisma from '../lib/prisma';
import listingReportRoutes from '../routes/listingReportRoutes';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/emailService', () => ({ sendEmail: jest.fn() }));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    listingReport: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
    listingReportOperation: { findUnique: jest.fn() },
  },
}));

const app = express();
app.use('/api/listing-reports', listingReportRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const id = '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const actionId = '5bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const cursor = '5ccccccc-cccc-4ccc-8ccc-cccccccccccc';
const createdAt = new Date('2026-11-01T00:00:00Z');
const fixture = {
  id, clientReportId: actionId, listingId: '5ddddddd-dddd-4ddd-8ddd-dddddddddddd',
  reason: 'OTHER', details: '合成檢舉紀錄', status: 'OPEN', version: 1, createdAt, updatedAt: createdAt,
};
const serialized = { ...fixture, createdAt: createdAt.toISOString(), updatedAt: createdAt.toISOString() };

beforeEach(() => { jest.resetAllMocks(); });
afterEach(() => expect(sendEmail).not.toHaveBeenCalled());

it('my listing reports returns a bounded synthetic page and handles an absent cursor', async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({ ...fixture, id: '5aaaaaaa-aaaa-4aaa-8aaa-' + String(i+1).padStart(12,'0') }));
  db.listingReport.findMany.mockResolvedValueOnce(rows as never);
  db.listingReport.findFirst.mockResolvedValueOnce(null);
  const ok = await http.get('/api/listing-reports/mine?status=OPEN');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: rows.slice(0,25).map(row => ({ ...serialized, id: row.id })), nextCursor: rows[24].id });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.listingReport.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { reporterUserId: 71, status: 'OPEN' }, take: 26,
  }));
  const missing = await http.get('/api/listing-reports/mine?status=OPEN&cursor=' + cursor);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('MODERATION_NOT_FOUND');
  expect(db.listingReport.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: cursor, reporterUserId: 71, status: 'OPEN' },
  }));
  expect(db.listingReport.findMany).toHaveBeenCalledTimes(1);
});

it('my report receipt reads the synthetic report and handles an absent receipt', async () => {
  db.listingReport.findUnique.mockResolvedValueOnce(fixture as never).mockResolvedValueOnce(null);
  const url = '/api/listing-reports/receipts/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ report: serialized });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.listingReport.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { reporterUserId_clientReportId: { reporterUserId: 71, clientReportId: actionId } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('MODERATION_NOT_FOUND');
  expect(db.listingReport.findUnique).toHaveBeenCalledTimes(2);
});

it('my report operation distinguishes a known abandoned operation from no operation', async () => {
  const operation = { clientReportId: actionId, requestHash: '0'.repeat(64), state: 'ABANDONED', createdAt };
  db.listingReportOperation.findUnique.mockResolvedValueOnce({ ...operation, report: null } as never).mockResolvedValueOnce(null);
  const url = '/api/listing-reports/operations/' + actionId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ operation: { ...operation, createdAt: createdAt.toISOString() }, report: null });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.listingReportOperation.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { reporterUserId_clientReportId: { reporterUserId: 71, clientReportId: actionId } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('MODERATION_NOT_FOUND');
  expect(db.listingReportOperation.findUnique).toHaveBeenCalledTimes(2);
});
