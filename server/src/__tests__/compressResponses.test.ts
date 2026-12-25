import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import express from 'express';
import request from 'supertest';
import { clientFiles } from '../lib/clientFiles';
import { compressResponses } from '../middleware/compressResponses';

const list = { items: Array.from({ length: 60 }, (_, i) => ({ key: `item-${i}`, title: '二手書 第一版', price: i, description: '九成新，可面交。'.repeat(12) })) };
const text = JSON.stringify(list);
// Bytes that would shrink a lot, so that a photo or video going through the compressor could not be missed.
const media = Buffer.alloc(20_000, 7);

let root: string, server: http.Server, port: number;
beforeAll(done => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wishlist-compress-test-'));
  fs.mkdirSync(path.join(root, 'assets'));
  fs.writeFileSync(path.join(root, 'assets/index-AbCd1234.js'), 'export const a = 1;\n'.repeat(500));
  fs.writeFileSync(path.join(root, 'photo.webp'), media);
  const app = express();
  app.use(compressResponses());
  app.get('/api/list', (_req, res) => { res.json(list); });
  app.get('/api/small', (_req, res) => { res.json({ ok: true }); });
  app.get('/media/:type/:sub', (req, res) => { res.type(`${req.params.type}/${req.params.sub}`).send(media); });
  app.get('/photo-stream', (_req, res) => { res.type('image/webp'); fs.createReadStream(path.join(root, 'photo.webp')).pipe(res); });
  // Neither of these two ends by itself: the reader must have what was written so far.
  app.get('/events', (_req, res) => { res.type('text/event-stream'); res.write('data: first\n\n'); });
  app.use(clientFiles(root));
  server = app.listen(0, '127.0.0.1', () => { port = (server.address() as AddressInfo).port; done(); });
});
afterAll(done => { fs.rmSync(root, { recursive: true, force: true }); server.closeAllConnections(); server.close(done); });

/** The answer exactly as it travels; supertest would unpack it. */
function raw(url: string, headers: Record<string, string> = {}, method = 'GET'): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path: url, method, headers }, res => {
      const parts: Buffer[] = [];
      res.on('data', part => parts.push(part)).on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject).end();
  });
}

it('a list and a script leave smaller and unpack to the same bytes', async () => {
  const gzip = await raw('/api/list', { 'accept-encoding': 'gzip' });
  expect(gzip.headers['content-encoding']).toBe('gzip');
  expect(gzip.headers.vary).toMatch(/accept-encoding/i);
  expect(gzip.body.length).toBeLessThan(Buffer.byteLength(text) / 4);
  expect(gunzipSync(gzip.body).toString()).toBe(text);
  const brotli = await raw('/api/list', { 'accept-encoding': 'gzip, deflate, br' });
  expect(brotli.headers['content-encoding']).toBe('br');
  expect(brotliDecompressSync(brotli.body).toString()).toBe(text);
  const script = await raw('/assets/index-AbCd1234.js', { 'accept-encoding': 'gzip' });
  expect(gunzipSync(script.body)).toEqual(fs.readFileSync(path.join(root, 'assets/index-AbCd1234.js')));
  expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable');
});

it('a reader that accepts nothing, a short answer and HEAD get what they got before', async () => {
  const plain = await raw('/api/list');
  expect([plain.headers['content-encoding'], plain.body.toString()]).toEqual([undefined, text]);
  expect((await raw('/api/small', { 'accept-encoding': 'gzip' })).headers['content-encoding']).toBeUndefined();
  expect((await raw('/api/list', { 'accept-encoding': 'gzip' }, 'HEAD')).headers['content-encoding']).toBeUndefined();
});

it.each(['image/webp', 'image/jpeg', 'image/png', 'video/mp4', 'font/woff2'])('%s is not compressed again', async type => {
  const answer = await raw(`/media/${type}`, { 'accept-encoding': 'gzip, br' });
  expect([answer.headers['content-encoding'], answer.headers['content-length']]).toEqual([undefined, String(media.length)]);
  expect(answer.body.equals(media)).toBe(true);
});

it('a photo sent as a stream arrives whole', async () => {
  const answer = await raw('/photo-stream', { 'accept-encoding': 'gzip, br' });
  expect(answer.headers['content-encoding']).toBeUndefined();
  expect(answer.body.equals(media)).toBe(true);
});

it('an event stream reaches the reader while it is still open', async () => {
  const first = await new Promise<{ encoding?: string; data: string }>((resolve, reject) => {
    const ask = http.get({ host: '127.0.0.1', port, path: '/events', headers: { 'accept-encoding': 'gzip, br' } }, res => {
      res.once('data', data => { resolve({ encoding: res.headers['content-encoding'], data: String(data) }); ask.destroy(); });
    }).on('error', reject);
  });
  expect(first).toEqual({ encoding: undefined, data: 'data: first\n\n' });
});

it('part of a file is the bytes that were asked for', async () => {
  const answer = await raw('/assets/index-AbCd1234.js', { 'accept-encoding': 'gzip', range: 'bytes=0-1999' });
  expect([answer.status, answer.headers['content-encoding'], answer.headers['content-range']]).toEqual([206, undefined, 'bytes 0-1999/10000']);
  expect(answer.body).toEqual(fs.readFileSync(path.join(root, 'assets/index-AbCd1234.js')).subarray(0, 2000));
});

it('an unchanged list is still answered with 304', async () => {
  const { etag } = (await request(server).get('/api/list')).headers;
  expect((await raw('/api/list', { 'accept-encoding': 'gzip', 'if-none-match': etag })).status).toBe(304);
});

it('the server compresses before any route answers', () => {
  const source = fs.readFileSync(path.join(__dirname, '../index.ts'), 'utf8');
  const at = source.indexOf('app.use(compressResponses());');
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(source.search(/app\.(use|get|post|all)\((\.\.\.|'|accountReadBudget)/));
});
