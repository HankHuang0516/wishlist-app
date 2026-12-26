import { promises as fs } from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import prisma from './prisma';
import { ListingFlickrStorage } from './listingFlickrStorage';

// A deleted account's profile picture and old wish photos. accountErasure.ts lists them in LegacyAssetErasureTask, and
// until 2026-12-27 nothing ever read that list, so the photos stayed. (Listing photos have MediaErasureTask.)
//
// false: only writes down what would happen to each photo (outcome), and deletes nothing. It becomes true together with
// the sentence on the account deletion page (client/src/lib/accountDeletionCopy.ts).
export const DELETE_OLD_PHOTOS = false;
// Photos looked at in 24 hours, however often the server restarts. A photo that is not settled is looked at again a day later.
const PER_DAY = 20, DAY = 24 * 60 * 60_000;

/** DELETE: ours, and nobody uses it (deletes it when that is on). GONE: already not there. IN_USE: somebody still shows it.
 *  NOT_OURS: not marked as this account's Wishlist photo, so it is left for a person. RETRY: could not be checked today. */
export type OldPhotoOutcome = 'DELETE' | 'GONE' | 'IN_USE' | 'NOT_OURS' | 'RETRY';
type OldPhoto = { kind: string; target: string; resourceType: string; resourceId: number };

const LOCAL_NAME = /^(?:avatar_\d{13}|\d{13}|(?:ai|url)_\d{1,10}_\d{13})\.(?:jpe?g|png|gif|webp)$/i;
/** Files our own upload routes wrote on this server. Nothing else is ever looked at or removed. */
export class OldPhotoFiles {
    constructor(private readonly root = path.join(process.cwd(), 'public', 'uploads')) {}
    private file(name: string) {
        if (!LOCAL_NAME.test(name)) throw new Error('Not a photo our upload routes wrote');
        return path.join(this.root, name);
    }
    async exists(name: string) {
        try { return (await fs.lstat(this.file(name))).isFile(); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
    }
    async remove(name: string) { await fs.unlink(this.file(name)); }
}

/** Whether the labels Wishlist put on the photo at upload name this very use. The same Flickr account may hold other
 *  projects' photos, and a member can paste any photo's address into a wish. */
export function labelledAsOurs(photo: Pick<OldPhoto, 'resourceType' | 'resourceId'>, labels: string[]) {
    const has = new Set(labels.flatMap(label => label.split(/[\s,]+/)).filter(Boolean));
    if (!has.has('wishlist-app')) return false;
    if (photo.resourceType === 'AVATAR') return has.has('avatar') && has.has('user-' + photo.resourceId);
    // Old wish photos carried only these two. Listing, source and profile photos carry more, and have their own cleanup.
    return photo.resourceType === 'WISH_IMAGE' && [...has].every(label => ['wishlist-app', 'migrated'].includes(label));
}

/** Any profile, wish, listing, partner product, public reference or shown product that still points at the photo. */
async function inUse(tx: Prisma.TransactionClient, photo: OldPhoto) {
    const part = photo.kind === 'FLICKR' ? `/${photo.target}_` : `/uploads/${photo.target}`;
    const [found] = await tx.$queryRaw<Array<{ used: boolean }>>`SELECT
        EXISTS (SELECT 1 FROM "User" WHERE position(${part} IN "avatarUrl") > 0)
        OR EXISTS (SELECT 1 FROM "Item" WHERE position(${part} IN "imageUrl") > 0)
        OR EXISTS (SELECT 1 FROM "ListingMedia" WHERE "flickrPhotoId" = ${photo.target} OR position(${part} IN concat_ws(' ', "imageUrl", "thumbnailUrl", "flickrImageUrl", "flickrThumbnailUrl")) > 0)
        OR EXISTS (SELECT 1 FROM "ExternalListingCandidate" WHERE position(${part} IN concat_ws(' ', "imageUrl", "thumbnailUrl")) > 0)
        OR EXISTS (SELECT 1 FROM "PublicCatalogEntry" WHERE position(${part} IN concat_ws(' ', "thumbnailUrl", "product"::text)) > 0)
        OR EXISTS (SELECT 1 FROM "ExternalSourceLead" WHERE position(${part} IN "evidence"::text) > 0) AS used`;
    return found.used;
}

async function settle(tx: Prisma.TransactionClient, photo: OldPhoto, remove: boolean, files: OldPhotoFiles, flickr: ListingFlickrStorage): Promise<OldPhotoOutcome> {
    if (await inUse(tx, photo)) return 'IN_USE';
    if (photo.kind === 'LOCAL') {
        if (!await files.exists(photo.target)) return 'GONE';
        if (remove) await files.remove(photo.target);
        return 'DELETE';
    }
    const labels = await flickr.labels(photo.target);
    if (!labels) return 'GONE';
    if (!labelledAsOurs(photo, labels)) return 'NOT_OURS';
    if (remove) await flickr.remove(photo.target);
    return 'DELETE';
}

/** One day's worth. Counts only in what it returns and logs: no addresses, no people. */
export async function checkOldPhotos({ remove = DELETE_OLD_PHOTOS, files = new OldPhotoFiles(), flickr = new ListingFlickrStorage(), now = new Date() } = {}) {
    const counts: Partial<Record<OldPhotoOutcome, number>> = {}, dayAgo = new Date(now.getTime() - DAY);
    const left = PER_DAY - await prisma.legacyAssetErasureTask.count({ where: { checkedAt: { gt: dayAgo } } });
    const due = left <= 0 ? [] : await prisma.legacyAssetErasureTask.findMany({ where: { doneAt: null, OR: [{ checkedAt: null }, { checkedAt: { lte: dayAgo } }] },
        orderBy: [{ checkedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }, { id: 'asc' }], take: left, select: { id: true } });
    for (const { id } of due) {
        const outcome = await prisma.$transaction(async tx => {
            const locked = await tx.$queryRaw<unknown[]>`SELECT "id" FROM "LegacyAssetErasureTask" WHERE "id" = ${id} AND "doneAt" IS NULL FOR UPDATE SKIP LOCKED`;
            if (!locked.length) return null;
            const photo = await tx.legacyAssetErasureTask.findUniqueOrThrow({ where: { id }, select: { kind: true, target: true, resourceType: true, resourceId: true } });
            const seen: OldPhotoOutcome = await settle(tx, photo, remove, files, flickr).catch(error => {
                // A failed statement has already ended this transaction; only the file or Flickr can be tried again here.
                if (error instanceof Prisma.PrismaClientKnownRequestError) throw error;
                return 'RETRY';
            });
            // Settled: the row stays as the record of what was done, without the photo's identity.
            const settled = remove && ['DELETE', 'GONE', 'IN_USE'].includes(seen);
            await tx.legacyAssetErasureTask.update({ where: { id }, data: { outcome: seen, checkedAt: now,
                ...(seen === 'RETRY' ? { attempts: { increment: 1 } } : {}), ...(settled ? { doneAt: now, target: '' } : {}) } });
            return seen;
        }, { timeout: 60_000 });
        if (outcome) counts[outcome] = (counts[outcome] ?? 0) + 1;
    }
    if (Object.keys(counts).length) console.log(`[OldPhotos] ${remove ? 'done' : 'would do, nothing deleted'}:`, JSON.stringify(counts));
    return counts;
}
