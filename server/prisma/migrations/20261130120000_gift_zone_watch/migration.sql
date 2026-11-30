-- 贈物專區 and 贈物通知 (Hank 2026-11-30): the types a person follows, the gifts that arrived, and a push notice kind for them.
CREATE TABLE "GiftWatch" (
    "userId" INTEGER NOT NULL,
    "types" TEXT[],
    "email" BOOLEAN NOT NULL DEFAULT false,
    "pushedThrough" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailedThrough" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pushedAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GiftWatch_pkey" PRIMARY KEY ("userId")
);
CREATE TABLE "GiftArrival" (
    "productKey" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detailPath" TEXT NOT NULL,
    "productDate" TIMESTAMP(3) NOT NULL,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GiftArrival_pkey" PRIMARY KEY ("productKey")
);
CREATE INDEX "GiftArrival_arrivedAt_idx" ON "GiftArrival"("arrivedAt");
ALTER TABLE "GiftWatch" ADD CONSTRAINT "GiftWatch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PushOutbox" ADD COLUMN "giftKey" TEXT, ADD COLUMN "giftCount" INTEGER;
ALTER TABLE "PushOutbox" ADD CONSTRAINT "PushOutbox_giftKey_fkey" FOREIGN KEY ("giftKey") REFERENCES "GiftArrival"("productKey") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushOutbox" DROP CONSTRAINT "push_event_reference";
ALTER TABLE "PushOutbox" ADD CONSTRAINT "push_event_reference" CHECK (("kind"='CHAT' AND "messageId" IS NOT NULL AND "meetupId" IS NULL AND "inquiryId" IS NULL AND "giftKey" IS NULL) OR ("kind"='MEETUP' AND "meetupId" IS NOT NULL AND "messageId" IS NULL AND "inquiryId" IS NULL AND "giftKey" IS NULL) OR ("kind"='SOURCE_REPLY' AND "inquiryId" IS NOT NULL AND "messageId" IS NULL AND "meetupId" IS NULL AND "giftKey" IS NULL) OR ("kind"='GIFT' AND "giftKey" IS NOT NULL AND "giftCount" >= 1 AND "messageId" IS NULL AND "meetupId" IS NULL AND "inquiryId" IS NULL));
