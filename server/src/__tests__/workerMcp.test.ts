import express from 'express';
import request from 'supertest';
import {
  authenticateWorkerKey,
  hashWorkerKey,
  type McpKeyStore,
  type McpWorkerIdentity,
} from '../mcp/workerKeys';
import {
  createWorkerMcpHandler,
  executeMcpTool,
  McpToolError,
  type RecordsClient,
} from '../mcp/workerMcp';

// Dispatch #26 P1: wrong keys, missing scopes and other platforms' prefixes
// must all be blocked before the records API is touched.
const RAW = 'wmcp_test-only-fake-key';
const identity = (scopes: string[]): McpWorkerIdentity => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'muse-test',
  scopes,
  archivePrefix: 'RT',
});

function fakeClient(records: Record<string, string> = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const client: RecordsClient = {
    findByArchiveItemId: async (actor, archiveItemId) => {
      calls.push(['find', actor, archiveItemId]);
      return { items: [] };
    },
    getById: async (actor, id) => {
      calls.push(['getById', actor, id]);
      return records[id] ? { archiveItemId: records[id] } : null;
    },
    save: async (actor, body) => {
      calls.push(['save', actor, body]);
      return { ok: true };
    },
    publish: async (actor, body) => {
      calls.push(['publish', actor, body]);
      return { ok: true };
    },
    withdraw: async (actor, id, body) => {
      calls.push(['withdraw', actor, id, body]);
      return { withdrawn: true };
    },
  };
  return { client, calls };
}

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'NO_ERROR';
  } catch (e) {
    return e instanceof McpToolError ? e.code : String(e);
  }
};

describe('worker key authentication', () => {
  const store = (revokedAt: Date | null): McpKeyStore => ({
    findByHash: async (keyHash) =>
      keyHash === hashWorkerKey(RAW)
        ? { id: identity([]).id, name: 'muse-test', scopes: ['draft'], archivePrefix: 'RT', revokedAt }
        : null,
    touch: async () => undefined,
  });

  it('accepts the right key and filters unknown scopes', async () => {
    const who = await authenticateWorkerKey(RAW, store(null));
    expect(who?.name).toBe('muse-test');
    expect(who?.scopes).toEqual(['draft']);
  });

  it('rejects a wrong key', async () => {
    expect(await authenticateWorkerKey('wmcp_wrong', store(null))).toBeNull();
    expect(await authenticateWorkerKey(undefined, store(null))).toBeNull();
    expect(await authenticateWorkerKey('', store(null))).toBeNull();
  });

  it('rejects a revoked key the same way', async () => {
    expect(await authenticateWorkerKey(RAW, store(new Date()))).toBeNull();
  });
});

describe('tool scope and prefix enforcement', () => {
  it('find_source_record is read-only and prefix-limited', async () => {
    const { client, calls } = fakeClient();
    await executeMcpTool(identity([]), client, 'find_source_record', { archiveItemId: 'RT123-01' });
    expect(calls).toEqual([['find', identity([]).id, 'RT123-01']]);
    expect(await code(executeMcpTool(identity(['draft']), client, 'find_source_record', { archiveItemId: 'DC123-01' })))
      .toBe('MCP_ARCHIVE_PREFIX_NOT_ALLOWED');
    expect(calls).toHaveLength(1);
  });

  it('save_source_drafts needs draft scope, own prefix, at most 20', async () => {
    const { client, calls } = fakeClient();
    const item = { archiveItemId: 'RT1-01', expectedRevision: 0, expectedStateHash: null, facts: {} };
    expect(await code(executeMcpTool(identity([]), client, 'save_source_drafts', { operationId: 'op-1', items: [item] })))
      .toBe('MCP_SCOPE_REQUIRED:draft');
    expect(await code(executeMcpTool(identity(['draft']), client, 'save_source_drafts', {
      operationId: 'op-1',
      items: [{ ...item, archiveItemId: 'DC1-01' }],
    }))).toBe('MCP_ARCHIVE_PREFIX_NOT_ALLOWED');
    expect(await code(executeMcpTool(identity(['draft']), client, 'save_source_drafts', {
      operationId: 'op-1',
      items: Array.from({ length: 21 }, (_, i) => ({ ...item, archiveItemId: `RT${i}-01` })),
    }))).toBe('ONE_TO_20_RECORDS_REQUIRED');
    expect(calls).toHaveLength(0);
    await executeMcpTool(identity(['draft']), client, 'save_source_drafts', { operationId: 'op-1', items: [item] });
    expect(calls[0][0]).toBe('save');
  });

  it('publish_source_records needs publish scope, reviewRef, confirm, own prefix', async () => {
    const { client, calls } = fakeClient({ 'rec-rt': 'RT9-01', 'rec-dc': 'DC9-01' });
    const item = { id: 'rec-rt', expectedRevision: 1, expectedStateHash: 'a'.repeat(64), pendingHash: 'b'.repeat(64), reviewRef: 'review:x' };
    const base = { operationId: 'op-2', confirmSourceReference: true, items: [item] };
    expect(await code(executeMcpTool(identity(['draft']), client, 'publish_source_records', base)))
      .toBe('MCP_SCOPE_REQUIRED:publish');
    expect(await code(executeMcpTool(identity(['publish']), client, 'publish_source_records', { ...base, confirmSourceReference: false })))
      .toBe('CONFIRM_SOURCE_REFERENCE_REQUIRED');
    expect(await code(executeMcpTool(identity(['publish']), client, 'publish_source_records', {
      ...base,
      items: [{ ...item, reviewRef: '' }],
    }))).toBe('REVIEW_REF_REQUIRED');
    expect(await code(executeMcpTool(identity(['publish']), client, 'publish_source_records', {
      ...base,
      items: [{ ...item, id: 'rec-dc' }],
    }))).toBe('MCP_ARCHIVE_PREFIX_NOT_ALLOWED');
    expect(calls.filter((c) => c[0] === 'publish')).toHaveLength(0);
    await executeMcpTool(identity(['publish']), client, 'publish_source_records', base);
    expect(calls.filter((c) => c[0] === 'publish')).toHaveLength(1);
  });

  it('withdraw_source_record needs withdraw scope, reason, own prefix', async () => {
    const { client, calls } = fakeClient({ 'rec-rt': 'RT9-01', 'rec-dc': 'DC9-01' });
    expect(await code(executeMcpTool(identity(['draft']), client, 'withdraw_source_record', { id: 'rec-rt', reasonRef: 'review:sold' })))
      .toBe('MCP_SCOPE_REQUIRED:withdraw');
    expect(await code(executeMcpTool(identity(['withdraw']), client, 'withdraw_source_record', { id: 'rec-rt', reasonRef: '' })))
      .toBe('REASON_REQUIRED');
    expect(await code(executeMcpTool(identity(['withdraw']), client, 'withdraw_source_record', { id: 'rec-dc', reasonRef: 'review:sold' })))
      .toBe('MCP_ARCHIVE_PREFIX_NOT_ALLOWED');
    expect(await code(executeMcpTool(identity(['withdraw']), client, 'withdraw_source_record', { id: 'missing', reasonRef: 'review:sold' })))
      .toBe('RECORD_NOT_FOUND');
    expect(calls.filter((c) => c[0] === 'withdraw')).toHaveLength(0);
    await executeMcpTool(identity(['withdraw']), client, 'withdraw_source_record', { id: 'rec-rt', reasonRef: 'review:sold' });
    expect(calls.filter((c) => c[0] === 'withdraw')).toHaveLength(1);
  });
});

describe('POST /mcp over Streamable HTTP', () => {
  const appWith = () => {
    const { client } = fakeClient();
    const app = express();
    app.post(
      '/mcp',
      express.json({ limit: '4mb' }),
      createWorkerMcpHandler({
        authenticate: async (raw) => (raw === RAW ? identity(['draft']) : null),
        client,
      })
    );
    return app;
  };
  const rpc = (method: string, params: unknown = {}) => ({
    jsonrpc: '2.0',
    id: 1,
    method,
    params,
  });
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };

  it('rejects missing and wrong keys with 401', async () => {
    const app = appWith();
    expect((await request(app).post('/mcp').set(headers).send(rpc('tools/list'))).status).toBe(401);
    expect(
      (await request(app).post('/mcp').set({ ...headers, authorization: 'Bearer wmcp_wrong' }).send(rpc('tools/list'))).status
    ).toBe(401);
  });

  it('initializes and lists the four tools with a valid key', async () => {
    const app = appWith();
    const auth = { ...headers, authorization: `Bearer ${RAW}` };
    const init = await request(app)
      .post('/mcp')
      .set(auth)
      .send(rpc('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'jest', version: '0.0.0' },
      }));
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('wishlist-worker-mcp');

    const list = await request(app).post('/mcp').set(auth).send(rpc('tools/list'));
    expect(list.status).toBe(200);
    expect(list.body.result.tools.map((t: { name: string }) => t.name)).toEqual([
      'find_source_record',
      'save_source_drafts',
      'publish_source_records',
      'withdraw_source_record',
    ]);
  });

  it('blocks a cross-prefix tool call over HTTP', async () => {
    const app = appWith();
    const res = await request(app)
      .post('/mcp')
      .set({ ...headers, authorization: `Bearer ${RAW}` })
      .send(rpc('tools/call', {
        name: 'find_source_record',
        arguments: { archiveItemId: 'DC123-01' },
      }));
    expect(res.status).toBe(200);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toContain('MCP_ARCHIVE_PREFIX_NOT_ALLOWED');
  });
});
