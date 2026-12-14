import { createHash, randomBytes } from 'crypto';
import prisma from '../lib/prisma';

/**
 * Per-worker MCP keys (dispatch #26 P1).
 *
 * One key per muse/worker. Only the SHA-256 hash is stored; the raw key is
 * shown once at provisioning time (scripts/mcp-worker-key.cjs) and never
 * logged or committed. Each key carries scopes (draft/publish/withdraw) and
 * is limited to one platform archiveItemId prefix (e.g. "DC", "RT"), and can
 * be revoked individually.
 */
export const MCP_SCOPES = ['draft', 'publish', 'withdraw'] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export interface McpWorkerIdentity {
  id: string;
  name: string;
  scopes: string[];
  archivePrefix: string;
}

export interface McpKeyStore {
  findByHash(keyHash: string): Promise<{
    id: string;
    name: string;
    scopes: string[];
    archivePrefix: string;
    revokedAt: Date | null;
  } | null>;
  touch(id: string): Promise<void>;
}

export const hashWorkerKey = (rawKey: string): string =>
  createHash('sha256').update(rawKey, 'utf8').digest('hex');

/** Mint a new raw key. Caller stores only hashWorkerKey(raw) and shows raw once. */
export const mintWorkerKey = (): string =>
  `wmcp_${randomBytes(32).toString('base64url')}`;

const defaultStore: McpKeyStore = {
  async findByHash(keyHash) {
    return prisma.mcpWorkerKey.findUnique({ where: { keyHash } });
  },
  async touch(id) {
    await prisma.mcpWorkerKey
      .update({ where: { id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);
  },
};

/**
 * Resolve a presented key to a worker identity, or null when the key is
 * missing, unknown, or revoked. Unknown and revoked look identical to the
 * caller so key probing learns nothing.
 */
export async function authenticateWorkerKey(
  rawKey: unknown,
  store: McpKeyStore = defaultStore
): Promise<McpWorkerIdentity | null> {
  if (typeof rawKey !== 'string' || !rawKey || rawKey.length > 512) return null;
  const row = await store.findByHash(hashWorkerKey(rawKey));
  if (!row || row.revokedAt) return null;
  void store.touch(row.id);
  return {
    id: row.id,
    name: row.name,
    scopes: row.scopes.filter((s) => (MCP_SCOPES as readonly string[]).includes(s)),
    archivePrefix: row.archivePrefix,
  };
}

export const hasScope = (identity: McpWorkerIdentity, scope: McpScope): boolean =>
  identity.scopes.includes(scope);

/** A worker may only touch its own platform's archiveItemIds. */
export const prefixAllowed = (identity: McpWorkerIdentity, archiveItemId: unknown): boolean =>
  typeof archiveItemId === 'string' &&
  archiveItemId.length > identity.archivePrefix.length &&
  archiveItemId.startsWith(identity.archivePrefix);
