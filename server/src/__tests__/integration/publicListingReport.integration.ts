import express from 'express';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { createLoopbackRequest } from './loopbackHttp';
import prisma from '../../lib/prisma';
import { createSourceLeadAdmin, createSourceLeadRoutes } from '../../routes/sourceLeadRoutes';
import { buildListingReport, createPriceDaysReader, createVisibleCounter, loadListingSnapshot, loadPriceDays } from '../../lib/publicListingReport';
import { buildCatalog } from '../../lib/publicCatalog';
import { leadCurrent } from '../../lib/sourceLeadRules';
import { countPublicReferences, createPublicListingReportRoutes } from '../../routes/publicListingReportRoutes';
import { adminRequestBudget } from '../../middleware/websiteRateLimits';

// Real routes and real SQL against an isolated database: every expected number
// is recomputed here from the raw rows, independently of the report's own query.
describe('public listing report against raw records (isolated only)', () => {
  const admin = 'synthetic-report-admin', prefix = 'SYNTHETIC-REPORT-', SECRET_TITLE = '合成私密商品名稱不可外洩';
  const previous = process.env.SOURCE_LEADS_PUBLIC_ENABLED, previousCatalog = process.env.PUBLIC_CATALOG_DISABLED;
  const app = express();
  app.use(express.json());
  app.use(adminRequestBudget(() => admin)); // as in production, so a verified key skips the 30/min guard
  app.use('/api/admin', createSourceLeadAdmin(() => admin));
  app.use('/leads', createSourceLeadRoutes());
  const http = createLoopbackRequest(app);

  const facts = (id: string, title = SECRET_TITLE) => ({ canonicalUrl: 'https://www.facebook.com/groups/123456789/posts/' + id, title, summary: '合成測試來源，不是真實商品。', county: '臺南市', district: '永康區', publicPlaceName: '合成公共面交點', publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.236, postedEarliestAt: new Date(Date.now() - 86400000).toISOString(), postedLatestAt: new Date(Date.now() - 86400000).toISOString(), checkedAt: new Date().toISOString(), evidence: { sourceUrl: 'https://www.facebook.com/groups/123456789/posts/' + id, sourcePublic: true, publicSourceRef: 'source:synthetic-public', dateRef: 'source:synthetic-date', locationRef: 'source:synthetic-location', coordinateRef: 'source:synthetic-coordinate', locationSourceUrl: 'https://public.example.invalid/place/qa', coordinateSourceUrl: 'https://public.example.invalid/map/qa', publicPlace: true, locationType: 'PUBLIC_MEETING_POINT', sourceMeetingPointConfirmed: true, independentlyReviewed: true, selfWrittenSummary: true, noCopiedTextOrImages: true, noPrivateData: true, reviewRef: 'review:synthetic-legacy-review', sourceCheckRef: 'source:synthetic-' + id } });
  const post = (path: string, body: object) => http.post('/api/admin/records/' + path).set('x-admin-key', admin).send(body);
  const read = async (id: string) => (await http.get('/api/admin/records/' + id).set('x-admin-key', admin)).body;
  const save = (id: string, f: object, old?: any) => post('save', { operationId: randomUUID(), items: [{ archiveItemId: id, expectedRevision: old?.recordRevision ?? 0, expectedStateHash: old?.stateHash ?? null, facts: f }] });
  const publish = (r: any, operationId: string = randomUUID()) => post('publish', { operationId, confirmSourceReference: true, items: [{ id: r.id, expectedRevision: r.recordRevision, expectedStateHash: r.stateHash, pendingHash: r.pendingHash, reviewRef: 'review:synthetic-db-publication' }] });
  const createPublished = async (id: string, f = facts(id)) => { const saved = await save(id, f); expect(saved.status).toBe(200); const r = await read(saved.body.results[0].id); const op = randomUUID(); expect((await publish(r, op)).status).toBe(200); return { id: r.id as string, op, row: r }; };
  const backdateFreshPublishes = (date: string) => prisma.$executeRaw`UPDATE "SourceLeadRecordEvent" SET "createdAt" = ${date}::timestamp WHERE action = 'PUBLISH' AND "leadId" IN (SELECT id FROM "ExternalSourceLead" WHERE "archiveItemId" LIKE ${prefix + '%'}) AND "createdAt" > now() AT TIME ZONE 'UTC' - interval '1 minute'`;

  const readVisible = () => createVisibleCounter({ count: countPublicReferences })();
  const readPrices = (db: any = prisma) => createPriceDaysReader({ read: () => loadPriceDays(db) })();
  // The way the report counted before it used the read model: every published row, through the eligibility check itself.
  const everyRowChecked = async (now = new Date()) => (await prisma.externalSourceLead.findMany({ where: { status: 'PUBLISHED' } })).filter(row => leadCurrent(row, now)).length;

  beforeAll(async () => {
    require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw Error('Equal isolated DB required');
    process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1'; delete process.env.PUBLIC_CATALOG_DISABLED;
    await buildCatalog(); // may first have to clear what the suites before this one left
  }, 120_000);
  const cleanup = async () => {
    const rows = await prisma.externalSourceLead.findMany({ where: { archiveItemId: { startsWith: prefix } }, select: { id: true } });
    await prisma.sourceLeadRecordEvent.deleteMany({ where: { leadId: { in: rows.map(r => r.id) } } });
    await prisma.externalSourceLead.deleteMany({ where: { id: { in: rows.map(r => r.id) } } });
  };
  afterEach(cleanup);
  afterAll(async () => {
    if (previous === undefined) delete process.env.SOURCE_LEADS_PUBLIC_ENABLED; else process.env.SOURCE_LEADS_PUBLIC_ENABLED = previous;
    if (previousCatalog === undefined) delete process.env.PUBLIC_CATALOG_DISABLED; else process.env.PUBLIC_CATALOG_DISABLED = previousCatalog;
    await prisma.$disconnect();
  });

  // Independent recomputation from raw rows; nothing here shares the report's SQL.
  const rawTruth = async () => {
    const leads = await prisma.externalSourceLead.findMany({ select: { id: true, status: true } });
    const status = new Map(leads.map(l => [l.id, l.status]));
    const events = await prisma.sourceLeadRecordEvent.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const success = events.filter(e => e.action === 'PUBLISH' || (e.action === 'AUTO_REFERENCE_SAVE' && (e.afterSnapshot as any)?.result?.autoDisplay?.state === 'DISPLAYED'));
    const seen = new Set<string>(), first: typeof success = [], again: typeof success = [];
    for (const e of success) { (seen.has(e.leadId) ? again : first).push(e); seen.add(e.leadId); }
    return {
      first, again, status,
      firstNotPublished: first.filter(e => status.get(e.leadId) !== 'PUBLISHED').length,
      published: leads.filter(l => l.status === 'PUBLISHED').length,
      pending: leads.filter(l => l.status === 'PRIVATE_PENDING').length,
      withdrawn: leads.filter(l => l.status === 'WITHDRAWN').length,
      total: leads.length,
      publishedNoEvent: leads.filter(l => l.status === 'PUBLISHED' && !seen.has(l.id)).length,
    };
  };

  test('totals equal the raw rows through replay, republish, withdrawal, pending, legacy and auto display', async () => {
    const before = await rawTruth();

    // Published once; the same operation retried replays without a new event.
    const a = await createPublished(prefix + randomUUID());
    expect((await publish(a.row, a.op)).body.replayed).toBe(true);

    // Published, updated and published again: one listing, one republish.
    const bId = prefix + randomUUID();
    const bFacts = facts(bId);
    const b = await createPublished(bId, bFacts);
    const bLive = await read(b.id);
    expect((await save(bId, { ...bFacts, title: '合成改價商品' }, bLive)).status).toBe(200);
    expect((await publish(await read(b.id))).status).toBe(200);

    // Published and then sold: still a success that happened, no longer public.
    const cId = prefix + randomUUID();
    const cFacts = facts(cId);
    const c = await createPublished(cId, cFacts);
    expect((await save(cId, { ...cFacts, sourceClaimState: 'SOLD', stateEvidenceRef: 'source:synthetic-sold' }, await read(c.id))).status).toBe(200);
    expect((await read(c.id)).status).toBe('WITHDRAWN');

    // Saved but never published.
    const pendingId = prefix + randomUUID();
    expect((await save(pendingId, facts(pendingId))).status).toBe(200);

    // Legacy import with no publish event, and an auto display in both outcomes.
    const legacyId = prefix + randomUUID();
    const { sourceCheckRef: _ignored, ...legacyEvidence } = facts(legacyId).evidence;
    expect((await http.post('/api/admin/import').set('x-admin-key', admin).send({ items: [{ ...facts(legacyId), evidence: legacyEvidence, archiveItemId: legacyId, libraryFileId: 'libfile_' + 'a'.repeat(32), archiveVersion: 16, archiveSha256: 'a'.repeat(64) }], dryRun: false })).status).toBe(200);
    const pendingForAuto = async () => { const id = prefix + randomUUID(); return (await save(id, facts(id))).body.results[0].id as string; };
    const autoEvent = (leadId: string, state: string) => prisma.sourceLeadRecordEvent.create({ data: { leadId, operationId: randomUUID(), action: 'AUTO_REFERENCE_SAVE', requestHash: 'h', appliedRevision: 1, afterSnapshot: { result: { autoDisplay: { state } } } } });
    await autoEvent(await pendingForAuto(), 'DISPLAYED');
    await autoEvent(await pendingForAuto(), 'HELD');

    const snapshot = await loadListingSnapshot(prisma, true, readVisible, readPrices);
    const report = buildListingReport(snapshot, { hours: 24, servedAt: Date.now(), stale: false, targetPerHour: null });
    const truth = await rawTruth();

    expect(truth.first.length - before.first.length).toBe(4); // a, b, c and the displayed auto save, not the held one
    expect(truth.again.length - before.again.length).toBe(1); // b's republish, and no extra row from a's replay
    expect(report.successfulListings.cumulative.count).toBe(truth.first.length);
    expect(report.successfulListings.republishedNotCounted).toBe(truth.again.length);
    expect(report.successfulListings.firstPublishedNotPublishedNow).toBe(truth.firstNotPublished);
    expect(report.live.records).toEqual({ total: truth.total, published: truth.published, privatePending: truth.pending, withdrawn: truth.withdrawn, publishedWithoutPublishEvent: truth.publishedNoEvent });
    expect(report.daily.reduce((n, d) => n + d.firstPublished, 0)).toBe(truth.first.length);
    expect(report.daily.reduce((n, d) => n + d.stillPublishedNow, 0)).toBe(truth.first.length - truth.firstNotPublished);
    expect(snapshot.buckets.reduce((n, h) => n + h.firstPublished, 0)).toBe(truth.first.length);
    expect(snapshot.last60Minutes).toBe(truth.first.filter(e => e.createdAt.getTime() > Date.parse(snapshot.asOf) - 3600000).length);
    expect(report.freshness.latestFirstPublishAt).toBe(truth.first.map(e => e.createdAt.toISOString()).sort().pop());

    // Visible count agrees with the existing public summary for the same data.
    const summary = await http.get('/leads/summary');
    expect(report.live.publiclyVisible).toEqual({ count: summary.body.count, asOf: expect.any(String), publicSearchEnabled: true });
    expect(summary.body.count).toBeGreaterThan(0);

    // Aggregates only: nothing from the private rows reaches the public report.
    const text = JSON.stringify(report);
    for (const secret of [SECRET_TITLE, prefix, a.id, b.id, c.id, 'example.invalid', 'facebook.com', '合成路', 'synthetic']) expect(text).not.toContain(secret);
  });

  test('buckets by Taipei day regardless of the database session time zone', async () => {
    // 15:59:59Z is 23:59:59 on day one in Taipei; 16:00:00Z is 00:00:00 on day two.
    await createPublished(prefix + randomUUID());
    await backdateFreshPublishes('2026-09-01T15:59:59');
    await createPublished(prefix + randomUUID());
    await backdateFreshPublishes('2026-09-01T16:00:00');
    const inZone = (zone: string) => ({
      $transaction: (run: any, options: any) => prisma.$transaction(async tx => { await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`); return run(tx); }, options),
    }) as any;
    const shapes = [];
    for (const zone of ['UTC', 'Asia/Taipei', 'Pacific/Auckland']) {
      const snapshot = await loadListingSnapshot(inZone(zone), false, readVisible, readPrices);
      const report = buildListingReport(snapshot, { hours: 1, servedAt: Date.now(), stale: false, targetPerHour: null });
      const dayOne = report.daily.find(d => d.date === '2026-09-01'), dayTwo = report.daily.find(d => d.date === '2026-09-02');
      expect(dayOne?.firstPublished).toBeGreaterThanOrEqual(1);
      expect(dayTwo?.firstPublished).toBeGreaterThanOrEqual(1);
      expect(snapshot.buckets.find(b => b.hour === '2026-09-01T15:00:00.000Z')?.firstPublished).toBe(1);
      expect(snapshot.buckets.find(b => b.hour === '2026-09-01T16:00:00.000Z')?.firstPublished).toBe(1);
      expect(Math.abs(Date.parse(snapshot.asOf) - Date.now())).toBeLessThan(60_000);
      shapes.push(JSON.stringify(report.daily));
    }
    expect(new Set(shapes).size).toBe(1);
  });

  test('a disabled public search reports zero visible without counting', async () => {
    await createPublished(prefix + randomUUID());
    const count = jest.fn();
    const snapshot = await loadListingSnapshot(prisma, false, count, readPrices);
    expect(snapshot.publicSearchEnabled).toBe(false);
    expect(snapshot.publiclyVisible).toEqual({ count: 0, asOf: snapshot.asOf, stale: false });
    expect(count).not.toHaveBeenCalled();
    expect(snapshot.records.published).toBeGreaterThan(0);
  });

  test('the visible count equals checking every published row, whatever keeps a row from the public', async () => {
    const before = await everyRowChecked();
    const raw = (id: string, data: object) => prisma.externalSourceLead.update({ where: { id }, data });
    const rows = [];
    for (let index = 0; index < 8; index++) rows.push((await createPublished(prefix + randomUUID())).id);
    await raw(rows[1], { contentHash: '0'.repeat(64) }); // PUBLISHED, but not what was reviewed
    await raw(rows[2], { evidence: { ...(await prisma.externalSourceLead.findUniqueOrThrow({ where: { id: rows[2] } })).evidence as object, reviewRef: 'not a reference' } }); // evidence that no longer passes
    await raw(rows[3], { title: '合成改過的標題' }); // changed without a new review
    await raw(rows[4], { status: 'PRIVATE_PENDING' });
    await raw(rows[5], { status: 'WITHDRAWN' });
    await raw(rows[6], { checkedAt: new Date(Date.now() + 90 * 86_400_000) }); // checked in the future
    const published = await prisma.externalSourceLead.count({ where: { status: 'PUBLISHED' } });

    expect(await everyRowChecked()).toBe(before + 2); // rows 0 and 7
    expect(published).toBeGreaterThan(before + 2); // so counting PUBLISHED rows alone would be wrong
    expect((await readVisible()).count).toBe(before + 2);

    // A withdrawal is counted at the next read, and an archive row leaves when its 14 days are over, without a write.
    await raw(rows[7], { status: 'WITHDRAWN' });
    const legacyId = prefix + randomUUID(), { sourceCheckRef: _ignored, ...legacyEvidence } = facts(legacyId).evidence;
    expect((await http.post('/api/admin/import').set('x-admin-key', admin).send({ items: [{ ...facts(legacyId), evidence: legacyEvidence, archiveItemId: legacyId, libraryFileId: 'libfile_' + 'a'.repeat(32), archiveVersion: 16, archiveSha256: 'a'.repeat(64) }], dryRun: false })).status).toBe(200);
    expect(await everyRowChecked()).toBe(before + 2); // row 0 and the archive row
    expect((await readVisible()).count).toBe(before + 2);
    const later = new Date(Date.now() + 15 * 86_400_000);
    expect(await everyRowChecked(later)).toBeLessThan(before + 2);
    expect(await countPublicReferences(later)).toBe(await everyRowChecked(later));
  });

  test('without the read model the last count stays, with its time, and the rows are not scanned', async () => {
    await createPublished(prefix + randomUUID());
    let now = Date.now();
    const read = createVisibleCounter({ count: countPublicReferences, clock: () => now });
    const first = await read(), warnLog = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const scan = jest.spyOn(prisma.externalSourceLead, 'findMany');
    process.env.PUBLIC_CATALOG_DISABLED = '1';
    try {
      now += 3_600_000;
      const snapshot = await loadListingSnapshot(prisma, true, read, readPrices);
      expect(snapshot.publiclyVisible).toEqual({ count: first.count, asOf: first.asOf, stale: true });
      expect(snapshot.records.published).toBeGreaterThan(0);
      expect((await readVisible()).count).toBeNull(); // never counted: unknown, not zero
      expect(scan).not.toHaveBeenCalled();
    } finally { delete process.env.PUBLIC_CATALOG_DISABLED; scan.mockRestore(); warnLog.mockRestore(); }
  });

  test('reference prices written per day equal the raw rows, by Taipei day, once per product', async () => {
    const key = () => 'source:' + randomUUID(), [a, b, c, d] = [key(), key(), key(), key()], ids: string[] = [];
    const lookup = async (productKey: string, createdAt: string, status = 'VERIFIED', expiresAt = '2027-01-01T00:00:00Z') => {
      const id = randomUUID(); ids.push(id);
      await prisma.retailPriceObservation.create({ data: { id, payloadHash: 'h', productKey, bindingHash: 'b', status, originalPrice: status === 'VERIFIED' ? 990 : null, sourceTitle: SECRET_TITLE, notes: '合成查價紀錄', checkedAt: new Date(createdAt), expiresAt: new Date(expiresAt), createdAt: new Date(createdAt) } });
    };
    const previousDays = new Map((await loadPriceDays(prisma)).map(day => [day.date, day.pricesWritten]));
    try {
      await lookup(a, '2026-09-01T15:59:59.999Z'); // 23:59:59 on 9/1 in Taipei
      await lookup(a, '2026-09-01T16:00:00.000Z'); // 00:00:00 on 9/2, a new day for the same product
      await lookup(d, '2026-09-01T17:00:00.000Z'); // 9/2 in Taipei, still 9/1 in UTC
      await lookup(a, '2026-09-02T03:00:00.000Z'); // the same day again
      await lookup(b, '2026-09-02T04:00:00.000Z', 'VERIFIED', '2026-09-02T05:00:00Z'); // withdrawn an hour later
      await lookup(c, '2026-09-02T05:00:00.000Z', 'NOT_FOUND');
      await lookup(c, '2026-09-04T05:00:00.000Z', 'NEEDS_SPEC'); // looked up, nothing written
      const scan = jest.spyOn(prisma.externalSourceLead, 'findMany');
      for (const zone of ['UTC', 'Asia/Taipei', 'Pacific/Auckland']) {
        const inZone = { $transaction: (run: any, options: any) => prisma.$transaction(async tx => { await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`); return run(tx); }, options) } as any;
        const report = buildListingReport(await loadListingSnapshot(prisma, true, readVisible, () => readPrices(inZone)), { hours: 1, servedAt: Date.now(), stale: false, targetPerHour: null });
        const written = (date: string) => (report.referencePrices.daily?.find(day => day.date === date)?.pricesWritten ?? 0) - (previousDays.get(date) ?? 0);
        expect(['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04'].map(written)).toEqual([1, 3, 0, 0]);
        expect(report.referencePrices.daily?.slice(-1)[0]).toMatchObject({ partial: true });
        for (const secret of [SECRET_TITLE, a, '合成查價紀錄']) expect(JSON.stringify(report)).not.toContain(secret);
      }
      expect(scan).not.toHaveBeenCalled(); // the price table answers alone; no product is read
      scan.mockRestore();
    } finally { await prisma.retailPriceObservation.deleteMany({ where: { id: { in: ids } } }); }
  });

  test('the real route serves the report, and the existing admin routes stay protected', async () => {
    await createPublished(prefix + randomUUID());
    const server = express();
    server.use('/api/public/listing-report', createPublicListingReportRoutes());
    server.use('/admin', createSourceLeadAdmin(() => admin));
    const local = request(server);
    const r = await local.get('/api/public/listing-report?hours=1').set('User-Agent', 'minimax-monitor-dot/1.0');
    expect(r.status).toBe(200);
    expect(r.body.successfulListings.cumulative.count).toBeGreaterThan(0);
    expect(r.body.live.publiclyVisible.count).toBe(await everyRowChecked());
    expect(r.body.referencePrices.daily.slice(-1)[0]).toMatchObject({ pricesWritten: expect.any(Number), partial: true });
    expect((await local.get('/admin/records')).status).toBe(401);
    expect((await local.post('/api/public/listing-report').send({})).status).toBe(405);
  });
});
