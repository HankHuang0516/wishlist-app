// A machine whose only way out is a proxy, played by this file: nothing here touches the internet.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { browserProxy, outsideEnv } from './outside.mjs';
import { relay } from './relay.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'regress-proxy-')), file = name => path.join(folder, name), asked = [];
const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done(server.address().port)));
let site, proxy, refusing, machine;
before(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', file('key'), '-out', file('crt'), '-subj', '/CN=test',
    '-addext', 'subjectAltName=DNS:only-by-proxy.test,DNS:wishlist-app-production.up.railway.app,DNS:wishlist.eclawbot.com'], { stdio: 'ignore' });
  site = https.createServer({ key: readFileSync(file('key')), cert: readFileSync(file('crt')) }, (_, answer) => answer.end('{}'));
  proxy = createServer().on('connect', (request, socket) => { asked.push(request.url); socket.on('error', () => {}); socket.write('HTTP/1.1 200 OK\r\n\r\n'); site.emit('connection', socket); });
  refusing = createServer().on('connect', (_, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  // `PRIVATE` stands for everything a machine has that is nobody's business.
  machine = { PATH: process.env.PATH, HOME: folder, PRIVATE: 'x', HTTPS_PROXY: 'http://127.0.0.1:' + await listen(proxy), NODE_EXTRA_CA_CERTS: file('crt'), PUPPETEER_CACHE_DIR: file('no-browser') };
});
after(() => { site.close(); proxy.closeAllConnections(); proxy.close(); refusing.close(); rmSync(folder, { recursive: true, force: true }); });

const run = (args, env) => new Promise(done => {
  const child = spawn(process.execPath, ['--no-warnings', ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
  child.stdout.on('data', part => { out += part; }); child.once('close', code => done({ code, out, last: out.trim().split('\n').at(-1) }));
});
const regress = async (mode, env) => { const { code, out, last } = await run([path.join(import.meta.dirname, 'run.mjs'), mode], env); return { code, out, ...JSON.parse(last) }; };
const read = env => run(['-e', "fetch('https://only-by-proxy.test/').then(answer => console.log(answer.status), () => console.log('fetch failed'))"], env);

test('a reader gets out only when it is given the way out', async () => {
  const before = { PATH: machine.PATH, HOME: machine.HOME };
  assert.equal((await read(before)).last, 'fetch failed');
  assert.equal((await read({ ...before, ...outsideEnv(machine) })).last, '200');
  assert.ok(asked.includes('only-by-proxy.test:443'));
});
test('only the way out is handed on', () => {
  assert.deepEqual(Object.keys(outsideEnv(machine)).sort(), ['HTTPS_PROXY', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_ENV_PROXY', 'PUPPETEER_CACHE_DIR']);
  assert.deepEqual(outsideEnv({ PATH: '/bin', DATABASE_URL: 'x' }), {});
});
test('the browser takes the same way', () => {
  assert.deepEqual(browserProxy({ https_proxy: 'http://me:p%40ss@10.0.0.1:3128', NO_PROXY: 'localhost, .internal' }),
    { args: ['--proxy-server=http://10.0.0.1:3128', '--proxy-bypass-list=localhost;.internal'], login: { username: 'me', password: 'p@ss' } });
  assert.deepEqual(browserProxy({}), { args: [] });
});
test('a proxy that wants its password at once lets the browser through, and nobody without it', async t => {
  const sent = [], strict = createServer().on('connect', (request, socket) => {
    socket.on('error', () => {}); sent.push(request.headers['proxy-authorization']);
    if (sent.at(-1) !== 'Basic ' + Buffer.from('me:p@ss').toString('base64')) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.write('HTTP/1.1 200 OK\r\n\r\n'); site.emit('connection', socket);
  });
  const port = await listen(strict), way = await relay({ HTTPS_PROXY: `http://me:p%40ss@127.0.0.1:${port}` });
  t.after(() => { way.close(); strict.closeAllConnections(); strict.close(); });
  const through = address => read({ PATH: machine.PATH, HOME: folder, NODE_EXTRA_CA_CERTS: file('crt'), NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: address });
  assert.equal((await through('http://127.0.0.1:' + port)).last, 'fetch failed');
  assert.equal((await through(way.address)).last, '200');
  const wrong = await relay({ HTTPS_PROXY: `http://me:other@127.0.0.1:${port}` }); t.after(() => wrong.close());
  assert.equal((await through(wrong.address)).last, 'fetch failed');
  assert.equal(await relay({ HTTPS_PROXY: 'http://10.0.0.1:3128' }), undefined);
});
for (const [name, port] of [['a proxy that is down', () => 1], ['a proxy that refuses', () => refusing.address().port]]) test(name + ' is not a broken Wishlist, and not a pass', async () => {
  if (!refusing.listening) await listen(refusing);
  const answer = await regress('daily', { ...machine, HTTPS_PROXY: 'http://127.0.0.1:' + port() });
  assert.deepEqual([answer.code, answer.environment, answer.passed, answer.failed], [3, false, 0, 0]);
  assert.match(answer.out, /環境跑不起來，整套今天等於沒有測/);
});
test('no browser: the website is reported as not tested', async () => {
  const answer = await regress('web', machine);
  assert.deepEqual([answer.code, answer.environment, answer.failed, answer.untested[0].at], [3, false, 0, '網頁']);
  assert.match(answer.untested[0].why, /瀏覽器開不起來/);
});
