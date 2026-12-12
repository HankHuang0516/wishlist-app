import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { sendEmail } from '../lib/emailService';
import { queuePush } from '../lib/pushOutbox';
import { giftTypes } from '../lib/discoveryCatalog';
import notificationRoutes from '../routes/notificationRoutes';

// This contract starts with synthetic verified claims. No credential is created or sent.
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: { user?: { id: number } }, _res: unknown, next: () => void) => {
    req.user = { id: 71 };
    next();
  },
}));
jest.mock('../lib/jwtConfig', () => ({
  ...jest.requireActual('../lib/jwtConfig'),
  decodeUserSessionJwt: jest.fn(() => ({ id: 71, authVersion: 2 })),
  userSessionExpiresAt: jest.fn(() => new Date('2099-01-01T00:00:00Z')),
}));
jest.mock('../lib/emailService', () => ({ sendEmail: jest.fn() }));
jest.mock('../lib/pushOutbox', () => ({ ...jest.requireActual('../lib/pushOutbox'), queuePush: jest.fn() }));
jest.mock('../lib/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(), $executeRaw: jest.fn(), $queryRaw: jest.fn(),
    user: { findUnique: jest.fn() }, pushDevice: { count: jest.fn() },
    giftWatch: { findUnique: jest.fn(), upsert: jest.fn() },
    notificationPreference: { findUnique: jest.fn(), upsert: jest.fn() },
    notificationPreferenceOperation: { findUnique: jest.fn(), create: jest.fn() },
  },
}));

const app = express();
app.use('/api/notifications', notificationRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const defaultView = { chat: true, meetup: true, sourceReply: true, preview: false, version: 0 };
const savedView = { ...defaultView, chat: false, version: 3 };
const actionId = '123e4567-e89b-42d3-a456-426614174000';
const updatedAt = new Date('2026-12-12T00:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(async (run: (tx: typeof prisma) => Promise<unknown>) => run(prisma));
  db.$executeRaw.mockResolvedValue(0);
  db.$queryRaw.mockResolvedValue([{ id: 71 }]);
  db.user.findUnique.mockResolvedValue({ authVersion: 2, apiKey: null } as never);
});
afterEach(() => {
  expect(db.notificationPreference.upsert).not.toHaveBeenCalled();
  expect(db.notificationPreferenceOperation.create).not.toHaveBeenCalled();
  expect(db.giftWatch.upsert).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
  expect(queuePush).not.toHaveBeenCalled();
});

it('returns saved and default notification preferences and rejects unsupported query parameters', async () => {
  db.notificationPreference.findUnique.mockResolvedValueOnce(savedView as never).mockResolvedValueOnce(null);
  const saved = await http.get('/api/notifications/preferences');
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual(savedView);
  expect(saved.headers['cache-control']).toBe('private, no-store');
  const fresh = await http.get('/api/notifications/preferences');
  expect(fresh.status).toBe(200);
  expect(fresh.body).toEqual(defaultView);
  const invalid = await http.get('/api/notifications/preferences?v=2');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ errorCode: 'NOTIFICATION_INPUT_REJECTED' });
  expect(db.$transaction).toHaveBeenCalledTimes(2);
  expect(db.notificationPreference.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 71 } }));
});

it('separates an earlier preference receipt from current state and rejects an invalid action ID', async () => {
  const receipt = { clientActionId: actionId, requestHash: 'a'.repeat(64), state: 'APPLIED', appliedVersion: 2, createdAt: updatedAt };
  db.notificationPreferenceOperation.findUnique.mockResolvedValueOnce(receipt as never);
  db.notificationPreference.findUnique.mockResolvedValueOnce(savedView as never);
  const ok = await http.get('/api/notifications/preference-operations/' + actionId);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ receipt: { ...receipt, createdAt: updatedAt.toISOString() }, current: savedView });
  expect(db.notificationPreferenceOperation.findUnique).toHaveBeenCalledWith({ where: { userId_clientActionId: { userId: 71, clientActionId: actionId } } });
  const invalid = await http.get('/api/notifications/preference-operations/invalid');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ errorCode: 'NOTIFICATION_INPUT_REJECTED' });
  expect(db.notificationPreferenceOperation.findUnique).toHaveBeenCalledTimes(1);
  expect(db.notificationPreference.findUnique).toHaveBeenCalledTimes(1);
});

it('returns exactly the modern gift-watch fields and rejects unsupported versions', async () => {
  const type = giftTypes[0];
  db.giftWatch.findUnique.mockResolvedValueOnce({ types: [type, 'retired-test-type'], email: true, autoAsk: false, updatedAt } as never);
  db.user.findUnique.mockResolvedValueOnce({ authVersion: 2, apiKey: null } as never)
    .mockResolvedValueOnce({ email: 'qa@example.invalid', isEmailVerified: false } as never);
  db.pushDevice.count.mockResolvedValueOnce(2);
  const ok = await http.get('/api/notifications/gift-watch?v=2');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ types: [type], email: true, emailAvailable: false, pushDevices: 2, updatedAt: updatedAt.toISOString(), autoAsk: false });
  expect(db.pushDevice.count).toHaveBeenCalledWith({ where: expect.objectContaining({ userId: 71 }) });
  const invalid = await http.get('/api/notifications/gift-watch?v=3');
  expect(invalid.status).toBe(400);
  expect(invalid.body).toEqual({ errorCode: 'NOTIFICATION_INPUT_REJECTED' });
  expect(db.$transaction).toHaveBeenCalledTimes(1);
});
