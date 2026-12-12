import express from 'express';
import sharp from 'sharp';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { sendEmail } from '../lib/emailService';
import chatRoutes from '../routes/chatRoutes';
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
    message: { findFirst: jest.fn(), create: jest.fn() },
    submissionReceipt: { findUnique: jest.fn(), create: jest.fn() },
    feedback: { findUnique: jest.fn(), create: jest.fn() },
  },
}));
const app = express();
app.use('/api/chat', chatRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const conversationId = '123e4567-e89b-42d3-a456-426614174000';
const messageId = '123e4567-e89b-42d3-a456-426614174001';
const clientReportId = '123e4567-e89b-42d3-a456-426614174002';
const root = '/api/chat/conversations/' + conversationId;
beforeEach(() => jest.resetAllMocks());
afterEach(() => {
  expect(db.message.create).not.toHaveBeenCalled();
  expect(db.submissionReceipt.create).not.toHaveBeenCalled();
  expect(db.feedback.create).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
});

it('returns generated WebP bytes for the scoped message and 404 when no photo is available', async () => {
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#227799' } }).webp().toBuffer();
  db.message.findFirst.mockResolvedValueOnce({ photoBytes: bytes } as never).mockResolvedValueOnce(null);
  const url = root + '/messages/' + messageId + '/photo';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['content-type']).toMatch(/^image\/webp/);
  expect(ok.headers['x-content-type-options']).toBe('nosniff');
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual(bytes);
  expect(db.message.findFirst).toHaveBeenCalledWith({ where: { id: messageId, conversationId, conversation: { participants: { some: { userId: 71 } } } }, select: { photoBytes: true } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '照片不存在或無權限' });
});

it('returns a synthetic report receipt without the report body and stops when the receipt is missing', async () => {
  db.submissionReceipt.findUnique.mockResolvedValueOnce({ id: 'qa-report-receipt', clientSubmissionId: clientReportId, kind: 'FEEDBACK', recordId: '31' } as never).mockResolvedValueOnce(null);
  db.feedback.findUnique.mockResolvedValueOnce({ userId: 71, content: JSON.stringify({ kind: 'UGC_CHAT_REPORT', conversationId, details: '合成檢舉' }) } as never);
  const url = root + '/reports/' + clientReportId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ received: true, clientReportId, conversationId, receiptId: 'qa-report-receipt' });
  expect(db.feedback.findUnique).toHaveBeenCalledWith({ where: { id: 31 }, select: { userId: true, content: true } });
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ errorCode: 'CHAT_REPORT_UNCONFIRMED' });
  expect(db.feedback.findUnique).toHaveBeenCalledTimes(1);
});
