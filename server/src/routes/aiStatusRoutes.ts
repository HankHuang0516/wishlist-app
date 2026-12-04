import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { aiLaneNotice } from '../lib/aiQueueStatus';
import { listingAiEnabledFor, minimaxWishUserIds } from '../lib/minimaxWorkerAuth';
import { marketingEnabledFor } from '../lib/marketingAssistantAccess';
import { PAUSED_GIVE_UP_MS } from '../lib/marketingGeneratorPause';

// What the AI features that run on the Mac worker look like right now, for this account (Hank 2026-12-04: when the AI
// allowance runs out, the person must see it on the screen where they press, before they press). Each feature is null
// when it is running normally or not open to this account; otherwise { state PAUSED|OFFLINE, since, until }.
const router = Router();

router.get('/status', authenticateToken, async (req: AuthRequest, res: Response) => {
    if (!req.user) return res.status(401).json({ error: '請先登入' });
    res.set('Cache-Control', 'private, no-store');
    const userId = req.user.id;
    try {
        const vision = minimaxWishUserIds().includes(userId) || listingAiEnabledFor(userId);
        const [photoPause, marketingPause] = await Promise.all([
            vision ? prisma.listingMedia.findFirst({ where: { aiDraftStatus: 'PENDING', aiDraftError: 'MINIMAX_QUOTA' },
                orderBy: { aiDraftUpdatedAt: 'asc' }, select: { aiDraftUpdatedAt: true } }) : null,
            marketingEnabledFor(userId) ? prisma.marketingJob.findFirst({ where: { status: 'PENDING', failureCode: 'GENERATOR_PAUSED',
                generatorPausedAt: { gte: new Date(Date.now() - PAUSED_GIVE_UP_MS) } }, orderBy: { generatorPausedAt: 'asc' },
                select: { generatorPausedAt: true } }) : null,
        ]);
        const visionNotice = vision ? aiLaneNotice('vision', photoPause?.aiDraftUpdatedAt ?? null) : null;
        return res.json({
            wishPhoto: minimaxWishUserIds().includes(userId) ? visionNotice : null,
            listingPhoto: listingAiEnabledFor(userId) ? visionNotice : null,
            marketing: marketingEnabledFor(userId) ? aiLaneNotice('marketing', marketingPause?.generatorPausedAt ?? null) : null,
        });
    } catch { return res.status(503).json({ error: 'AI 狀態暫時讀不到', errorCode: 'AI_STATUS_UNAVAILABLE' }); }
});

export default router;
