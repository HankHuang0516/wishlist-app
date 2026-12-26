import { randomUUID } from 'crypto';
import prisma from '../../lib/prisma';
import { checkOldPhotos, OldPhotoFiles, DELETE_OLD_PHOTOS } from '../../lib/oldPhotoCleanup';
import { ListingFlickrStorage } from '../../lib/listingFlickrStorage';
require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);
if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw new Error('Isolated test DB required');

const identityHash = 'b'.repeat(64), DAY = 24 * 60 * 60_000, start = new Date('2026-12-27T00:00:00Z'), day = (n: number) => new Date(start.getTime() + n * DAY + n);
let present: Set<string>, onFlickr: Map<string, string[]>, removed: string[], down: boolean, users: number[] = [];
const files = { exists: async (name: string) => present.has(name), remove: async (name: string) => { removed.push(name); present.delete(name); } } as unknown as OldPhotoFiles;
const flickr = { labels: async (id: string) => { if (down) throw new Error('synthetic outage'); return onFlickr.get(id) ?? null; },
    remove: async (id: string) => { removed.push(id); onFlickr.delete(id); } } as unknown as ListingFlickrStorage;
const check = (now: Date, remove?: boolean) => checkOldPhotos({ now, files, flickr, ...(remove === undefined ? {} : { remove }) });
const add = async (kind: string, target: string, resourceType = 'AVATAR', resourceId = 12) =>
    (await prisma.legacyAssetErasureTask.create({ data: { identityHash, clientActionId: randomUUID(), kind, target, resourceType, resourceId } })).id;
const row = (id: string) => prisma.legacyAssetErasureTask.findUniqueOrThrow({ where: { id } });
const member = async (avatarUrl: string | null) => { const { id } = await prisma.user.create({ data: { phoneNumber: 'old-photo-' + randomUUID(), password: 'synthetic', avatarUrl } }); users.push(id); return id; };
const clear = async () => {
    await prisma.legacyAssetErasureTask.deleteMany({ where: { identityHash } });
    await prisma.wishlist.deleteMany({ where: { userId: { in: users } } }); await prisma.user.deleteMany({ where: { id: { in: users } } }); users = [];
};
beforeEach(() => { present = new Set(['avatar_1789470000000.jpg']); onFlickr = new Map([['90000000000101', ['wishlist-app,avatar,user-12']]]); removed = []; down = false; });
afterEach(clear);
afterAll(() => prisma.$disconnect());

describe('old photos of deleted accounts / real PostgreSQL', () => {
    it('is off: writes down what it would delete and deletes nothing', async () => {
        expect(DELETE_OLD_PHOTOS).toBe(false);
        const local = await add('LOCAL', 'avatar_1789470000000.jpg'), remote = await add('FLICKR', '90000000000101');
        expect(await check(start)).toEqual({ DELETE: 2 }); expect(removed).toEqual([]);
        for (const id of [local, remote]) expect(await row(id)).toMatchObject({ outcome: 'DELETE', checkedAt: start, doneAt: null, attempts: 0 });
        expect((await row(remote)).target).toBe('90000000000101');
        expect(await check(new Date(start.getTime() + DAY / 2))).toEqual({}); // once a day
        expect(await check(day(1))).toEqual({ DELETE: 2 });
    });
    it('keeps a photo another account, wish or public product still shows, and lets go of the deleted account\'s claim', async () => {
        const url = 'https://live.staticflickr.com/1/90000000000101_abc_b.jpg';
        for (const use of [() => member(url), async () => { const userId = await member(null); await prisma.wishlist.create({ data: { userId, title: 'copy', items: { create: { name: 'copied wish', imageUrl: url } } } }); },
            () => prisma.publicCatalogEntry.create({ data: { key: 'old-photo-test', kind: 'source', refId: 'old-photo-test', kindRank: 0, visible: true, product: { photos: [{ url }] }, searchText: '', mainId: 'other', subId: 'other', condition: '', date: start, contentHash: 'x' } })]) {
            await use(); const id = await add('FLICKR', '90000000000101');
            try {
                expect(await check(start)).toEqual({ IN_USE: 1 }); expect((await row(id)).doneAt).toBeNull();
                expect(await check(day(1), true)).toEqual({ IN_USE: 1 }); expect(await row(id)).toMatchObject({ outcome: 'IN_USE', target: '', doneAt: day(1) });
                expect(removed).toEqual([]);
            } finally { await prisma.publicCatalogEntry.deleteMany({ where: { key: 'old-photo-test' } }); await clear(); }
        }
        // A longer number that only starts the same is another photo.
        await member('https://live.staticflickr.com/1/900000000001019_abc_b.jpg'); await add('FLICKR', '90000000000101');
        expect(await check(start)).toEqual({ DELETE: 1 });
    });
    it('when on, deletes once and keeps a record without the photo\'s identity', async () => {
        const local = await add('LOCAL', 'avatar_1789470000000.jpg'), twice = await add('LOCAL', 'avatar_1789470000000.jpg'), remote = await add('FLICKR', '90000000000101');
        expect(await check(start, true)).toEqual({ DELETE: 2, GONE: 1 }); expect(removed.sort()).toEqual(['90000000000101', 'avatar_1789470000000.jpg']);
        for (const id of [local, twice, remote]) expect(await row(id)).toMatchObject({ target: '', doneAt: start });
        expect(await check(day(1), true)).toEqual({});
    });
    it('never deletes a photo without this account\'s Wishlist labels, and tries again after an outage', async () => {
        onFlickr.set('90000000000102', ['timehut']); onFlickr.set('90000000000103', ['wishlist-app,avatar,user-13']);
        await add('FLICKR', '90000000000102'); await add('FLICKR', '90000000000103'); const ours = await add('FLICKR', '90000000000101');
        down = true; expect(await check(start, true)).toEqual({ RETRY: 3 }); expect(await row(ours)).toMatchObject({ outcome: 'RETRY', attempts: 1, doneAt: null });
        down = false; expect(await check(day(1), true)).toEqual({ NOT_OURS: 2, DELETE: 1 }); expect(removed).toEqual(['90000000000101']);
    });
    it('looks at no more than 20 a day, new ones first', async () => {
        for (let i = 0; i < 23; i++) await add('LOCAL', `${1789470000100 + i}.png`);
        expect(await check(start)).toEqual({ GONE: 20 }); expect(await check(new Date(start.getTime() + 1000))).toEqual({});
        expect(await check(day(1))).toEqual({ GONE: 20 });
        expect(await prisma.legacyAssetErasureTask.count({ where: { identityHash, checkedAt: null } })).toBe(0);
    });
});
