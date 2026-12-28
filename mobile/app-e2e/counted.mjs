// The test phone reaches the published site through here, so that its requests are counted and never exceed the limit.
// Answers pass unchanged; every other address is only tunnelled.
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer, request as plain } from 'node:http';
import https from 'node:https';
import { connect } from 'node:net';
import path from 'node:path';

const MINUTE = 60000, LIMIT = 20;
// Photos leave room for the answers the App waits for: it gives up on those after 15 seconds.
// Of the photos the large ones go first, since a page is judged by them and an iPhone gives up after 60 seconds.
const PHOTOS = 18, SMALL = 12;

export async function startCounted({ certificate, hosts, port, log }) {
  const sent = [], answers = [], photos = [], small = [];
  let timer;
  const recent = () => { const since = Date.now() - MINUTE; return sent.filter(time => time > since).length; };
  const next = () => {
    clearTimeout(timer);
    for (;;) {
      const used = recent(), turn = used < LIMIT && answers.length ? answers : used < PHOTOS && photos.length ? photos : used < SMALL && small.length ? small : null;
      if (!turn) break;
      sent.push(Date.now()); turn.shift()();
    }
    if (answers.length || photos.length || small.length) timer = setTimeout(next, 500);
  };
  /** Resolves when one more request may be sent. */
  const take = (queue = answers, gone) => new Promise(done => { queue.push(done); gone?.(() => { const at = queue.indexOf(done); if (at >= 0) queue.splice(at, 1); }); next(); });
  const agent = new https.Agent({ keepAlive: true });
  const site = https.createServer({ key: readFileSync(path.join(certificate, 'server.key')), cert: readFileSync(path.join(certificate, 'server.crt')) }, async (incoming, answer) => {
    const asked = Date.now();
    const page = incoming.url.split('?')[0];
    await take(page.endsWith('/thumbnail') ? small : /\/(image|content)$/.test(page) ? photos : answers, drop => answer.once('close', drop));
    const waited = Date.now() - asked;
    const forward = https.request({ agent, host: incoming.headers.host.split(':')[0], method: incoming.method, path: incoming.url, headers: incoming.headers }, reply => {
      appendFileSync(log, `${new Date().toISOString()} ${reply.statusCode} ${incoming.method} ${incoming.headers.host}${incoming.url} waited ${waited} ms\n`);
      answer.writeHead(reply.statusCode, reply.headers); reply.pipe(answer);
    });
    forward.on('error', () => answer.destroy()); answer.once('close', () => forward.destroy()); incoming.pipe(forward);
  });
  const proxy = createServer((incoming, answer) => {
    const forward = plain(incoming.url, { method: incoming.method, headers: incoming.headers }, reply => { answer.writeHead(reply.statusCode, reply.headers); reply.pipe(answer); });
    forward.on('error', () => answer.destroy()); incoming.pipe(forward);
  });
  const open = new Set();
  proxy.on('connect', (incoming, socket, head) => {
    const [host, to] = incoming.url.split(':');
    open.add(socket); socket.on('error', () => {}).once('close', () => open.delete(socket));
    if (hosts.includes(host)) { socket.write('HTTP/1.1 200 OK\r\n\r\n'); if (head.length) socket.unshift(head); site.emit('connection', socket); return; }
    const far = connect(Number(to), host, () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); far.write(head); far.pipe(socket).pipe(far); });
    far.on('error', () => socket.destroy()); socket.once('close', () => far.destroy());
  });
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(port, '127.0.0.1', resolve); });
  return {
    take,
    /** Little is left of the last page, so the next one can load at its usual speed. */
    quiet: () => !answers.length && !photos.length && !small.length && recent() <= 4,
    total: () => sent.length,
    busiestMinute: () => Math.max(0, ...sent.map(time => sent.filter(other => other >= time && other < time + MINUTE).length)),
    stop: () => { clearTimeout(timer); agent.destroy(); for (const socket of open) socket.destroy(); proxy.close(); },
  };
}
