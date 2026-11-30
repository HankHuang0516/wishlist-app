// 贈物代問 (Hank 2026-11-30):「贈品直接代問功能 用戶可啟用通知同時直接發出wishlist代問請求」「多人的話…有問的抽籤得標
// （如果賣家說要給）」「代問就實話說有幾個人自動代問 得標後抽籤 如果慢的就回覆已有人排隊」.
// A gift (a source whose price says it is given away) is asked about once for everyone. The first room to go out carries
// how many people want it and how many of them set up an auto-ask; the other rooms waiting then join that round and get
// the giver's reply too. A room that comes after the comment joins the round without another comment. When the relay
// records that the giver agrees to give it, one room of the round is drawn at random. A room that comes after the draw
// is told that people are already queued; nothing is asked for it and its inquiry allowance is given back.
import { randomInt, randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { object, digest, transferSnapshot, leadCurrent, LeadEvent, LeadError } from './sourceLeadRules';
import { sourcePrice, givenAway } from './discoveryCatalog';
import { reserveInquiry, InquiryAllowanceError, inquiryWeek } from './inquiryAllowance';
import { verifiedPremium } from './billingService';
import { queuePush } from './pushOutbox';
import { pendingRoundQuestions } from './sourceInquiryRounds';

type Tx = Prisma.TransactionClient;
type Room = { id: string; buyerUserId: number; state: string; consentHash: string | null; leadContentHash: string; events: unknown; delivery: unknown };
type Lead = { id: string; contentHash: string; canonicalUrl: string; evidence: unknown };
// What an auto-ask room says it asked; the comment itself is Wishlist's own words (sourcePublicComment.ts giftComment).
export const GIFT_AUTO_ASK = '想索取這件贈物（由 Wishlist 自動代問）';
export type GiftQueue = { askers: number; auto: number };

// A buyer account the relay schedule must not ask for on its own: our QA accounts (reserved test e-mail domains, QA or test names).
export const testBuyer = (b: { email?: string | null; name?: string | null } | null | undefined) => !!b && (/@(?:[^@]+\.)?(?:invalid|test|example|localhost)$|@example\.(?:com|org|net)$/i.test(b.email ?? '') || /\bQA\b|測試|test/i.test(b.name ?? ''));
export function leadIsGift(lead: { evidence: unknown }) {
  try { return givenAway(sourcePrice(object(object(lead.evidence).publicFacts)).price); } catch { return false; }
}
const saved = (delivery: unknown): Record<string, any> => delivery ? object(delivery) : {};
const roundOf = (delivery: unknown) => saved(delivery).giftRound as { primary: true | string; entrants?: string[]; askers?: number; auto?: number } | undefined;
const events = (room: Room) => room.events as unknown as LeadEvent[];
const autoAsked = (room: Room) => events(room).some(e => (e as any).origin === 'GIFT_AUTO');
// A room that may join a round: waiting with its consent current and never sent before.
const fresh = (room: Room, lead: Lead) => room.state === 'WAITING_ROUTE' && !room.delivery && room.leadContentHash === lead.contentHash
  && room.consentHash === digest(transferSnapshot(lead as any, events(room)));

/** The gift's delivered round (its first room), whether it has been drawn, and who is in it. */
export async function giftRoundOf(tx: Tx, leadId: string) {
  const rooms = await tx.sourceLeadInquiry.findMany({ where: { leadId }, select: { id: true, delivery: true } });
  const primary = rooms.find(r => roundOf(r.delivery)?.primary === true && saved(r.delivery).receipt);
  if (!primary) return null;
  const d = saved(primary.delivery);
  return { primaryId: primary.id, drawn: !!d.giftDraw, entrants: (d.giftRound.entrants ?? [primary.id]) as string[] };
}

// Put a fresh room into the delivered round: the same receipt (it was asked in that comment or comes after it), its own
// questions, and the giver's replies so far.
async function joinRound(tx: Tx, room: Room, primaryId: string, now: Date) {
  await tx.$executeRaw`SELECT id FROM "SourceLeadInquiry" WHERE id=${primaryId} FOR UPDATE`;
  const primary = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: primaryId }, include: { lead: true } });
  const p = saved(primary.delivery), round = p.giftRound, own = events(room);
  const questionIds = pendingRoundQuestions(transferSnapshot(primary.lead, own), room.delivery).map((q: any) => q.requestId);
  const replies = (primary.events as unknown as LeadEvent[]).filter(e => e.action === 'SELLER_REPLY' && !own.some(o => o.requestId === e.requestId));
  const { giftAskers: ignoredAskers, giftQueue: ignoredQueue, ...reservation } = p.reservation;
  await tx.sourceLeadInquiry.update({ where: { id: room.id }, data: { state: 'DELIVERED', replySequence: { increment: replies.length },
    events: [...own, ...replies] as unknown as Prisma.InputJsonValue,
    delivery: { reservation: { ...reservation, questionIds, payloadHash: room.consentHash }, receipt: p.receipt, reviewRequired: false, principal: 'GIFT_ROUND_JOIN', giftRound: { primary: primaryId, joinedAt: now.toISOString() } } } });
  await tx.sourceLeadInquiry.update({ where: { id: primaryId }, data: { delivery: { ...p, giftRound: { ...round, entrants: [...(round.entrants ?? [primaryId]), room.id] } } } });
  await queuePush(tx, room.buyerUserId, 'gift-round.' + room.id + '.joined', 'GIFT_ROUND', { inquiryId: room.id });
}

// Nothing is asked for a room that comes after the draw: it is told people are queued, and its allowance comes back.
async function lateAfterDraw(tx: Tx, room: Room, now: Date) {
  await tx.sourceLeadInquiry.update({ where: { id: room.id }, data: { delivery: { ...saved(room.delivery), giftLate: { at: now.toISOString() } } } });
  if (!await verifiedPremium(tx, room.buyerUserId, now)) {
    const week = inquiryWeek(now);
    await tx.user.updateMany({ where: { id: room.buyerUserId, inquiryWeekStart: week.startsAt, inquiryFreeUsed: { gt: 0 } }, data: { inquiryFreeUsed: { decrement: 1 } } });
  }
  await queuePush(tx, room.buyerUserId, 'gift-round.' + room.id + '.late', 'GIFT_ROUND', { inquiryId: room.id });
}

/** prepare-transfer of a gift room: join the delivered round (nothing to send), say people are queued after a draw, or
 *  name the other fresh rooms that this comment counts. Stops while another room's reserved comment already counts it. */
export async function giftPrepare(tx: Tx, room: Room & { leadId: string; lead: Lead }, now = new Date()): Promise<{ noSend: 'JOINED_ROUND' | 'QUEUED_AFTER_DRAW' } | { askers: { roomId: string; questionIds: string[]; payloadHash: string }[]; queue: GiftQueue }> {
  const round = await giftRoundOf(tx, room.leadId);
  if (round?.drawn && !room.delivery) { await lateAfterDraw(tx, room, now); return { noSend: 'QUEUED_AFTER_DRAW' }; }
  if (round && fresh(room, room.lead)) { await joinRound(tx, room, round.primaryId, now); return { noSend: 'JOINED_ROUND' }; }
  const others = await tx.sourceLeadInquiry.findMany({ where: { leadId: room.leadId, id: { not: room.id } }, include: { buyer: { select: { email: true, name: true } } }, orderBy: { createdAt: 'asc' } });
  if (others.some(o => o.state === 'TRANSFER_RESERVED' && (saved(o.delivery).reservation?.giftAskers ?? []).some((a: any) => a.roomId === room.id))) throw new LeadError('GIFT_ROUND_RESERVED');
  const waiting = others.filter(o => fresh(o, room.lead) && !testBuyer(o.buyer));
  for (const o of waiting) await tx.$executeRaw`SELECT id FROM "SourceLeadInquiry" WHERE id=${o.id} FOR UPDATE`;
  const askers = waiting.map(o => ({ roomId: o.id, questionIds: pendingRoundQuestions(transferSnapshot(room.lead as any, events(o)), o.delivery).map((q: any) => q.requestId), payloadHash: o.consentHash! }));
  return { askers, queue: { askers: 1 + waiting.length, auto: [room, ...waiting].filter(autoAsked).length } };
}

/** After the comment of a gift round is confirmed sent: the rooms it counted join it, and the round knows its entrants. */
export async function giftDelivered(tx: Tx, primary: { id: string; delivery: unknown }, now = new Date()) {
  const d = saved(primary.delivery), reservation = d.reservation;
  if (!reservation?.giftQueue || d.reviewRequired) return;
  const { giftAskers, giftQueue: ignored, ...shared } = reservation, joined: string[] = [];
  for (const a of giftAskers ?? []) {
    await tx.$executeRaw`SELECT id FROM "SourceLeadInquiry" WHERE id=${a.roomId} FOR UPDATE`;
    const s = await tx.sourceLeadInquiry.findUnique({ where: { id: a.roomId } });
    if (!s || s.state !== 'WAITING_ROUTE' || s.delivery || s.consentHash !== a.payloadHash) continue;
    await tx.sourceLeadInquiry.update({ where: { id: s.id }, data: { state: 'DELIVERED', delivery: { reservation: { ...shared, questionIds: a.questionIds, payloadHash: a.payloadHash }, receipt: d.receipt, reviewRequired: false, principal: 'GIFT_ROUND_JOIN', giftRound: { primary: primary.id, joinedAt: now.toISOString() } } } });
    joined.push(s.id);
  }
  await tx.sourceLeadInquiry.update({ where: { id: primary.id }, data: { delivery: { ...d, giftRound: { primary: true, entrants: [primary.id, ...joined], askers: reservation.giftQueue.askers, auto: reservation.giftQueue.auto } } } });
}

/** The room a seller reply is recorded on: the round's first room for any room of a gift round. */
export const giftReplyRoom = (room: { id: string; delivery: unknown }) => { const r = roundOf(room.delivery); return typeof r?.primary === 'string' ? r.primary : room.id; };

/** A reply recorded on the round's first room reaches every room in it; the giver agreeing to give it draws one room. */
export async function giftReplied(tx: Tx, primaryId: string, reply: LeadEvent, give: boolean, now = new Date()) {
  const primary = await tx.sourceLeadInquiry.findUniqueOrThrow({ where: { id: primaryId } }), p = saved(primary.delivery), round = p.giftRound;
  if (round?.primary !== true) { if (give) throw new LeadError('GIFT_ROUND_REQUIRED'); return null; }
  const entrants: string[] = round.entrants ?? [primaryId];
  for (const id of entrants.filter(id => id !== primaryId)) {
    await tx.$executeRaw`SELECT id FROM "SourceLeadInquiry" WHERE id=${id} FOR UPDATE`;
    const r = await tx.sourceLeadInquiry.findUnique({ where: { id } });
    if (!r || (r.events as unknown as LeadEvent[]).some(e => e.requestId === reply.requestId)) continue;
    await tx.sourceLeadInquiry.update({ where: { id }, data: { replySequence: { increment: 1 }, events: [...(r.events as unknown as LeadEvent[]), reply] as unknown as Prisma.InputJsonValue } });
    await queuePush(tx, r.buyerUserId, 'source-reply.' + id + '.' + reply.requestId, 'SOURCE_REPLY', { inquiryId: id });
  }
  if (!give || p.giftDraw) return p.giftDraw ?? null;
  const rooms = await tx.sourceLeadInquiry.findMany({ where: { id: { in: entrants } } });
  const eligible = rooms.filter(r => r.state === 'DELIVERED');
  if (!eligible.length) throw new LeadError('GIFT_ROUND_EMPTY');
  const draw = { winner: eligible[randomInt(eligible.length)].id, entrants: eligible.map(r => r.id), drawnAt: now.toISOString(), decisionRequestId: reply.requestId };
  for (const r of rooms) {
    await tx.sourceLeadInquiry.update({ where: { id: r.id }, data: { delivery: { ...saved(r.delivery), giftDraw: draw } } });
    if (eligible.some(e => e.id === r.id)) await queuePush(tx, r.buyerUserId, 'gift-round.' + r.id + '.draw', 'GIFT_ROUND', { inquiryId: r.id });
  }
  return draw;
}

/** 新贈物自動代問: ask for this person, as if they had asked and agreed in the room themselves; Wishlist writes the words. */
export async function autoAskGift(tx: Tx, userId: number, leadId: string, now = new Date()): Promise<'ASKED' | 'JOINED' | 'QUEUED_AFTER_DRAW' | 'NO_QUOTA' | 'ALREADY' | 'UNAVAILABLE'> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${7300000000 + userId}::bigint)`;
  await tx.$executeRaw`SELECT id FROM "ExternalSourceLead" WHERE id=${leadId} FOR UPDATE`;
  const lead = await tx.externalSourceLead.findUnique({ where: { id: leadId } });
  if (!lead || process.env.SOURCE_LEADS_PUBLIC_ENABLED !== '1' || !leadCurrent(lead, now) || !leadIsGift(lead)) return 'UNAVAILABLE';
  const round = await giftRoundOf(tx, leadId);
  if (round?.drawn) return 'QUEUED_AFTER_DRAW';
  const old = await tx.sourceLeadInquiry.findUnique({ where: { leadId_buyerUserId: { leadId, buyerUserId: userId } } });
  if (old && (old.state !== 'INQUIRY' || old.delivery)) return 'ALREADY';
  try { await reserveInquiry(tx, userId, await verifiedPremium(tx, userId, now), now); }
  catch (e) { if (e instanceof InquiryAllowanceError) return 'NO_QUOTA'; throw e; }
  const room = old ?? await tx.sourceLeadInquiry.create({ data: { leadId, buyerUserId: userId, leadContentHash: lead.contentHash } });
  const before = room.events as unknown as LeadEvent[];
  const ask = { requestId: randomUUID(), action: 'ASK', text: GIFT_AUTO_ASK, at: now.toISOString(), consent: true, payloadHash: digest(transferSnapshot(lead, before)), origin: 'GIFT_AUTO' };
  const next = [...before, ask] as LeadEvent[];
  const asked = await tx.sourceLeadInquiry.update({ where: { id: room.id }, data: { state: 'WAITING_ROUTE', leadContentHash: lead.contentHash, consentHash: digest(transferSnapshot(lead, next)), events: next as unknown as Prisma.InputJsonValue } });
  if (round) { await joinRound(tx, asked, round.primaryId, now); return 'JOINED'; }
  return 'ASKED';
}
