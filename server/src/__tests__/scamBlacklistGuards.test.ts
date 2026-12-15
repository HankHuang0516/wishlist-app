// 疑似詐騙黑名單守門（muse-10 審查）：各寫入入口擋新貼文、/save 逐筆略過、
// discovery external 商品與 shareMeta 標「疑似詐騙」。Prisma 全 mock，不連 DB。
import express from 'express';
import request from 'supertest';
import { randomUUID } from 'crypto';

jest.mock('../lib/prisma', () => ({
    __esModule: true,
    default: {
        $transaction: jest.fn(),
        externalSourceLead: { findUnique: jest.fn(), findMany: jest.fn() },
        externalListingSource: { findUnique: jest.fn() },
        externalListingCandidate: { findUnique: jest.fn(), findMany: jest.fn() },
        sourceLeadRecordEvent: { findMany: jest.fn() },
    },
}));

import prisma from '../lib/prisma';
import { createSourceLeadAdmin } from '../routes/sourceLeadRoutes';
import { createSourceLeadRecordRoutes } from '../routes/sourceLeadRecordRoutes';
import { createExternalIntakeRoutes } from '../routes/externalIntakeRoutes';
import { candidateProduct, type DiscoveryProduct } from '../lib/discovery';
import { productShareMeta } from '../lib/shareMeta';
import { parseExternalCandidate } from '../lib/externalListingIntake';
import { refreshScamBlacklist, resetScamBlacklistCacheForTest } from '../lib/scamBlacklist';

const db = prisma as any;
const credential = 'synthetic-admin-test-only';
const SCAM_URL = 'https://www.threads.com/@qa-scam-account/post/ABC123';
const OK_URL = 'https://www.threads.com/@someoneelse/post/XYZ789';

const appWith = (mount: (app: express.Express) => void) => {
    const app = express();
    app.use(express.json());
    mount(app);
    return app;
};

// 黑名單改讀公開案件列表：用假案件 mock fetch 預熱快取，不連正式站、不寫死真實帳號。
const FAKE_CASE_ID = '11111111-2222-4333-8444-555555555555';
const originalFetch = global.fetch;
const originalApiUrl = process.env.SCAM_RECORDS_API_URL;
afterAll(() => {
    global.fetch = originalFetch;
    if (originalApiUrl === undefined) delete process.env.SCAM_RECORDS_API_URL;
    else process.env.SCAM_RECORDS_API_URL = originalApiUrl;
    resetScamBlacklistCacheForTest();
});
beforeEach(async () => {
    jest.clearAllMocks();
    resetScamBlacklistCacheForTest();
    process.env.SCAM_RECORDS_API_URL = 'https://scam-records.example.invalid';
    global.fetch = jest.fn(async (url: string) => url.endsWith('/scam-records/api/cases')
        ? { ok: true, status: 200, json: async () => ({ cases: [{ id: FAKE_CASE_ID, platform: 'Threads', accountName: '@qa-scam-account', accountUrl: 'https://www.threads.com/@qa-scam-account' }] }) }
        : { ok: true, status: 200, json: async () => ({ case: { id: FAKE_CASE_ID, platform: 'Threads', accountName: '@qa-scam-account', posts: [{ accountName: '@qa-scam-account', url: SCAM_URL }] } }) }) as unknown as typeof fetch;
    await refreshScamBlacklist();
});

describe('records/save 批次毒丸', () => {
    const saveApp = () => appWith(app => app.use('/records', createSourceLeadRecordRoutes()));
    const item = (archiveItemId: string, canonicalUrl: string) => ({
        archiveItemId, expectedRevision: 0, expectedStateHash: null,
        facts: { canonicalUrl, title: '合成測試商品' },
    });
    const mockTx = (created: any[], events: any[]) => ({
        $executeRaw: jest.fn(async () => 1),
        externalSourceLead: {
            findUnique: jest.fn(async () => null),
            create: jest.fn(async ({ data }: any) => {
                const row = { id: randomUUID(), libraryFileId: null, archiveVersion: null, archiveSha256: null, updatedAt: new Date(), ...data };
                created.push(row);
                return row;
            }),
        },
        sourceLeadRecordEvent: {
            findMany: jest.fn(async () => []),
            findFirst: jest.fn(async () => null),
            create: jest.fn(async ({ data }: any) => { events.push(data); return data; }),
        },
    });

    test('1 黑名單 + 1 正常：正常筆照存，黑名單筆進 skipped', async () => {
        const created: any[] = [], events: any[] = [];
        db.$transaction.mockImplementation(async (cb: any) => cb(mockTx(created, events)));
        const res = await request(saveApp()).post('/records/save').send({
            operationId: randomUUID(),
            items: [item('TH-SCAM-1', SCAM_URL), item('TH-OK-1', OK_URL)],
        });
        expect(res.status).toBe(200);
        expect(res.body.results).toHaveLength(1);
        expect(res.body.results[0].archiveItemId).toBe('TH-OK-1');
        expect(res.body.skipped).toEqual([{
            archiveItemId: 'TH-SCAM-1', errorCode: 'SCAM_BLACKLISTED',
            scamCaseUrl: expect.stringContaining('#case/11111111'),
        }]);
        expect(created.map(r => r.archiveItemId)).toEqual(['TH-OK-1']);
        // skipped 存進 event afterSnapshot，replay 才能原樣回傳。
        expect(events).toHaveLength(1);
        expect(events[0].afterSnapshot.skipped).toEqual(res.body.skipped);
    });

    test('全批黑名單：200、results 空、skipped 全列，不寫入', async () => {
        const created: any[] = [], events: any[] = [];
        db.$transaction.mockImplementation(async (cb: any) => cb(mockTx(created, events)));
        const res = await request(saveApp()).post('/records/save').send({
            operationId: randomUUID(),
            items: [item('TH-SCAM-2', SCAM_URL)],
        });
        expect(res.status).toBe(200);
        expect(res.body.results).toEqual([]);
        expect(res.body.skipped).toHaveLength(1);
        expect(created).toEqual([]);
        expect(events).toEqual([]);
    });
});

describe('source-leads/import 繞道', () => {
    const lead = (canonicalUrl: string) => ({
        archiveItemId: 'TH-IMPORT-1', libraryFileId: 'libfile_' + 'a'.repeat(32),
        archiveVersion: 1, archiveSha256: 'a'.repeat(64),
        canonicalUrl, title: '合成DB來源用品', summary: '合成測試來源，不是真實商品。',
        county: '臺南市', district: '永康區', publicPlaceName: '合成公共面交點',
        publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.236,
        postedEarliestAt: new Date(Date.now() - 86400000).toISOString(),
        postedLatestAt: new Date(Date.now() - 86400000).toISOString(),
        checkedAt: new Date().toISOString(),
        evidence: {
            sourceUrl: canonicalUrl, sourcePublic: true, publicSourceRef: 'source:synthetic-public',
            dateRef: 'source:synthetic-date', locationRef: 'source:synthetic-location',
            coordinateRef: 'source:synthetic-coordinate',
            locationSourceUrl: 'https://public.example.invalid/place/qa',
            coordinateSourceUrl: 'https://public.example.invalid/map/qa',
            publicPlace: true, locationType: 'PUBLIC_MEETING_POINT', sourceMeetingPointConfirmed: true,
            independentlyReviewed: true, selfWrittenSummary: true, noCopiedTextOrImages: true, noPrivateData: true,
            reviewRef: 'review:synthetic-legacy-review',
        },
    });
    const importApp = () => appWith(app => app.use('/admin', createSourceLeadAdmin(() => credential)));

    test.each([false, true])('黑名單新貼文擋下（dryRun=%s）', async dryRun => {
        db.$transaction.mockImplementation(async (cb: any) => cb({
            $executeRaw: jest.fn(async () => 1),
            externalSourceLead: { findUnique: jest.fn(async () => null), findMany: jest.fn(async () => []) },
        }));
        const res = await request(importApp()).post('/admin/import')
            .set('x-admin-key', credential).send({ items: [lead(SCAM_URL)], dryRun });
        expect(res.status).toBe(409);
        expect(res.body.errorCode).toBe('SCAM_BLACKLISTED');
    });
});

describe('external intake 繞道', () => {
    const source = {
        id: randomUUID(), name: '合成來源', kind: 'PARTNER_FEED', canonicalHost: 'www.threads.com',
        imageHost: 'images.example.com', authorizationRef: 'contract:synthetic-2026-01',
        authorizationExpiresAt: null, enabled: true, enabledAt: new Date(Date.now() - 86400000),
        textReuseAllowed: true, imageReuseAllowed: true, aiProcessingAllowed: false,
    };
    const candidate = (canonicalUrl: string) => ({
        sourceItemId: 'item-1', canonicalUrl,
        imageUrl: 'https://images.example.com/1.jpg', thumbnailUrl: 'https://images.example.com/1-320.jpg',
        title: '合成外部商品', description: '合成測試描述。', priceTwd: 560, condition: 'USED',
        county: '臺北市', district: '中山區',
        observedAt: new Date(Date.now() - 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    });
    const intakeApp = () => appWith(app => app.use('/intake', createExternalIntakeRoutes(() => credential)));

    test('建 candidate：黑名單新貼文擋下', async () => {
        db.externalListingSource.findUnique.mockResolvedValue(source);
        db.$transaction.mockImplementation(async (cb: any) => cb({
            $queryRaw: jest.fn(async () => [{
                enabled: true, enabledAt: source.enabledAt, authorizationRef: source.authorizationRef,
                authorizationExpiresAt: null, textReuseAllowed: true, imageReuseAllowed: true, aiProcessingAllowed: false,
            }]),
            externalListingCandidate: { findUnique: jest.fn(async () => null), create: jest.fn() },
            externalIntakeBatch: { create: jest.fn() },
        }));
        const res = await request(intakeApp()).post(`/intake/sources/${source.id}/candidates`)
            .set('x-admin-key', credential).send({ items: [candidate(SCAM_URL)] });
        expect(res.status).toBe(409);
        expect(res.body.errorCode).toBe('SCAM_BLACKLISTED');
    });

    test('validate-candidates：黑名單新貼文擋下', async () => {
        db.externalListingSource.findUnique.mockResolvedValue(source);
        db.externalListingCandidate.findMany.mockResolvedValue([]);
        const res = await request(intakeApp()).post(`/intake/sources/${source.id}/validate-candidates`)
            .set('x-admin-key', credential)
            .send({ authorizationRef: source.authorizationRef, items: [candidate(SCAM_URL)] });
        expect(res.status).toBe(409);
        expect(res.body.errorCode).toBe('SCAM_BLACKLISTED');
    });

    test('approve：黑名單 candidate 不得核准公開', async () => {
        const previous = process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED;
        process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED = '1';
        try {
            const id = randomUUID(), contentHash = 'b'.repeat(64);
            db.externalListingCandidate.findUnique.mockResolvedValue({
                id, canonicalUrl: SCAM_URL, status: 'PENDING_REVIEW', contentHash, source,
            });
            const res = await request(intakeApp()).post(`/intake/candidates/${id}/approve`)
                .set('x-admin-key', credential).send({
                    authorizationRef: source.authorizationRef, confirmItem: true, confirmRights: true,
                    expectedContentHash: contentHash, reviewRef: 'review:synthetic-approve',
                });
            expect(res.status).toBe(409);
            expect(res.body.errorCode).toBe('SCAM_BLACKLISTED');
        } finally {
            if (previous === undefined) delete process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED;
            else process.env.EXTERNAL_LISTINGS_PUBLIC_ENABLED = previous;
        }
    });

    test('discovery external 商品帶 scamCaseUrl', () => {
        const now = new Date();
        const parsed = parseExternalCandidate(candidate(SCAM_URL), source, now);
        const row: any = {
            id: randomUUID(), ...parsed,
            priceTwd: { toNumber: () => parsed.priceTwd, toString: () => String(parsed.priceTwd) },
            status: 'APPROVED', approvedContentHash: parsed.contentHash,
            approvedAuthorizationRef: source.authorizationRef, approvedAt: now,
            approvedAiSupplement: null, approvedAiInputHash: null, source,
        };
        const product = candidateProduct(row, now, false);
        expect(product?.kind).toBe('external');
        expect(product?.scamCaseUrl).toContain('#case/11111111');
    });
});

describe('shareMeta OG 標疑似詐騙', () => {
    const product = (extra: Partial<DiscoveryProduct>): DiscoveryProduct => ({
        kind: 'source', id: 'x1', key: 'source:x1', title: '貓用品出清', description: '合成描述',
        mainId: 'pets', subId: 'supplies', classificationMethod: 'TITLE_RULE',
        price: 100, priceText: '100', currency: 'TWD', priceUnitVerified: true,
        thumbnailUrl: null, photos: [], county: null, district: null, condition: 'UNKNOWN',
        sourceLabel: 'threads.com', stockStatus: 'UNKNOWN', canonicalUrl: OK_URL,
        detailPath: '/explore', date: new Date().toISOString(), dateBasis: 'COLLECTED', dateEarliest: null,
        ...extra,
    });

    test('黑名單商品 title/description 標「疑似詐騙」', () => {
        const meta = productShareMeta(product({ canonicalUrl: SCAM_URL, scamCaseUrl: 'https://eclawbot.com/scam-records/#case/x' }), 'https://wishlist.example.com');
        expect(meta.title).toContain('疑似詐騙');
        expect(meta.description).toContain('疑似詐騙');
    });

    test('scamCaseUrl 未帶時由 canonicalUrl 推導', () => {
        const meta = productShareMeta(product({ canonicalUrl: SCAM_URL }), 'https://wishlist.example.com');
        expect(meta.title).toContain('疑似詐騙');
        expect(meta.description).toContain('疑似詐騙');
    });

    test('一般商品不標', () => {
        const meta = productShareMeta(product({}), 'https://wishlist.example.com');
        expect(meta.title).not.toContain('疑似詐騙');
        expect(meta.description).not.toContain('疑似詐騙');
    });
});
