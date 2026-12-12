import express from 'express';
import { Prisma } from '@prisma/client';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { sendEmail } from '../lib/emailService';
import { queuePush } from '../lib/pushOutbox';
import chatRoutes from '../routes/chatRoutes';

jest.mock('../middleware/auth', () => ({
  // Synthetic signed-in member; this does not test credential verification.
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/emailService', () => ({ sendEmail: jest.fn() }));
jest.mock('../lib/pushOutbox', () => ({ ...jest.requireActual('../lib/pushOutbox'), queuePush: jest.fn() }));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(), $executeRaw: jest.fn(),
    conversation: { findFirst: jest.fn() },
    meetupAppointment: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    meetupOperation: { findUnique: jest.fn(), create: jest.fn() },
  },
}));

const app = express();
app.use('/api/chat', chatRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const conversationId = '123e4567-e89b-42d3-a456-426614174000';
const clientActionId = '123e4567-e89b-42d3-a456-426614174001';
const listingId = '123e4567-e89b-42d3-a456-426614174002';
const path = '/api/chat/conversations/' + conversationId + '/meetup';
const room = { id: conversationId, listingId, buyerUserId: 71, sellerUserId: 72, archivedAt: null };
const appointment = { conversationId, version: 4, status: 'CONFIRMED', placeName: '合成公共場地', startsAt: '2026-12-20T03:00:00.000Z' };
const requestHash = 'a'.repeat(64);
const receipt = { conversationId, actorUserId: 71, clientActionId, action: 'PROPOSE', requestHash, resultingVersion: 3, abandoned: false };

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  db.conversation.findFirst.mockResolvedValue(room as never);
  db.meetupAppointment.findUnique.mockResolvedValue(appointment as never);
});
afterEach(() => {
  expect(db.meetupAppointment.create).not.toHaveBeenCalled();
  expect(db.meetupAppointment.update).not.toHaveBeenCalled();
  expect(db.meetupOperation.create).not.toHaveBeenCalled();
  expect(db.$executeRaw).not.toHaveBeenCalled();
  expect(queuePush).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
});

it('returns the synthetic appointment and stops reading when the room has been archived', async () => {
  const ok = await http.get(path);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  expect(ok.body).toEqual({ appointment });
  expect(db.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: conversationId, participants: { some: { userId: 71 } } },
  }));
  expect(db.meetupAppointment.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { conversationId } }));
  db.conversation.findFirst.mockResolvedValueOnce({ ...room, archivedAt: new Date('2026-12-12T00:00:00Z') } as never);
  const archived = await http.get(path);
  expect(archived.status).toBe(409);
  expect(archived.body).toMatchObject({ errorCode: 'MEETUP_ARCHIVED' });
  expect(archived.body).not.toHaveProperty('appointment');
  expect(db.meetupAppointment.findUnique).toHaveBeenCalledTimes(1);
});

it('reads the earlier meetup receipt with current terms and returns 404 when the receipt is missing', async () => {
  db.meetupOperation.findUnique.mockResolvedValueOnce(receipt as never).mockResolvedValueOnce(null);
  const url = path + '/operations/' + clientActionId;
  const ok = await http.get(url).query({ requestHash });
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ appointment, receipt, replayed: true });
  expect(db.meetupOperation.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { conversationId_actorUserId_clientActionId: { conversationId, actorUserId: 71, clientActionId } },
  }));
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000,
  });
  const missing = await http.get(url).query({ requestHash });
  expect(missing.status).toBe(404);
  expect(missing.body).toMatchObject({ errorCode: 'MEETUP_RECEIPT_NOT_FOUND' });
  expect(missing.body).not.toHaveProperty('appointment');
  expect(db.meetupAppointment.findUnique).toHaveBeenCalledTimes(1);
});
