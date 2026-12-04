import { Prisma } from '@prisma/client';
import prisma from './prisma';

// 2026-12-04: MiniMax refused every marketing image when purchased credits ran out, and each job failed. The worker now
// defers such a job: it goes back to the queue, may be claimed again after GENERATOR_RETRY_MS (held by the server, so a
// restarted worker cannot spin on it), and gives up PAUSED_GIVE_UP_MS after the pause first started. FAILED jobs are
// not counted against the seller's quota and a reserved paid use is returned.
export const GENERATOR_RETRY_MS = 5 * 60_000;
export const PAUSED_GIVE_UP_MS = 24 * 3_600_000;

// A job may be claimed once its retry wait is over, unless its generator pause has passed a day (that job is about
// to fail instead). Written without NOT, which would also drop rows whose columns are NULL.
export const claimableNow = (now = Date.now()): Prisma.MarketingJobWhereInput => ({ AND: [
    { OR: [{ claimableAfter: null }, { claimableAfter: { lte: new Date(now) } }] },
    { OR: [{ failureCode: null }, { failureCode: { not: 'GENERATOR_PAUSED' } }, { generatorPausedAt: null },
        { generatorPausedAt: { gte: new Date(now - PAUSED_GIVE_UP_MS) } }] },
] });

// When the marketing generator pause began, as recorded in the database: the earliest job still waiting for it.
// Every page (the account notice and each job's own status) uses this one start, so the times always agree.
export async function marketingPauseStart(now = Date.now()) {
    const first = await prisma.marketingJob.findFirst({ where: { status: 'PENDING', failureCode: 'GENERATOR_PAUSED',
        generatorPausedAt: { gte: new Date(now - PAUSED_GIVE_UP_MS) } }, orderBy: { generatorPausedAt: 'asc' }, select: { generatorPausedAt: true } });
    return first?.generatorPausedAt ?? null;
}

// The same for the vision lane: the earliest listing photo the worker put back for an AI refusal. Only photos still
// waiting for the worker count (a photo listed by hand meanwhile is never claimed), and only a recent marker: the
// worker retries every five minutes and clears it on the next claim.
export async function visionPauseStart(now = Date.now()): Promise<{ at: Date; cause: 'ALLOWANCE' | 'RATE_LIMIT' } | null> {
    const first = await prisma.listingMedia.findFirst({ where: { aiDraftStatus: 'PENDING', aiDraftError: { in: ['MINIMAX_QUOTA', 'MINIMAX_RATE_LIMIT'] },
        listingId: null, wishItemId: null, aiDraftUpdatedAt: { gte: new Date(now - PAUSED_GIVE_UP_MS) } },
        orderBy: { aiDraftUpdatedAt: 'asc' }, select: { aiDraftUpdatedAt: true, aiDraftError: true } });
    return first?.aiDraftUpdatedAt ? { at: first.aiDraftUpdatedAt, cause: first.aiDraftError === 'MINIMAX_RATE_LIMIT' ? 'RATE_LIMIT' : 'ALLOWANCE' } : null;
}

export function expirePausedMarketingJobs(where: Prisma.MarketingJobWhereInput = {}, now = Date.now()) {
    return prisma.marketingJob.updateMany({ where: { ...where, status: 'PENDING', failureCode: 'GENERATOR_PAUSED',
        generatorPausedAt: { lt: new Date(now - PAUSED_GIVE_UP_MS) } },
        data: { status: 'FAILED', workerLeaseId: null, failureCode: 'GENERATOR_UNAVAILABLE', claimableAfter: null } });
}
