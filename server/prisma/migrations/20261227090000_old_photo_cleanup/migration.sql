-- What the daily check found for a deleted account's old photo, when, and when it was settled.
ALTER TABLE "LegacyAssetErasureTask" ADD COLUMN "outcome" VARCHAR(16);
ALTER TABLE "LegacyAssetErasureTask" ADD COLUMN "checkedAt" TIMESTAMP(3);
ALTER TABLE "LegacyAssetErasureTask" ADD COLUMN "doneAt" TIMESTAMP(3);
