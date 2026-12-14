import type { Request, RequestHandler, Response } from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  authenticateWorkerKey,
  hasScope,
  prefixAllowed,
  type McpScope,
  type McpWorkerIdentity,
} from './workerKeys';

/**
 * Remote MCP endpoint for platform workers (dispatch #26 P1).
 *
 * Streamable HTTP at POST /mcp, stateless. Every request must carry a
 * per-worker key (Authorization: Bearer <key> or x-mcp-key); the key decides
 * scopes (draft/publish/withdraw) and the single archiveItemId prefix the
 * worker may touch. Tools wrap the existing source-lead-admin records API:
 * the worker key never reaches that API — this process calls it over
 * loopback with the server-held admin key and an x-mcp-actor-key-id header
 * so record history shows which worker key acted.
 */

export interface RecordsClient {
  /** GET /api/source-lead-admin/records?archiveItemId= */
  findByArchiveItemId(actorKeyId: string, archiveItemId: string): Promise<unknown>;
  /** GET /api/source-lead-admin/records/:id (for prefix checks by record id) */
  getById(actorKeyId: string, id: string): Promise<{ archiveItemId?: unknown } | null>;
  /** POST /api/source-lead-admin/records/save */
  save(actorKeyId: string, body: unknown): Promise<unknown>;
  /** POST /api/source-lead-admin/records/publish */
  publish(actorKeyId: string, body: unknown): Promise<unknown>;
  /** POST /api/source-lead-admin/:id/withdraw */
  withdraw(actorKeyId: string, id: string, body: unknown): Promise<unknown>;
}

export class McpToolError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new McpToolError('INVALID_ARGUMENTS');
  return v as Record<string, unknown>;
};

function requireScope(identity: McpWorkerIdentity, scope: McpScope): void {
  if (!hasScope(identity, scope)) throw new McpToolError(`MCP_SCOPE_REQUIRED:${scope}`);
}

function requirePrefix(identity: McpWorkerIdentity, archiveItemId: unknown): string {
  if (!prefixAllowed(identity, archiveItemId)) {
    throw new McpToolError('MCP_ARCHIVE_PREFIX_NOT_ALLOWED');
  }
  return archiveItemId as string;
}

async function requireRecordPrefix(
  identity: McpWorkerIdentity,
  client: RecordsClient,
  id: unknown
): Promise<string> {
  if (typeof id !== 'string' || !id) throw new McpToolError('INVALID_ARGUMENTS');
  const record = await client.getById(identity.id, id);
  if (!record) throw new McpToolError('RECORD_NOT_FOUND');
  requirePrefix(identity, record.archiveItemId);
  return id;
}

/** Execute one tool call for an authenticated worker. Exported for tests. */
export async function executeMcpTool(
  identity: McpWorkerIdentity,
  client: RecordsClient,
  name: string,
  rawArgs: unknown
): Promise<unknown> {
  const args = object(rawArgs ?? {});
  switch (name) {
    case 'find_source_record': {
      // Read-only; any valid worker key may look up its own platform's records.
      const archiveItemId = requirePrefix(identity, args.archiveItemId);
      return client.findByArchiveItemId(identity.id, archiveItemId);
    }
    case 'save_source_drafts': {
      requireScope(identity, 'draft');
      const items = args.items;
      if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
        throw new McpToolError('ONE_TO_20_RECORDS_REQUIRED');
      }
      for (const item of items) requirePrefix(identity, object(item).archiveItemId);
      return client.save(identity.id, { operationId: args.operationId, items });
    }
    case 'publish_source_records': {
      requireScope(identity, 'publish');
      if (args.confirmSourceReference !== true) {
        throw new McpToolError('CONFIRM_SOURCE_REFERENCE_REQUIRED');
      }
      const items = args.items;
      if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
        throw new McpToolError('ONE_TO_20_REVIEWED_REFERENCES_REQUIRED');
      }
      for (const item of items) {
        const row = object(item);
        if (typeof row.reviewRef !== 'string' || !row.reviewRef) {
          throw new McpToolError('REVIEW_REF_REQUIRED');
        }
        await requireRecordPrefix(identity, client, row.id);
      }
      return client.publish(identity.id, {
        operationId: args.operationId,
        items,
        confirmSourceReference: true,
      });
    }
    case 'withdraw_source_record': {
      requireScope(identity, 'withdraw');
      if (typeof args.reasonRef !== 'string' || !args.reasonRef) {
        throw new McpToolError('REASON_REQUIRED');
      }
      const id = await requireRecordPrefix(identity, client, args.id);
      return client.withdraw(identity.id, id, { reasonRef: args.reasonRef });
    }
    default:
      throw new McpToolError('UNKNOWN_TOOL');
  }
}

export const MCP_TOOLS = [
  {
    name: 'find_source_record',
    description:
      'Read-only lookup of one source record by archiveItemId (own platform prefix only). Returns the records API response ({items, nextCursor}).',
    inputSchema: {
      type: 'object',
      properties: { archiveItemId: { type: 'string' } },
      required: ['archiveItemId'],
    },
  },
  {
    name: 'save_source_drafts',
    description:
      'Save up to 20 source record drafts (draft scope, own prefix only). Body mirrors POST /api/source-lead-admin/records/save: operationId plus items with archiveItemId, expectedRevision, expectedStateHash, facts.',
    inputSchema: {
      type: 'object',
      properties: {
        operationId: { type: 'string' },
        items: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object' } },
      },
      required: ['operationId', 'items'],
    },
  },
  {
    name: 'publish_source_records',
    description:
      'Publish up to 20 reviewed source records (publish scope, own prefix only). Each item needs id, expectedRevision, expectedStateHash, pendingHash and reviewRef; confirmSourceReference must be true.',
    inputSchema: {
      type: 'object',
      properties: {
        operationId: { type: 'string' },
        confirmSourceReference: { type: 'boolean' },
        items: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object' } },
      },
      required: ['operationId', 'confirmSourceReference', 'items'],
    },
  },
  {
    name: 'withdraw_source_record',
    description:
      'Withdraw one source record by record id (withdraw scope, own prefix only). reasonRef is required and recorded in history.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        reasonRef: { type: 'string' },
      },
      required: ['id', 'reasonRef'],
    },
  },
] as const;

/**
 * Default records client: loopback HTTP to this same process, authenticated
 * with the server-held admin key. The actor header is only trusted together
 * with that admin key (see sourceLeadRecordRoutes).
 */
export function createLoopbackRecordsClient(
  baseUrl: string = process.env.MCP_INTERNAL_BASE_URL ||
    `http://127.0.0.1:${process.env.PORT || '8000'}`,
  adminKey: string | undefined = process.env.ADMIN_API_KEY,
  fetchImpl: typeof fetch = fetch
): RecordsClient {
  const call = async (
    actorKeyId: string,
    method: string,
    path: string,
    body?: unknown
  ): Promise<unknown> => {
    if (!adminKey) throw new McpToolError('MCP_ADMIN_KEY_NOT_CONFIGURED');
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-admin-key': adminKey,
        'x-mcp-actor-key-id': actorKeyId,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }
    if (!res.ok) {
      const code =
        parsed && typeof parsed === 'object' && 'errorCode' in parsed
          ? String((parsed as { errorCode: unknown }).errorCode)
          : `RECORDS_API_${res.status}`;
      throw new McpToolError(code);
    }
    return parsed;
  };
  return {
    findByArchiveItemId: (actor, archiveItemId) =>
      call(actor, 'GET', `/api/source-lead-admin/records?archiveItemId=${encodeURIComponent(archiveItemId)}`),
    getById: async (actor, id) => {
      try {
        return (await call(
          actor,
          'GET',
          `/api/source-lead-admin/records/${encodeURIComponent(id)}`
        )) as { archiveItemId?: unknown };
      } catch (e) {
        if (e instanceof McpToolError && e.code === 'RECORDS_API_404') return null;
        throw e;
      }
    },
    save: (actor, body) => call(actor, 'POST', '/api/source-lead-admin/records/save', body),
    publish: (actor, body) => call(actor, 'POST', '/api/source-lead-admin/records/publish', body),
    withdraw: (actor, id, body) =>
      call(actor, 'POST', `/api/source-lead-admin/${encodeURIComponent(id)}/withdraw`, body),
  };
}

export interface WorkerMcpOptions {
  authenticate?: (rawKey: unknown) => Promise<McpWorkerIdentity | null>;
  client?: RecordsClient;
}

const presentedKey = (req: Request): unknown => {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7);
  return req.headers['x-mcp-key'];
};

/** Express handler for POST /mcp (stateless Streamable HTTP). */
export function createWorkerMcpHandler(options: WorkerMcpOptions = {}): RequestHandler {
  const authenticate = options.authenticate ?? ((raw) => authenticateWorkerKey(raw));
  const client = options.client ?? createLoopbackRecordsClient();
  return async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    let identity: McpWorkerIdentity | null = null;
    try {
      identity = await authenticate(presentedKey(req));
    } catch {
      identity = null;
    }
    if (!identity) {
      return res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'MCP_WORKER_KEY_REQUIRED' },
        id: null,
      });
    }
    const server = new Server(
      { name: 'wishlist-worker-mcp', version: '1.0.0' },
      { capabilities: { tools: {} } }
    );
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: MCP_TOOLS as unknown as Array<Record<string, unknown>>,
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      try {
        const result = await executeMcpTool(
          identity as McpWorkerIdentity,
          client,
          request.params.name,
          request.params.arguments
        );
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (e) {
        const code = e instanceof McpToolError ? e.code : 'MCP_TOOL_FAILED';
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ errorCode: code }) }],
        };
      }
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'MCP_INTERNAL_ERROR' },
          id: null,
        });
      }
    }
  };
}
