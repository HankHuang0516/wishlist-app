-- 行銷生圖暫停 (2026-12-04): MiniMax refused images when purchased credits ran out and every job failed. A job the worker
-- defers for lack of generator capacity keeps when the pause first started (the job gives up a day later, not a day after
-- it was created) and when it may be claimed again (the five-minute wait holds even if the worker restarts).
ALTER TABLE "MarketingJob" ADD COLUMN "generatorPausedAt" TIMESTAMP(3),
    ADD COLUMN "claimableAfter" TIMESTAMP(3);
-- A job deferred before these columns existed starts its pause at its last update and may be claimed five minutes later.
UPDATE "MarketingJob" SET "generatorPausedAt" = "updatedAt", "claimableAfter" = "updatedAt" + INTERVAL '5 minutes'
    WHERE "status" = 'PENDING' AND "failureCode" = 'GENERATOR_PAUSED' AND "generatorPausedAt" IS NULL;
