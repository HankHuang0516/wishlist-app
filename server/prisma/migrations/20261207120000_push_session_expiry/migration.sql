-- When the sign-in that registered a push device ends; notices stop after it.
ALTER TABLE "PushDevice" ADD COLUMN "sessionExpiresAt" TIMESTAMP(3);
-- Existing registrations did not record it. Every App sign-in lasts 7 days, so any still-valid one ends within 7 days
-- from now; keep them for that long (the App records the real end the next time it opens) rather than cut them off.
UPDATE "PushDevice" SET "sessionExpiresAt" = NOW() + INTERVAL '7 days' WHERE "expoPushToken" IS NOT NULL;
