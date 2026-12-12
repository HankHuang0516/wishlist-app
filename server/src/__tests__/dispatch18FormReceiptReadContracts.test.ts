import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { sendEmail } from '../lib/emailService';
import prisma from '../lib/prisma';
import feedbackRoutes from '../routes/feedbackRoutes';
import partnerRoutes from '../routes/partnerInquiryRoutes';
import submissionRoutes from '../routes/submissionRoutes';

jest.mock('../lib/emailService', () => ({ sendEmail: jest.fn() }));
jest.mock('../middleware/auth', () => ({
  optionalAuthenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
// Operator routes are exercised after admission in this local harness. No key function is evaluated.
jest.mock('../middleware/marketplaceAdmin', () => ({
  marketplaceAdmin: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    submissionReceipt: { findUnique: jest.fn(), findMany: jest.fn() },
    partnerInquiry: { findUnique: jest.fn(), findMany: jest.fn() },
    feedback: { findUnique: jest.fn() },
  },
}));

const app = express();
app.use('/api/partner-inquiries', partnerRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/submissions', submissionRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const correlationId = '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const receiptId = '5bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const inquiryId = '5ccccccc-cccc-4ccc-8ccc-cccccccccccc';
const digest = '0'.repeat(64);
const partnerReceipt = {
  id: receiptId, clientSubmissionId: correlationId, requestHash: digest,
  recordId: inquiryId, kind: 'PARTNER', notificationStatus: 'PENDING',
};
const feedbackReceipt = { ...partnerReceipt, recordId: '32', kind: 'FEEDBACK' };
const envelope = {
  received: true, inquiryId: receiptId, clientSubmissionId: correlationId,
  requestHash: digest, notificationStatus: 'PENDING',
};

beforeEach(() => jest.resetAllMocks());
afterEach(() => expect(sendEmail).not.toHaveBeenCalled());

it('partner receipt returns only the synthetic acknowledgement and distinguishes an absent receipt', async () => {
  db.submissionReceipt.findUnique.mockResolvedValueOnce(partnerReceipt as never).mockResolvedValueOnce(null);
  db.partnerInquiry.findUnique.mockResolvedValueOnce({ id: inquiryId } as never);
  const url = '/api/partner-inquiries/submissions/' + correlationId;
  const ok = await http.get(url).set('X-Submission-Hash', digest);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(envelope);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.partnerInquiry.findUnique).toHaveBeenCalledWith({ where: { id: inquiryId }, select: { id: true } });
  const missing = await http.get(url).set('X-Submission-Hash', digest);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ errorCode: 'SUBMISSION_UNCONFIRMED' });
  expect(db.partnerInquiry.findUnique).toHaveBeenCalledTimes(1);
});

it('guest feedback receipt returns only the synthetic acknowledgement and handles absent feedback', async () => {
  db.submissionReceipt.findUnique.mockResolvedValue(feedbackReceipt as never);
  db.feedback.findUnique.mockResolvedValueOnce({ userId: null } as never).mockResolvedValueOnce(null);
  const url = '/api/feedback/submissions/' + correlationId;
  const ok = await http.get(url).set('X-Submission-Hash', digest);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(envelope);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.feedback.findUnique).toHaveBeenCalledWith({ where: { id: 32 }, select: { userId: true } });
  const missing = await http.get(url).set('X-Submission-Hash', digest);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ errorCode: 'SUBMISSION_UNCONFIRMED' });
  expect(db.feedback.findUnique).toHaveBeenCalledTimes(2);
});

it('operator partner list returns the synthetic filtered records and rejects an unknown status', async () => {
  const record = { id: inquiryId, organization: '合成合作商家', status: 'NEW' };
  db.partnerInquiry.findMany.mockResolvedValueOnce([record] as never);
  const ok = await http.get('/api/partner-inquiries?status=NEW');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [record] });
  expect(db.partnerInquiry.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'NEW' }, take: 100 }));
  const invalid = await http.get('/api/partner-inquiries?status=UNKNOWN');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ error: '狀態不正確' });
  expect(db.partnerInquiry.findMany).toHaveBeenCalledTimes(1);
});

it('operator receipt list returns a synthetic page and rejects a malformed cursor before querying', async () => {
  db.submissionReceipt.findMany.mockResolvedValueOnce([partnerReceipt] as never);
  const ok = await http.get('/api/submissions?cursor=' + receiptId);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ items: [partnerReceipt], nextCursor: null });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.submissionReceipt.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 101, cursor: { id: receiptId }, skip: 1 }));
  const invalid = await http.get('/api/submissions?cursor=not-a-receipt');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ error: '分頁識別碼不正確' });
  expect(db.submissionReceipt.findMany).toHaveBeenCalledTimes(1);
});

it('operator receipt detail returns the related synthetic record and handles a missing receipt', async () => {
  const record = { id: inquiryId, organization: '合成合作商家' };
  db.submissionReceipt.findUnique.mockResolvedValueOnce(partnerReceipt as never).mockResolvedValueOnce(null);
  db.partnerInquiry.findUnique.mockResolvedValueOnce(record as never);
  const url = '/api/submissions/' + receiptId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: partnerReceipt, record });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(db.partnerInquiry.findUnique).toHaveBeenCalledWith({ where: { id: inquiryId } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '收件不存在' });
  expect(db.partnerInquiry.findUnique).toHaveBeenCalledTimes(1);
});
