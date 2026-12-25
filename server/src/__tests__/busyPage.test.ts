import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { once } from 'node:events';
import express from 'express';
import request from 'supertest';
import { websiteRateLimits } from '../middleware/websiteRateLimits';

// Seen on production, 2026-12-25 11:23: somebody opened /explore while their address was over a limit, and the whole page was one line
// of JSON with no title and no way back but guessing when to reload.
const OPEN = { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate' };
const ZH = { ...OPEN, 'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8' }, EN = { ...OPEN, 'Accept-Language': 'en-US,en;q=0.9' };
let buildRoot: string, server: Server;
async function site(...limits: unknown[]) {
  const app = express();
  app.use(...(websiteRateLimits as (...given: unknown[]) => express.RequestHandler[])(buildRoot, ...limits));
  app.use((_req, res) => { res.type('html').send('<!doctype html><title>Wishlist.ai</title><div id="root"></div>'); });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
beforeEach(() => {
  buildRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wishlist-busy-page-test-'));
  fs.mkdirSync(path.join(buildRoot, 'assets'));
  for (const file of ['index.html', 'sw.js', 'logo.png', 'assets/index-AbCd1234.js']) fs.writeFileSync(path.join(buildRoot, file), 'synthetic fixture');
});
afterEach(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(buildRoot, { recursive: true, force: true }); });

const refresh = (page: request.Response) => Number(/<meta http-equiv="refresh" content="(\d+)">/.exec(page.text)?.[1]);

it('a page opened over the limit is a readable page that reloads itself, not a line of JSON', async () => {
  const a = await site();
  for (let i = 0; i < 7000; i++) if ((await request(a).get('/assets/index-AbCd1234.js')).status === 429) break;
  const page = await request(a).get('/explore').set(ZH);
  expect(page.status).toBe(429);
  expect(page.headers['content-type']).toMatch(/^text\/html/);
  expect(page.text).toContain('現在很多人在看');
  expect(page.text).not.toMatch(/RATE_LIMIT|"error"/);
}, 60_000);

describe.each([
  ['too many pages', { pages: 1 }, '/explore', '/explore'],
  ['files used up, so the page would stay white', { files: 1 }, '/assets/index-AbCd1234.js', '/explore'],
  ['an address the site does not have', { data: 1 }, '/no-such-page', '/no-such-page'],
])('held back by %s', (_why, limits, spend, open) => {
  it('says when it will open, in the language of the browser, and reloads once, not before the limit allows it', async () => {
    const a = await site(limits);
    expect((await request(a).get(spend).set(ZH)).status).toBe(200);
    const [zh, en] = [await request(a).get(open).set(ZH), await request(a).get(open).set(EN)];
    for (const page of [zh, en]) {
      expect([page.status, page.headers['cache-control']]).toEqual([429, 'no-store']);
      expect(page.headers['content-type']).toMatch(/^text\/html/);
      expect(page.headers.vary).toMatch(/Accept-Language/);
      expect(page.text).not.toMatch(/RATE_LIMIT|"error"|稍後再試|try again later/);
      // One reload, by the browser itself, at the time the answer names: the script counts down and never loads anything.
      expect(refresh(page)).toBe(Number(page.headers['retry-after']));
      expect(refresh(page)).toBeGreaterThanOrEqual('pages' in limits ? 50 : 880);
      expect(refresh(page)).toBeLessThanOrEqual(('pages' in limits ? 60 : 900) + 5);
      expect(page.text).not.toMatch(/location|fetch\(|XMLHttpRequest/);
    }
    expect(zh.text).toContain('<html lang="zh-Hant">'); expect(zh.text).toContain('<h1>現在很多人在看</h1>');
    expect(zh.text).toMatch('pages' in limits ? /<p id="left">\d+ 秒後會自動重新整理/ : /<p id="left">大約 15 分鐘後會自動重新整理/);
    expect(en.text).toContain('<html lang="en">'); expect(en.text.replace(/<script>[^]*<\/script>/, '')).not.toMatch(/[一-鿿]/);
  });
});

it('opens again when the time it named has come, also when nothing read a file in between', async () => {
  const now = jest.spyOn(Date, 'now'), start = 1_800_000_000_000;
  now.mockReturnValue(start);
  const a = await site({ files: 1 });
  try {
    await request(a).get('/assets/index-AbCd1234.js');
    const held = await request(a).get('/explore').set(ZH);
    expect(held.status).toBe(429);
    now.mockReturnValue(start + refresh(held) * 1000);
    expect((await request(a).get('/explore').set(ZH)).status).toBe(200);
  } finally { now.mockRestore(); }
});

it('only somebody opening a page gets the page: the API, scripts, pictures and link previews get the JSON as before', async () => {
  const a = await site({ data: 1, pages: 1, files: 1 });
  for (const path of ['/api/discovery', '/explore', '/sw.js']) await request(a).get(path);
  const json = { error: '請求過於頻繁，請稍後再試。(Too many requests, please try again later.)', errorCode: 'RATE_LIMIT_EXCEEDED' };
  for (const [path, headers] of [['/api/discovery', OPEN], ['/api/discovery', { Accept: 'application/json' }], ['/mcp', OPEN], ['/explore', { Accept: '*/*' }],
    ['/sw.js', { Accept: '*/*', 'Sec-Fetch-Dest': 'serviceworker' }], ['/assets/index-AbCd1234.js', { Accept: 'text/html', 'Sec-Fetch-Dest': 'script' }]] as [string, Record<string, string>][]) {
    const answer = await request(a).get(path).set(headers);
    expect([path, answer.status, answer.body]).toEqual([path, 429, json]);
    expect(Number(answer.headers['retry-after'])).toBeGreaterThan(0);
  }
  expect((await request(a).post('/explore').set(OPEN)).body).toEqual(json);
  // A browser from before Sec-Fetch-Dest (iOS 16.3 and older) asks for HTML by name.
  expect((await request(a).get('/explore').set('Accept', OPEN.Accept)).headers['content-type']).toMatch(/^text\/html/);
});

it('every page of the site is counted as a page, except the two kinds that keep the tighter budget', async () => {
  const routes = [...fs.readFileSync(path.join(__dirname, '../../../client/src/App.tsx'), 'utf8').matchAll(/<Route path="([^"]+)" element=\{<(\w+) \/>\}/g)].map(match => match[1]).filter(route => route !== '*');
  expect(routes.length).toBeGreaterThan(40);
  const id = '11111111-1111-4111-8111-111111111111';
  const sample = (route: string) => '/' + route.replace(':kind', 'source').replace(/^(listings|products\/source|manage\/source-items)\/:id/, '$1/' + id).replace(/:(?:id|userId|token)/, '12');
  const a = await site(), tighter: string[] = [];
  for (const route of ['', ...routes]) if ((await request(a).get(sample(route))).headers['ratelimit-policy'] !== '120;w=60') tighter.push(route);
  expect(tighter).toEqual(['manage/source-evidence', 'manage/login', 'manage/source-items', 'manage/source-items/new', 'manage/source-items/:id', 'shared-wishes/:token']);
});
