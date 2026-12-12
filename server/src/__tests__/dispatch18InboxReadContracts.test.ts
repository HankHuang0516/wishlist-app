import express from 'express';
import { createLoopbackRequest } from './integration/loopbackHttp';
import prisma from '../lib/prisma';
import { sendEmail } from '../lib/emailService';
import chatRoutes from '../routes/chatRoutes';
import notificationRoutes from '../routes/notificationRoutes';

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
    $queryRaw: jest.fn(),
    conversation: { findMany: jest.fn(), findFirst: jest.fn() },
    message: { count: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    userBlock: { findMany: jest.fn() },
    sourceLeadInquiry: { findUnique: jest.fn(), findFirst: jest.fn() },
  },
}));

const app = express();
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
const http = createLoopbackRequest(app);
const db = jest.mocked(prisma);
const roomId = '123e4567-e89b-42d3-a456-426614174000';
const reviewId = '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const leadId = '5bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const clientMessageId = '5ccccccc-cccc-4ccc-8ccc-cccccccccccc';
const createdAt = new Date('2026-11-01T00:00:00Z');
const room = {
  id: roomId, listingId: null, listing: null, archivedAt: null,
  buyerUserId: 71, sellerUserId: 72, buyer: { id: 71, name: '合成買家' }, seller: { id: 72, name: '合成賣家' },
  participants: [{ userId: 71, role: 'BUYER', lastReadSequence: 2 }],
  lastMessageAt: createdAt, lastMessageSequence: 4, createdAt, messages: [{ text: '合成訊息' }],
};
const message = {
  id: '5ddddddd-dddd-4ddd-8ddd-dddddddddddd', conversationId: roomId, senderUserId: 71,
  clientMessageId, sequence: 4, text: '合成訊息', createdAt, photoHash: null,
  photoWidth: null, photoHeight: null, photoByteSize: null,
};

beforeEach(() => {
  jest.resetAllMocks();
  db.message.count.mockResolvedValue(2);
  db.userBlock.findMany.mockResolvedValue([]);
});

afterEach(() => expect(sendEmail).not.toHaveBeenCalled());

it('unread badge converts the stored count and distinguishes an unavailable count', async () => {
  (db.$queryRaw as jest.Mock).mockResolvedValueOnce([{ count: BigInt(3) }]).mockRejectedValueOnce(new Error('synthetic outage'));
  const ok = await http.get('/api/chat/unread');
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ unreadCount: 3 });
  expect(ok.headers['cache-control']).toBe('private, no-store');
  const outage = await http.get('/api/chat/unread');
  expect(outage.status).toBe(503);
  expect(outage.body).toEqual({ error: '無法確認未讀數量' });
  expect(db.$queryRaw).toHaveBeenCalledTimes(2);
});

it('inbox list reads the synthetic room and rejects an invalid page size before querying', async () => {
  db.conversation.findMany.mockResolvedValueOnce([room] as never);
  const ok = await http.get('/api/chat/conversations?limit=1');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [{ id: roomId, unreadCount: 2, lastMessageText: '合成訊息' }], nextCursor: null });
  expect(db.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { participants: { some: { userId: 71 } } }, take: 2 }));
  const invalid = await http.get('/api/chat/conversations?limit=0');
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('INVALID_CHAT_INPUT');
  expect(db.conversation.findMany).toHaveBeenCalledTimes(1);
});

it('conversation detail returns the synthetic room and its standard not-found response', async () => {
  db.conversation.findFirst.mockResolvedValueOnce(room as never).mockResolvedValueOnce(null);
  const url = '/api/chat/conversations/' + roomId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ id: roomId, unreadCount: 2, lastReadSequence: 2 });
  expect(db.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: roomId, participants: { some: { userId: 71 } } } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body.errorCode).toBe('CHAT_ACCESS_DENIED');
  expect(db.message.count).toHaveBeenCalledTimes(1);
});

it('message page returns synthetic text and one bounded cursor, and rejects conflicting directions', async () => {
  db.conversation.findFirst.mockResolvedValue(room as never);
  db.message.findMany.mockResolvedValueOnce([message, { ...message, sequence: 3 }] as never);
  const url = '/api/chat/conversations/' + roomId + '/messages';
  const ok = await http.get(url + '?beforeSequence=5&limit=1');
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ items: [{ sequence: 4, text: '合成訊息' }], nextBeforeSequence: 4, nextAfterSequence: null });
  expect(ok.body.items).toHaveLength(1);
  expect(db.message.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { conversationId: roomId, sequence: { lt: 5 } }, take: 2 }));
  const invalid = await http.get(url + '?beforeSequence=5&afterSequence=3');
  expect(invalid.status).toBe(400);
  expect(invalid.body.errorCode).toBe('INVALID_CHAT_INPUT');
  expect(db.message.findMany).toHaveBeenCalledTimes(1);
});

it('message receipt returns the known synthetic item and distinguishes a missing receipt', async () => {
  db.conversation.findFirst.mockResolvedValue(room as never);
  db.message.findUnique.mockResolvedValueOnce(message as never).mockResolvedValueOnce(null);
  const url = '/api/chat/conversations/' + roomId + '/messages/by-client-id/' + clientMessageId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({ clientMessageId, sequence: 4, text: '合成訊息' });
  expect(db.message.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { conversationId_senderUserId_clientMessageId: { conversationId: roomId, senderUserId: 71, clientMessageId } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(missing.body).toEqual({ error: '尚未找到已送出的訊息' });
  expect(db.message.findUnique).toHaveBeenCalledTimes(2);
});

it('notification source target resolves the synthetic inquiry and handles a missing target', async () => {
  const lead = { id: leadId, title: '合成來源商品', canonicalUrl: 'https://example.com/qa', county: null, district: null };
  db.sourceLeadInquiry.findUnique.mockResolvedValueOnce({ id: reviewId, lead } as never).mockResolvedValueOnce(null);
  const url = '/api/notifications/source-target/' + leadId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual({ inquiryId: reviewId, context: { ...lead, county: '', district: '', priceText: '售價待詢問' } });
  expect(db.sourceLeadInquiry.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { leadId_buyerUserId: { leadId, buyerUserId: 71 } },
  }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(db.sourceLeadInquiry.findUnique).toHaveBeenCalledTimes(2);
});

it('notification source read state returns synthetic counters and handles a missing inquiry', async () => {
  const state = { id: reviewId, replySequence: 4, lastReadReplySequence: 2 };
  db.sourceLeadInquiry.findFirst.mockResolvedValueOnce(state as never).mockResolvedValueOnce(null);
  const url = '/api/notifications/source-read/' + reviewId;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.body).toEqual(state);
  expect(db.sourceLeadInquiry.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: reviewId, buyerUserId: 71 } }));
  const missing = await http.get(url);
  expect(missing.status).toBe(404);
  expect(db.sourceLeadInquiry.findFirst).toHaveBeenCalledTimes(2);
});

it.each([
  ['conversation detail', '/api/chat/conversations/' + roomId],
  ['message page', '/api/chat/conversations/' + roomId + '/messages?beforeSequence=5&limit=1'],
])('non-member receives a content-free 404 for %s and lookup is scoped to the current viewer', async (_view, url) => {
  const otherRoom = {
    ...room,
    buyerUserId: 72, sellerUserId: 73,
    buyer: { id: 72, name: '合成買家' }, seller: { id: 73, name: '合成賣家' },
    participants: [
      { userId: 72, role: 'BUYER', lastReadSequence: 2 },
      { userId: 73, role: 'SELLER', lastReadSequence: 1 },
    ],
  };
  // This room exists. Model the database's membership predicate instead of returning null unconditionally.
  (db.conversation.findFirst as jest.Mock).mockImplementationOnce(
    async ({ where }: { where: { id: string; participants?: { some: { userId: number } } } }) => {
      if (where.id !== otherRoom.id) return null;
      const member = where.participants?.some.userId;
      return member === undefined || otherRoom.participants.some(row => row.userId === member) ? otherRoom : null;
    },
  );

  const denied = await http.get(url);
  expect(denied.status).toBe(404);
  expect(denied.body).toEqual({ error: '聊天室或帳號不存在', errorCode: 'CHAT_ACCESS_DENIED' });
  expect(denied.headers['cache-control']).toBe('private, no-store');
  expect(db.conversation.findFirst).toHaveBeenCalledTimes(1);
  expect(db.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: roomId, participants: { some: { userId: 71 } } },
  }));
  expect(db.message.findMany).not.toHaveBeenCalled();
  expect(db.message.count).not.toHaveBeenCalled();
  expect(db.userBlock.findMany).not.toHaveBeenCalled();
});
