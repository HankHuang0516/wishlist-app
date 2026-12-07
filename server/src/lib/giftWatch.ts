// 贈物通知 (Hank 2026-11-30:「用戶可以選擇關注某些類型的贈物 只要有新的贈物上架就會通知」).
// A person follows some types of 贈物專區 (the product main categories, discoveryCatalog.ts giftTypes). Every two minutes the
// worker records the gifts that are public in the zone for the first time (GiftArrival, read from the public catalogue)
// and tells each follower about the new ones of their types: one app push for everything new, at most every 15 minutes,
// and, when they asked for it and their address is verified, one email listing them, at most every 3 hours.
import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { GIFT_ZONE, giftTypes } from './discoveryCatalog';
import { giftTypeLabel, productPagePath } from './giftNotice';
import { queuePush } from './pushOutbox';
import { liveDeviceWhere } from './pushDeviceRegistry';
import { sendEmail } from './emailService';
import { getClientUrl } from '../config/constants';
import { ChatInputError, chatObject } from './chatRules';
import { inquiryAllowance } from './inquiryAllowance';
import { verifiedPremium } from './billingService';
import { autoAskGift } from './giftRound';

export const GIFT_PUSH_EVERY_MS = 15 * 60_000, GIFT_EMAIL_EVERY_MS = 3 * 3_600_000;
// A product older than this is not news, even when it reaches the zone only now (a price changed to 0, a rule changed).
export const GIFT_FRESH_MS = 7 * 86_400_000;
const ARRIVAL_KEEP_MS = 30 * 86_400_000, EMAIL_ITEMS = 20, WORKER_EVERY_MS = 2 * 60_000;

// Columns are timestamps without a zone, holding UTC (publicCatalog.ts does the same).
const utc = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

/** PUT /api/notifications/gift-watch: every followed type (none = follow nothing), whether to email as well and
 *  新贈物自動代問 (autoAsk; Wishlist writes the words). From Web 2.0.864 / App 2.0.25 (?v=2) the body is these three keys:
 *  auto-ask has no limit and uses no inquiry allowance (Hank 2026-11-30:「贈物代問應該限制要拔除變成無限制」).
 *  Web 2.0.862 sends the first two only; Web 2.0.863 / App 2.0.24 also send askPerDay, which is accepted and ignored. */
export function giftWatchInput(value: unknown) {
  const body = chatObject(value, ['types', 'email', 'autoAsk', 'askPerDay']), types = body.types, keys = Object.keys(body).length;
  if (keys < 2 || typeof body.email !== 'boolean' || !Array.isArray(types) || types.length > giftTypes.length
    || types.some(t => typeof t !== 'string' || !giftTypes.includes(t)) || new Set(types).size !== types.length) throw new ChatInputError('贈物通知設定格式不正確');
  const base = { types: giftTypes.filter(t => types.includes(t)), email: body.email };
  if (keys === 2) { if ('autoAsk' in body || 'askPerDay' in body) throw new ChatInputError('贈物通知設定格式不正確'); return base; }
  if (typeof body.autoAsk !== 'boolean' || (keys === 3 ? 'askPerDay' in body : ![1, 2, 3].includes(body.askPerDay as number))) throw new ChatInputError('贈物通知設定格式不正確');
  return { ...base, autoAsk: body.autoAsk };
}

/** What the settings show: the followed types, the email choice, and whether each channel can reach the person now.
 *  v2 (Web 2.0.864 / App 2.0.25): exactly these six keys. The older shape, still read by Web 2.0.863 and App 2.0.24 whose
 *  parsers take exactly nine keys, adds askPerDay / askedToday / allowance; they no longer limit anything. */
export async function giftWatchView(tx: Prisma.TransactionClient, userId: number, v2 = false) {
  const now = new Date(), [watch, user, devices] = await Promise.all([
    tx.giftWatch.findUnique({ where: { userId }, select: { types: true, email: true, updatedAt: true, autoAsk: true, askPerDay: true } }),
    tx.user.findUnique({ where: { id: userId }, select: { email: true, isEmailVerified: true } }),
    tx.pushDevice.count({ where: { userId, ...liveDeviceWhere(now) } })]);
  const view = { types: watch?.types.filter(t => giftTypes.includes(t)) ?? [], email: watch?.email ?? false, emailAvailable: !!user?.email && !!user.isEmailVerified,
    pushDevices: devices, updatedAt: watch?.updatedAt.toISOString() ?? null, autoAsk: watch?.autoAsk ?? false };
  if (v2) return view;
  // A premium entitlement that is not freshly verified must not turn this read into an error for the older apps.
  const premium = await verifiedPremium(tx, userId, now).catch(() => false), allowance = await inquiryAllowance(tx, userId, premium, now);
  return { ...view, askPerDay: [1, 2, 3].includes(watch?.askPerDay ?? 0) ? watch!.askPerDay : 1, askedToday: 0,
    allowance: { premium: allowance.premium, freeRemaining: allowance.freeRemaining, freeWeeklyLimit: allowance.freeWeeklyLimit, resetsAt: allowance.resetsAt } };
}

export async function saveGiftWatch(tx: Prisma.TransactionClient, userId: number, input: ReturnType<typeof giftWatchInput>, v2 = false) {
  // Following starts now: gifts that arrived before are not told about, also for a type added later.
  // Email switched on starts now too.
  // Auto-ask switched on starts now too: it never asks about a gift that arrived before.
  const now = new Date(), old = await tx.giftWatch.findUnique({ where: { userId }, select: { types: true, email: true, autoAsk: true } });
  const added = input.types.some(t => !old?.types.includes(t)), mailOn = input.email && !old?.email, askOn = 'autoAsk' in input && input.autoAsk && !old?.autoAsk;
  await tx.giftWatch.upsert({ where: { userId }, create: { userId, ...input, pushedThrough: now, emailedThrough: now, askedThrough: now },
    update: { ...input, ...(added ? { pushedThrough: now } : {}), ...(added || mailOn ? { emailedThrough: now } : {}), ...(added || askOn ? { askedThrough: now } : {}) } });
  return giftWatchView(tx, userId, v2);
}

type Arrival = { productKey: string; type: string; title: string; detailPath: string; arrivedAt: Date };
type Mail = { userId: number; to: string; previous: Date; through: Date; arrivals: Arrival[]; types: string[] };
const news = (arrivals: Arrival[], after: Date, types: string[]) => arrivals.filter(a => a.arrivedAt > after && types.includes(a.type));

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function giftEmail(arrivals: Arrival[], types: string[]) {
  const site = getClientUrl().replace(/\/$/, ''), shown = arrivals.slice(-EMAIL_ITEMS).reverse();
  // Each gift opens its own product page; one the site cannot name opens 贈物專區 instead.
  const link = (productKey: string) => site + (productPagePath(productKey) ?? '/explore?main=' + GIFT_ZONE);
  const subject = `贈物專區有 ${arrivals.length} 件你關注的新贈物`;
  const html = `<p>你在 Wishlist 關注的贈物類型有新的贈物上架：</p><ul>${shown.map(a => `<li><a href="${escapeHtml(link(a.productKey))}">${escapeHtml(a.title)}</a>（${escapeHtml(giftTypeLabel(a.type))}）</li>`).join('')}</ul>`
    + (arrivals.length > shown.length ? `<p>另有 ${arrivals.length - shown.length} 件，請到<a href="${escapeHtml(site + '/explore?main=' + GIFT_ZONE)}">贈物專區</a>查看。</p>` : '')
    + `<p>贈物數量有限，以原贈送者的說明為準；請在公開、安全的地點面交，不要先付款或提供個人資料給不認識的人。</p>`
    + `<p>你關注的類型：${escapeHtml(types.map(giftTypeLabel).join('、'))}。要更改或停止通知，請到 <a href="${escapeHtml(site + '/settings/notifications')}">設定 › 通知</a>。</p>`;
  return { subject, html };
}

/** One pass of the worker. Exported for tests; `send` is the email sender. */
export async function processGiftArrivals(now = new Date(), send: typeof sendEmail = sendEmail) {
  const fresh = new Date(now.getTime() - GIFT_FRESH_MS);
  const mails = await prisma.$transaction(async tx => {
    // One pass at a time, also across server processes; another process's pass simply skips this one.
    const [lock] = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(741130) AS "locked"`;
    if (!lock?.locked) return [] as Mail[];
    await tx.$executeRaw`
      INSERT INTO "GiftArrival" ("productKey", "type", "title", "detailPath", "productDate", "arrivedAt")
      SELECT e."key", e."subId", left(coalesce(e."product"->>'title', ''), 120), coalesce(e."product"->>'detailPath', ''), e."date", ${utc(now)}
      FROM "PublicCatalogEntry" e
      WHERE e."mainId" = ${GIFT_ZONE} AND e."visible" AND (e."visibleUntil" IS NULL OR e."visibleUntil" > ${utc(now)})
      ON CONFLICT ("productKey") DO NOTHING`;
    const watches = await tx.giftWatch.findMany({ where: { NOT: { types: { isEmpty: true } } }, include: { user: { select: { email: true, isEmailVerified: true } } } });
    if (!watches.length) return [] as Mail[];
    const since = watches.reduce((t, w) => Math.min(t, w.pushedThrough.getTime(), w.email ? w.emailedThrough.getTime() : t, w.autoAsk ? w.askedThrough.getTime() : t), now.getTime());
    const arrivals: Arrival[] = await tx.giftArrival.findMany({ where: { arrivedAt: { gt: new Date(since), lte: now }, productDate: { gte: fresh } },
      orderBy: [{ arrivedAt: 'asc' }, { productKey: 'asc' }], select: { productKey: true, type: true, title: true, detailPath: true, arrivedAt: true } });
    const out: Mail[] = [];
    for (const w of watches) {
      const types = w.types.filter(t => giftTypes.includes(t));
      // 新贈物自動代問 first, oldest gift first, at once and whatever the push pace; only public sources can be asked.
      // No limit and no inquiry allowance (Hank 2026-11-30): one comment asks for everyone (giftRound.ts).
      if (w.autoAsk) {
        for (const a of news(arrivals, w.askedThrough, types).filter(a => a.productKey.startsWith('source:'))) await autoAskGift(tx, w.userId, a.productKey.slice(7), now);
        await tx.giftWatch.update({ where: { userId: w.userId }, data: { askedThrough: now } });
      }
      const push = news(arrivals, w.pushedThrough, types);
      if (push.length && (!w.pushedAt || now.getTime() - w.pushedAt.getTime() >= GIFT_PUSH_EVERY_MS)) {
        const newest = push[push.length - 1], leads = push.filter(a => a.productKey.startsWith('source:')).map(a => a.productKey.slice(7));
        const rooms = leads.length ? await tx.sourceLeadInquiry.findMany({ where: { buyerUserId: w.userId, leadId: { in: leads } }, select: { events: true } }) : [];
        const asked = rooms.filter(r => (r.events as any[]).some(e => e?.origin === 'GIFT_AUTO')).length;
        await queuePush(tx, w.userId, 'gift.' + w.userId + '.' + now.getTime(), 'GIFT', { giftKey: newest.productKey, giftCount: push.length, giftAsked: asked });
        await tx.giftWatch.update({ where: { userId: w.userId }, data: { pushedThrough: now, pushedAt: now } });
      }
      const mail = w.email ? news(arrivals, w.emailedThrough, types) : [];
      if (w.user.email && w.user.isEmailVerified && mail.length && (!w.emailedAt || now.getTime() - w.emailedAt.getTime() >= GIFT_EMAIL_EVERY_MS)) {
        await tx.giftWatch.update({ where: { userId: w.userId }, data: { emailedThrough: now, emailedAt: now } });
        out.push({ userId: w.userId, to: w.user.email, previous: w.emailedThrough, through: now, arrivals: mail, types });
      }
    }
    await tx.$executeRaw`DELETE FROM "GiftArrival" a WHERE a."arrivedAt" < ${utc(new Date(now.getTime() - ARRIVAL_KEEP_MS))}
      AND NOT EXISTS (SELECT 1 FROM "PublicCatalogEntry" e WHERE e."key" = a."productKey" AND e."visible" AND e."mainId" = ${GIFT_ZONE})`;
    return out;
  }, { timeout: 20_000 });
  // Email leaves only after the claim is committed. A failed send gives the gifts back to the next pass.
  let sent = 0;
  for (const m of mails) {
    const { subject, html } = giftEmail(m.arrivals, m.types);
    const result = await send(m.to, subject, html).catch(() => ({ success: false }));
    if (result.success) sent++;
    else await prisma.giftWatch.updateMany({ where: { userId: m.userId, emailedThrough: m.through }, data: { emailedThrough: m.previous, emailedAt: null } });
  }
  return { emails: mails.length, sent };
}

export function startGiftWatchWorker() {
  if (process.env.GIFT_WATCH_DISABLED === '1') return () => {};
  let running = false, stopped = false;
  const tick = async () => {
    if (running || stopped) return; running = true;
    try { await processGiftArrivals(); } catch { console.error('Gift notices unavailable this pass; details withheld'); } finally { running = false; }
  };
  const timer = setInterval(() => void tick(), WORKER_EVERY_MS); timer.unref();
  return () => { stopped = true; clearInterval(timer); };
}
