import express from 'express';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';

// jest.loopback.js: a test server must never share a port with another program on this machine.
const listen = (server: http.Server, port: number, host?: string) => new Promise<AddressInfo>((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, host, () => resolve(server.address() as AddressInfo));
});
const close = (server: http.Server) => new Promise(resolve => server.close(resolve));

test('a server without a host listens on 127.0.0.1, and its port is known at once as supertest expects', async () => {
  const server = http.createServer();
  server.listen(0);
  expect(server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
  await close(server);
});

test('the port of another program on 127.0.0.1 is refused, not shared', async () => {
  const other = http.createServer((_req, res) => { res.statusCode = 404; res.end(); });
  const { port } = await listen(other, 0, '127.0.0.1');
  await expect(listen(http.createServer(), port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
  await close(other);
});

test('supertest still reaches the app', async () => {
  const app = express().get('/here', (_req, res) => { res.json({ ok: true }); });
  expect((await request(app).get('/here')).body).toEqual({ ok: true });
});
