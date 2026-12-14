import fs from 'fs';
import path from 'path';

// Dispatch #26 P0: the legacy stdio MCP must not expose site-wide data or
// accept an arbitrary userId, and the AI guide must not tell agents to ask
// users for their phone number / password.
const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8');

describe('legacy MCP disabled (P0)', () => {
  const legacy = read('../mcp/index.ts');

  it('does not expose wishlist://all or any resource/tool handlers', () => {
    expect(legacy).not.toContain('wishlist://all');
    expect(legacy).not.toContain('ListResourcesRequestSchema');
    expect(legacy).not.toContain('CallToolRequestSchema');
    expect(legacy).not.toContain('StdioServerTransport');
  });

  it('does not touch the database or accept a userId', () => {
    expect(legacy).not.toContain('prisma');
    expect(legacy).not.toMatch(/userId\s*[:}]/);
  });

  it('exits instead of serving', () => {
    expect(legacy).toContain('process.exit(1)');
  });
});

describe('ai-guide does not ask for passwords (P0)', () => {
  const guide = JSON.parse(read('../../public/ai-guide.json'));
  const text = JSON.stringify(guide).toLowerCase();

  it('has no credential login flow', () => {
    expect(text).not.toContain('/api/auth/login');
    expect(text).not.toContain('phonenumber');
    expect(guide.authentication_flow.step_1_login).toBeUndefined();
  });

  it('points at OAuth / personal API key instead', () => {
    expect(text).toContain('oauth');
    expect(text).toContain('personal api key');
    expect(text).toContain('never ask the user');
  });

  it('inline /api/ai-guide in index.ts also drops the password flow', () => {
    const index = read('../index.ts');
    expect(index).not.toContain('告訴 AI 你的手機號碼和密碼');
    expect(index).not.toContain('step_1_ask_user');
    expect(index).not.toContain('用用戶提供的帳密登入');
  });
});
