// 贈物代問 (Hank 2026-11-30): new gifts are asked about for the people who set up auto-ask, once for everyone, saying
// honestly how many people want it; those who come later join that round; when the giver agrees, one is drawn; anyone
// after the draw is told people are already queued and gets the inquiry back.
import express from 'express';
import request from 'supertest';
import { createServer, Server } from 'http';
import { randomUUID } from 'crypto';
import prisma from '../../lib/prisma';
import { createSourceLeadAdmin, createSourceLeadRoutes } from '../../routes/sourceLeadRoutes';
import { parseLead } from '../../lib/sourceLeadRules';
import { platformRelayIdentity } from '../../lib/sourcePlatformRelay';
import { rebuildCatalogRows } from '../../lib/publicCatalog';
import { processGiftArrivals } from '../../lib/giftWatch';
import { autoAskGift } from '../../lib/giftRound';
const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;
run('gift rounds: auto-ask, one comment for everyone, the draw (isolated DB)', () => {
  const admin = 'synthetic-gift-round-admin', leads: string[] = [], users: Record<string, { id: number; key: string }> = {};
  let server: Server, verified = false, serial = 0;
  const flags = { source: process.env.SOURCE_LEADS_PUBLIC_ENABLED, off: process.env.PUBLIC_CATALOG_DISABLED };
  const http = () => request(server), post = (url: string, body: any) => http().post(url).set('x-admin-key', admin).send(body);
  const room = (who: string, lead: string, query = '?presentation=1&progress=1&relay=2&gift=1') => http().get('/leads/' + lead + '/inquiry' + query).set('x-api-key', users[who].key);
  async function giftLead(title = '來源線索：合成實木書桌', priceText = '免費贈送') {
    const canonicalUrl = 'https://www.dcard.tw/f/synthetic_secondhand/p/' + (Date.now() * 10 + (++serial)), archiveItemId = 'SYNTHETIC-GIFT-' + randomUUID(), posted = new Date(Date.now() - 3_600_000).toISOString();
    const facts = { archiveItemId, libraryFileId: 'libfile_' + 'c'.repeat(32), archiveVersion: 3, archiveSha256: 'c'.repeat(64), title, summary: '隔離測試來源，非真實贈送。', canonicalUrl, county: '臺南市', district: '永康區',
      publicPlaceName: '合成公開面交點', publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.236, postedEarliestAt: posted, postedLatestAt: posted, checkedAt: new Date().toISOString(),
      evidence: { sourceUrl: canonicalUrl, sourcePublic: true, publicSourceRef: 'self:synthetic-public', dateRef: 'self:synthetic-date', locationRef: 'self:synthetic-location', coordinateRef: 'self:synthetic-coordinate',
        locationSourceUrl: 'https://public.example.invalid/place/qa', coordinateSourceUrl: 'https://public.example.invalid/map/qa', publicPlace: true, locationType: 'PUBLIC_MEETING_POINT', sourceMeetingPointConfirmed: true,
        independentlyReviewed: true, selfWrittenSummary: true, noCopiedTextOrImages: true, noPrivateData: true, reviewRef: 'self:synthetic-review',
        publicFacts: { priceText, priceUnitStatus: 'SOURCE_STATED', currencyStatus: 'TWD', sourceAccessNotice: '合成公開來源。', originalDateLabel: '合成刊登時間', locationRelation: '概略位置，非取貨點。', coordinateQualityNotes: [] } } };
    const lead = await prisma.externalSourceLead.create({ data: parseLead(facts) }); leads.push(lead.id);
    const p = platformRelayIdentity().find(x => x.platform === 'DCARD')!;
    const route = { leadId: lead.id, contentHash: lead.contentHash, sourceUrl: lead.canonicalUrl, channel: p.channel, publicRouteUrl: lead.canonicalUrl, identityEvidenceRef: 'self:synthetic-author', routeEvidenceRef: 'self:synthetic-route', confirmOriginalSeller: true, routeKind: p.routeKind, actingAccountRef: p.accountRefPrefix + 'synthetic' };
    return { lead, route };
  }
  async function ask(who: string, lead: string, text: string) {
    const opened = await http().post('/leads/' + lead + '/inquiry').set('x-api-key', users[who].key).send({}); expect(opened.status).toBe(200);
    const asked = await http().post('/leads/' + lead + '/inquiry/' + opened.body.id + '/actions?presentation=1').set('x-api-key', users[who].key).send({ requestId: randomUUID(), action: 'ASK', text, consent: true, transferHash: opened.body.transferHash });
    expect(asked.body).toMatchObject({ state: 'WAITING_ROUTE' }); return opened.body.id as string;
  }
  const receipt = (v: any, lead: any) => ({ requestId: randomUUID(), reservationId: v.id, payloadHash: v.payloadHash, routeHash: v.routeHash, leadId: lead.id, sourceUrl: lead.canonicalUrl, channel: v.channel, receiptRef: 'self:synthetic-not-real-send', sentAt: new Date().toISOString(), outcome: 'CONFIRMED_SENT' });
  const used = async (who: string) => (await prisma.user.findUniqueOrThrow({ where: { id: users[who].id } })).inquiryFreeUsed;

  beforeAll(async () => {
    require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.DATABASE_URL); verified = true;
    process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1'; delete process.env.PUBLIC_CATALOG_DISABLED;
    for (const who of ['amy', 'ben', 'cat', 'dan', 'eve', 'plain']) { const key = randomUUID(); users[who] = { key, id: (await prisma.user.create({ data: { phoneNumber: 'synthetic-gift-' + who + '-' + randomUUID(), password: 'unused', apiKey: key, name: '合成' } })).id }; }
    for (const who of ['amy', 'ben']) await prisma.giftWatch.create({ data: { userId: users[who].id, types: ['home'], autoAsk: true, askPerDay: 1 } });
    await prisma.pushDevice.create({ data: { id: randomUUID(), userId: users.cat.id, authVersion: 0, expoPushToken: 'ExpoPushToken[gift_round_' + randomUUID().slice(0, 8) + ']', bindingId: randomUUID(), platform: 'android', registeredAt: new Date(Date.now() - 60_000), sessionExpiresAt: new Date(Date.now() + 7 * 86_400_000) } });
    const app = express(); app.use(express.json()); app.use('/leads', createSourceLeadRoutes()); app.use('/admin', (_q, r, n) => { r.locals.verifiedAdminRequest = true; n(); }, createSourceLeadAdmin(() => admin)); server = createServer(app);
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  }, 60_000);
  afterAll(async () => {
    if (server?.listening) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    if (!verified) return;
    const ids = Object.values(users).map(u => u.id);
    await prisma.sourceLeadInquiry.deleteMany({ where: { buyerUserId: { in: ids } } });
    await prisma.giftArrival.deleteMany({ where: { productKey: { in: leads.map(id => 'source:' + id) } } });
    await prisma.externalSourceLead.deleteMany({ where: { id: { in: leads } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    for (const [name, value] of [['SOURCE_LEADS_PUBLIC_ENABLED', flags.source], ['PUBLIC_CATALOG_DISABLED', flags.off]] as const) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    await prisma.$disconnect();
  });

  test('auto-ask, one comment counting everyone, later askers join, the giver agrees, one is drawn; after the draw nobody else is asked', async () => {
    // Only this lead's entry is needed: on CI a scale test may leave a backlog that catalogSync declines and buildCatalog
    // would spend minutes on.
    const { lead, route } = await giftLead();
    await rebuildCatalogRows([{ kind: 'source', refId: lead.id }]);
    expect((await prisma.publicCatalogEntry.findUnique({ where: { key: 'source:' + lead.id } }))?.mainId).toBe('gifts');
    await processGiftArrivals(new Date(), async () => ({ success: true }));
    const amy = (await room('amy', lead.id)).body, ben = (await room('ben', lead.id)).body;
    expect([amy.state, ben.state]).toEqual(['WAITING_ROUTE', 'WAITING_ROUTE']);
    expect(amy.events.at(-1)).toMatchObject({ action: 'ASK', text: '想索取這件贈物（由 Wishlist 自動代問）' });
    // Asking about a gift has no limit and uses no inquiry allowance (Hank 2026-11-30).
    expect([await used('amy'), await used('ben')]).toEqual([0, 0]);

    expect((await post('/admin/' + lead.id + '/seller-route', route)).status).toBe(200);
    const prepared = await post('/admin/inquiries/' + amy.id + '/prepare-transfer', { requestId: randomUUID() }); expect(prepared.status).toBe(200);
    // Wishlist's own words for everyone, with the honest count; nobody's question is quoted.
    expect(prepared.body.platformMessage).toMatchObject({ text: '您好，請問「合成實木書桌」還在嗎？目前有 2 位 Wishlist 使用者透過自動代問想索取，若您願意贈送，我們會抽籤選出一位。謝謝。', buyerTextIncluded: false });
    expect((await http().get('/admin/inquiries/' + amy.id + '/transfer-preflight').set('x-admin-key', admin)).body.platformMessage).toEqual(prepared.body.platformMessage);
    // Ben is counted in that comment: his own room does not go out while it is reserved.
    expect((await post('/admin/inquiries/' + ben.id + '/prepare-transfer', { requestId: randomUUID() })).body.errorCode).toBe('GIFT_ROUND_RESERVED');
    expect((await post('/admin/inquiries/' + amy.id + '/delivery', receipt(prepared.body.reservation, lead))).body.state).toBe('DELIVERED');
    expect((await room('ben', lead.id)).body).toMatchObject({ state: 'DELIVERED', delivered: true, giftRound: { status: 'QUEUED', entrants: null } });
    expect((await room('amy', lead.id)).body.giftRound).toEqual({ status: 'QUEUED', entrants: 2, drawnAt: null });

    // Cat asks by hand after the comment: no second comment, she joins the round, and it uses no allowance either.
    const cat = await ask('cat', lead.id, '我也想要'); expect(await used('cat')).toBe(0);
    const joined = await post('/admin/inquiries/' + cat + '/prepare-transfer', { requestId: randomUUID() });
    expect(joined.body).toMatchObject({ noSend: 'JOINED_ROUND', outboundSent: false });
    expect((await room('cat', lead.id)).body).toMatchObject({ state: 'DELIVERED', giftRound: { status: 'QUEUED' } });
    expect(await prisma.pushOutbox.count({ where: { userId: users.cat.id, kind: 'GIFT_ROUND' } })).toBe(1);

    // The giver's reply, recorded on any room of the round, reaches all three; agreeing to give draws one.
    const v = prepared.body.reservation, base = { leadId: lead.id, sourceUrl: lead.canonicalUrl, routeHash: v.routeHash, reservationId: v.id, receiptRef: 'self:synthetic-reply', receivedAt: new Date().toISOString() };
    const replied = await post('/admin/inquiries/' + ben.id + '/seller-reply', { ...base, requestId: randomUUID(), text: '還在，可以送給一位', giftDecision: 'GIVE' });
    expect(replied.status).toBe(200); expect(replied.body.giftDraw).toMatchObject({ entrants: 3 });
    const views = await Promise.all(['amy', 'ben', 'cat'].map(async who => (await room(who, lead.id)).body));
    expect(views.map(r => r.events.filter((e: any) => e.action === 'SELLER_REPLY').length)).toEqual([1, 1, 1]);
    expect(views.map(r => r.giftRound.status).sort()).toEqual(['NOT_DRAWN', 'NOT_DRAWN', 'WON']);
    expect(views.every(r => r.giftRound.entrants === 3)).toBe(true);
    expect((await room('amy', lead.id, '?presentation=1&progress=1&relay=2')).body).not.toHaveProperty('giftRound');
    // A second agreement does not draw again.
    const again = await post('/admin/inquiries/' + amy.id + '/seller-reply', { ...base, requestId: randomUUID(), text: '再確認一次', giftDecision: 'GIVE' });
    expect(again.body.giftDraw.drawnAt).toBe(replied.body.giftDraw.drawnAt);

    // Dan asks by hand after the draw: nothing is asked, he is told people are queued, and his inquiry comes back.
    const dan = await ask('dan', lead.id, '還有嗎'); expect(await used('dan')).toBe(0);
    expect((await post('/admin/inquiries/' + dan + '/prepare-transfer', { requestId: randomUUID() })).body).toMatchObject({ noSend: 'QUEUED_AFTER_DRAW' });
    expect((await room('dan', lead.id)).body.giftRound).toEqual({ status: 'QUEUED_AFTER_DRAW', entrants: null, drawnAt: null });
    expect(await used('dan')).toBe(0);
    // More gifts than any old per-day setting (it was 1 here): every new gift is still asked about.
    const more = await Promise.all([1, 2, 3].map(n => giftLead('來源線索：合成書櫃' + n)));
    await rebuildCatalogRows(more.map(m => ({ kind: 'source' as const, refId: m.lead.id })));
    await processGiftArrivals(new Date(), async () => ({ success: true }));
    expect(await prisma.sourceLeadInquiry.count({ where: { buyerUserId: users.amy.id, leadId: { in: more.map(m => m.lead.id) } } })).toBe(3);
    expect(await used('amy')).toBe(0);
    // Auto-ask after the draw asks nothing and uses nothing.
    expect(await prisma.$transaction(tx => autoAskGift(tx, users.eve.id, lead.id))).toBe('QUEUED_AFTER_DRAW');
    expect(await prisma.sourceLeadInquiry.count({ where: { buyerUserId: users.eve.id } })).toBe(0);
  }, 60_000);

  test('re-preparing an expired gift reservation recounts the waiting rooms and still asks once (board 1449)', async () => {
    const { lead, route } = await giftLead('來源線索：合成摺疊椅');
    const amy = await ask('amy', lead.id, '想要摺疊椅'), ben = await ask('ben', lead.id, '我也想要');
    expect((await post('/admin/' + lead.id + '/seller-route', route)).status).toBe(200);
    const prepared = await post('/admin/inquiries/' + amy + '/prepare-transfer', { requestId: randomUUID() });
    expect(prepared.status).toBe(200); expect(prepared.body.reservation.giftQueue.askers).toBe(2);
    // The reservation expires unsent; a third person starts waiting meanwhile.
    const roomRow = await prisma.sourceLeadInquiry.findUniqueOrThrow({ where: { id: amy } }), delivery = roomRow.delivery as any;
    const preparedAt = new Date(Date.now() - 31 * 60000);
    delivery.reservation = { ...delivery.reservation, preparedAt: preparedAt.toISOString(), expiresAt: new Date(preparedAt.getTime() + 30 * 60000).toISOString() };
    await prisma.sourceLeadInquiry.update({ where: { id: amy }, data: { delivery } });
    const cat = await ask('cat', lead.id, '排隊想要');
    const proof = { reservationId: prepared.body.reservation.id, checkedAt: new Date().toISOString(), checkedAs: 'synthetic-account', result: 'NOT_FOUND' };
    const renewed = await post('/admin/inquiries/' + amy + '/prepare-transfer', { requestId: randomUUID(), reprepareProof: proof });
    expect(renewed.status).toBe(200);
    expect(renewed.body.reservation.giftQueue.askers).toBe(3);
    expect(renewed.body.platformMessage.text).toContain('目前有 3 位');
    expect((await post('/admin/inquiries/' + amy + '/delivery', receipt(renewed.body.reservation, lead))).body.state).toBe('DELIVERED');
    for (const id of [ben, cat]) expect((await prisma.sourceLeadInquiry.findUniqueOrThrow({ where: { id } })).state).toBe('DELIVERED');
    // Already asked once: no re-prepare, and a later asker joins instead of a second comment.
    expect((await post('/admin/inquiries/' + amy + '/prepare-transfer', { requestId: randomUUID(), reprepareProof: { ...proof, reservationId: renewed.body.reservation.id } })).body.errorCode).toBe('REPREPARE_NOT_ALLOWED');
    const dan = await ask('dan', lead.id, '還有嗎');
    expect((await post('/admin/inquiries/' + dan + '/prepare-transfer', { requestId: randomUUID() })).body).toMatchObject({ noSend: 'JOINED_ROUND' });
  }, 60_000);

  test('an account named in TEST_BUYER_USER_IDS is not counted in the comment and never joins the round (Hank 2026-12-03)', async () => {
    const saved = process.env.TEST_BUYER_USER_IDS;
    const key = randomUUID(); users.tess = { key, id: (await prisma.user.create({ data: { phoneNumber: 'synthetic-gift-tess-' + randomUUID(), password: 'unused', apiKey: key, name: '合成' } })).id };
    await prisma.giftWatch.create({ data: { userId: users.tess.id, types: ['home'], autoAsk: true } });
    try {
      process.env.TEST_BUYER_USER_IDS = '0,' + users.tess.id;
      const { lead, route } = await giftLead('來源線索：合成邊桌');
      await rebuildCatalogRows([{ kind: 'source', refId: lead.id }]);
      await processGiftArrivals(new Date(), async () => ({ success: true }));
      const [amy, ben, tess] = await Promise.all(['amy', 'ben', 'tess'].map(async who => (await room(who, lead.id)).body));
      expect([amy.state, ben.state, tess.state]).toEqual(['WAITING_ROUTE', 'WAITING_ROUTE', 'WAITING_ROUTE']);
      expect((await post('/admin/' + lead.id + '/seller-route', route)).status).toBe(200);
      const prepared = await post('/admin/inquiries/' + amy.id + '/prepare-transfer', { requestId: randomUUID() });
      expect(prepared.body.platformMessage.text).toContain('目前有 2 位 Wishlist 使用者透過自動代問想索取');
      expect((await post('/admin/inquiries/' + amy.id + '/delivery', receipt(prepared.body.reservation, lead))).body.state).toBe('DELIVERED');
      expect((await room('tess', lead.id)).body).toMatchObject({ state: 'WAITING_ROUTE', delivered: false });
      const v = prepared.body.reservation;
      const replied = await post('/admin/inquiries/' + amy.id + '/seller-reply', { leadId: lead.id, sourceUrl: lead.canonicalUrl, routeHash: v.routeHash, reservationId: v.id, receiptRef: 'self:synthetic-reply', receivedAt: new Date().toISOString(), requestId: randomUUID(), text: '可以送', giftDecision: 'GIVE' });
      expect(replied.body.giftDraw).toMatchObject({ entrants: 2 });
      expect((await room('tess', lead.id)).body.events.filter((e: any) => e.action === 'SELLER_REPLY')).toHaveLength(0);
    } finally { if (saved === undefined) delete process.env.TEST_BUYER_USER_IDS; else process.env.TEST_BUYER_USER_IDS = saved; }
  }, 60_000);

  test('a single asker gets an ordinary question; agreeing to give is refused where there is no gift round', async () => {
    const { lead, route } = await giftLead('來源線索：合成二手檯燈', '原貼文標示 350 元');
    const plain = await ask('plain', lead.id, '請問還在嗎'); expect(await used('plain')).toBe(1); // a priced item still uses one
    expect((await post('/admin/' + lead.id + '/seller-route', route)).status).toBe(200);
    const prepared = await post('/admin/inquiries/' + plain + '/prepare-transfer', { requestId: randomUUID() });
    expect(prepared.body.platformMessage.text).toBe('您好，請問「合成二手檯燈」還在嗎？有買家想問：「請問還在嗎」謝謝。');
    expect(prepared.body.reservation).not.toHaveProperty('giftQueue');
    const v = prepared.body.reservation; await post('/admin/inquiries/' + plain + '/delivery', receipt(v, lead));
    const refused = await post('/admin/inquiries/' + plain + '/seller-reply', { leadId: lead.id, sourceUrl: lead.canonicalUrl, routeHash: v.routeHash, reservationId: v.id, receiptRef: 'self:synthetic-reply', receivedAt: new Date().toISOString(), requestId: randomUUID(), text: '還在', giftDecision: 'GIVE' });
    expect(refused.body.errorCode).toBe('GIFT_ROUND_REQUIRED');
    expect((await room('plain', lead.id)).body.events.filter((e: any) => e.action === 'SELLER_REPLY')).toHaveLength(0);
  });
});
