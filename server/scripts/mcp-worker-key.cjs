#!/usr/bin/env node
/**
 * Provision / revoke per-worker MCP keys (dispatch #26 P1).
 *
 *   node scripts/mcp-worker-key.cjs create --name muse-5 --prefix RT --scopes draft,publish,withdraw
 *   node scripts/mcp-worker-key.cjs revoke --name muse-5
 *   node scripts/mcp-worker-key.cjs list
 *
 * The raw key is printed exactly once on create; only its SHA-256 hash is
 * stored. Hand the raw key to that worker through the secure vault — never
 * paste it into chat, Slack, or a commit. Run against the intended database
 * only (DATABASE_URL decides where this writes).
 */
const { createHash, randomBytes } = require('crypto');
const { PrismaClient } = require('@prisma/client');

const SCOPES = ['draft', 'publish', 'withdraw'];
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const command = process.argv[2];
  const prisma = new PrismaClient();
  try {
    if (command === 'create') {
      const name = arg('name');
      const prefix = arg('prefix');
      const scopes = (arg('scopes') || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!name || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error('--name required (letters/digits/-/_)');
      if (!prefix || !/^[A-Z]{1,8}$/.test(prefix)) throw new Error('--prefix required (uppercase archiveItemId prefix, e.g. RT)');
      if (!scopes.length || scopes.some((s) => !SCOPES.includes(s))) {
        throw new Error(`--scopes must be a comma list from: ${SCOPES.join(',')}`);
      }
      const rawKey = `wmcp_${randomBytes(32).toString('base64url')}`;
      const keyHash = createHash('sha256').update(rawKey, 'utf8').digest('hex');
      const row = await prisma.mcpWorkerKey.create({
        data: { name, keyHash, scopes, archivePrefix: prefix },
      });
      console.log(JSON.stringify({ id: row.id, name, archivePrefix: prefix, scopes }));
      console.log('RAW KEY (shown once, store in secure vault):');
      console.log(rawKey);
    } else if (command === 'revoke') {
      const name = arg('name');
      if (!name) throw new Error('--name required');
      const row = await prisma.mcpWorkerKey.update({
        where: { name },
        data: { revokedAt: new Date() },
      });
      console.log(JSON.stringify({ id: row.id, name, revokedAt: row.revokedAt }));
    } else if (command === 'list') {
      const rows = await prisma.mcpWorkerKey.findMany({
        select: { id: true, name: true, scopes: true, archivePrefix: true, createdAt: true, revokedAt: true, lastUsedAt: true },
        orderBy: { createdAt: 'asc' },
      });
      console.log(JSON.stringify(rows, null, 2));
    } else {
      throw new Error('usage: mcp-worker-key.cjs create|revoke|list [--name X] [--prefix RT] [--scopes draft,publish,withdraw]');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
