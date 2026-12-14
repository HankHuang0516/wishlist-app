-- Per-worker MCP keys (dispatch #26 P1): hash only, scoped, prefix-limited, revocable.
CREATE TABLE "McpWorkerKey" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "scopes" TEXT[] NOT NULL,
    "archivePrefix" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    CONSTRAINT "McpWorkerKey_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "McpWorkerKey_name_key" ON "McpWorkerKey"("name");
CREATE UNIQUE INDEX "McpWorkerKey_keyHash_key" ON "McpWorkerKey"("keyHash");
CREATE INDEX "McpWorkerKey_revokedAt_idx" ON "McpWorkerKey"("revokedAt");

-- History records which worker key performed an operation (null = admin key).
ALTER TABLE "SourceLeadRecordEvent" ADD COLUMN "actorKeyId" TEXT;
CREATE INDEX "SourceLeadRecordEvent_actorKeyId_idx" ON "SourceLeadRecordEvent"("actorKeyId");
ALTER TABLE "SourceLeadRecordEvent" ADD CONSTRAINT "SourceLeadRecordEvent_actorKeyId_fkey"
    FOREIGN KEY ("actorKeyId") REFERENCES "McpWorkerKey"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
