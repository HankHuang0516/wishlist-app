import { Prisma } from '@prisma/client';
import prisma from './prisma';

// 2026-12-04: MiniMax refused every marketing image when purchased credits ran out, and each job failed. The worker now
// defers such a job: it goes back to the queue, may be claimed again after GENERATOR_RETRY_MS (held by the server, so a
// restarted worker cannot spin on it), and gives up PAUSED_GIVE_UP_MS after the pause first started. FAILED jobs are
// not counted against the seller's quota and a reserved paid use is returned.
export const GENERATOR_RETRY_MS = 5 * 60_000;
export const PAUSED_GIVE_UP_MS = 24 * 3_600_000;

export const claimableNow = (now = Date.now()): Prisma.MarketingJobWhereInput =>
    ({ OR: [{ claimableAfter: null }, { claimableAfter: { lte: new Date(now) } }] });

export function expirePausedMarketingJobs(where: Prisma.MarketingJobWhereInput = {}, now = Date.now()) {
    return prisma.marketingJob.updateMany({ where: { ...where, status: 'PENDING', failureCode: 'GENERATOR_PAUSED',
        generatorPausedAt: { lt: new Date(now - PAUSED_GIVE_UP_MS) } },
        data: { status: 'FAILED', workerLeaseId: null, failureCode: 'GENERATOR_UNAVAILABLE', claimableAfter: null } });
}
