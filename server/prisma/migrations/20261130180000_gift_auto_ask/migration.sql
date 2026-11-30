-- 新贈物自動代問 and the gift round notice (Hank 2026-11-30): auto-ask settings, how many asks a gift notice reports,
-- and the GIFT_ROUND push kind bound to the buyer's inquiry room.
ALTER TABLE "GiftWatch" ADD COLUMN "autoAsk" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "askText" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "askPerDay" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "askedThrough" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "askDay" TEXT,
    ADD COLUMN "askCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GiftWatch" ADD CONSTRAINT "gift_ask_per_day" CHECK ("askPerDay" BETWEEN 1 AND 3 AND "askCount" >= 0);
ALTER TABLE "PushOutbox" ADD COLUMN "giftAsked" INTEGER;
ALTER TABLE "PushOutbox" DROP CONSTRAINT "push_event_reference";
ALTER TABLE "PushOutbox" ADD CONSTRAINT "push_event_reference" CHECK (("kind"='CHAT' AND "messageId" IS NOT NULL AND "meetupId" IS NULL AND "inquiryId" IS NULL AND "giftKey" IS NULL) OR ("kind"='MEETUP' AND "meetupId" IS NOT NULL AND "messageId" IS NULL AND "inquiryId" IS NULL AND "giftKey" IS NULL) OR ("kind" IN ('SOURCE_REPLY','GIFT_ROUND') AND "inquiryId" IS NOT NULL AND "messageId" IS NULL AND "meetupId" IS NULL AND "giftKey" IS NULL) OR ("kind"='GIFT' AND "giftKey" IS NOT NULL AND "giftCount" >= 1 AND "messageId" IS NULL AND "meetupId" IS NULL AND "inquiryId" IS NULL));
