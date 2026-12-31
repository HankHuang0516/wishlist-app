// The real server on an empty database, reached over https as the App insists, with made-up accounts and goods.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = import.meta.dirname, PORT = 18890;
const wait = ms => new Promise(done => setTimeout(done, ms));

/** address: what the App was built with. listen: where this phone can reach it. attempt: every attempt has its own database. */
/** former: the address of before the move; it gets answers that name that address, as from the relay that is left there. */
export async function startIsolated({ server, address, listen, certificate, attempt, logs, former }) {
  const base = new URL(process.env.TEST_DATABASE_URL); base.pathname += '_' + attempt;
  createRequire(import.meta.url)('../../scripts/assert-test-database.cjs').assertTestDatabase(base.href);
  const folder = mkdtempSync(path.join(tmpdir(), 'app-e2e-'));
  // Nothing of the caller's settings: no key, no outside service.
  const env = { PATH: process.env.PATH, HOME: folder, TZ: 'Asia/Taipei', DATABASE_URL: base.href, E2E_SERVER: server };
  execFileSync(path.join(server, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], { cwd: server, env, stdio: ['ignore', 'ignore', 'inherit'] });
  const accounts = JSON.parse(execFileSync(process.execPath, [path.join(here, 'seed.cjs')], { env, encoding: 'utf8' }));
  const log = openSync(path.join(logs, `server-${attempt}.log`), 'a');
  const child = spawn(process.execPath, ['--require', path.join(here, 'outside.cjs'), path.join(server, 'dist/index.js')], { cwd: folder, stdio: ['ignore', log, log],
    env: { ...env, PORT: String(PORT), API_URL: address + '/api', CLIENT_URL: address, JWT_SECRET: randomBytes(32).toString('hex'), SOURCE_LEADS_PUBLIC_ENABLED: '1',
      LISTING_MEDIA_STORAGE_PROVIDER: 'local', LISTING_MEDIA_STORAGE_ROOT: path.join(folder, 'photos') } });
  // Two forwarding hops, as in production, so that the App has its own request limits.
  let holding = false, dark = false, cut = false;
  const front = https.createServer({ key: readFileSync(path.join(certificate, 'server.key')), cert: readFileSync(path.join(certificate, 'server.crt')) }, (incoming, answer) => {
    const old = former && incoming.headers.host === new URL(former).host;
    if (former) appendFileSync(path.join(logs, `addresses-${attempt}.log`), `${incoming.headers.host} ${incoming.method} ${incoming.url.split('?')[0]}\n`);
    // The connection is down: nothing is answered at all, as when the phone loses its network.
    if (cut) return answer.destroy();
    // A message that leaves the phone and is never answered.
    if (holding && incoming.method === 'POST' && incoming.url.endsWith('/messages')) return answer.destroy();
    // The large photo of an outside item does not arrive.
    if (dark && /\/source-leads\/.*\/(content|image)$/.test(incoming.url.split('?')[0])) { appendFileSync(path.join(logs, `requests-${attempt}.log`), `${new Date().toISOString()} --- ${incoming.method} ${incoming.url}\n`); return answer.destroy(); }
    if (old) delete incoming.headers['accept-encoding'];
    const forward = request({ host: '127.0.0.1', port: PORT, method: incoming.method, path: incoming.url, headers: { ...incoming.headers, 'x-forwarded-for': '10.9.0.1, 10.9.0.2' } }, reply => {
      appendFileSync(path.join(logs, `requests-${attempt}.log`), `${new Date().toISOString()} ${reply.statusCode} ${incoming.method} ${incoming.url}\n`);
      if (old && /json/.test(reply.headers['content-type'] ?? '')) {
        const parts = []; delete reply.headers['content-length']; answer.writeHead(reply.statusCode, reply.headers);
        reply.on('data', part => parts.push(part)).on('end', () => answer.end(Buffer.concat(parts).toString().replaceAll(address, former)));
      } else { answer.writeHead(reply.statusCode, reply.headers); reply.pipe(answer); }
    });
    forward.on('error', () => answer.destroy()); incoming.pipe(forward);
  });
  const stop = () => { front.closeAllConnections(); front.close(); child.kill('SIGKILL'); rmSync(folder, { recursive: true, force: true }); };
  try {
    await new Promise((resolve, reject) => { front.once('error', reject); front.listen(443, listen, resolve); });
    for (let turn = 0; !(await fetch(`http://127.0.0.1:${PORT}/api/wishlists`).then(() => true, () => false)); turn++) {
      if (turn > 60 || child.exitCode !== null) throw new Error('隔離的伺服器沒有啟動');
      await wait(500);
    }
    return { accounts, ...await addGoods(accounts), stop, hold: on => { holding = on; }, darken: on => { dark = on; }, cut: on => { cut = on; } };
  } catch (error) { stop(); throw error; }
}

// Goods, a chat and a wishlist are made through the server's own routes, as members make them.
async function addGoods(accounts) {
  const call = async (route, { token, method = 'GET', body } = {}) => {
    const form = body instanceof FormData, answer = await fetch(`http://127.0.0.1:${PORT}/api${route}`, { method, body: form ? body : body && JSON.stringify(body),
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body && !form ? { 'Content-Type': 'application/json' } : {}) } });
    if (!answer.ok) throw Object.assign(new Error(`準備測試資料失敗：${method} ${route} ${answer.status} ${(await answer.text()).slice(0, 200)}`), { status: answer.status });
    return answer.json();
  };
  const signIn = async who => (await call('/auth/login', { method: 'POST', body: { phoneNumber: accounts[who], password: accounts.password } })).token;
  const seller = await signIn('seller'), buyer = await signIn('buyer');
  const picture = readFileSync(path.join(here, '../qa-fixtures/synthetic-used-blue-mug.png'));
  const form = (fields, name, type = 'image/png', bytes = picture) => { const data = new FormData(); for (const [key, value] of Object.entries(fields)) data.append(key, value); data.append(name, new Blob([bytes], { type }), 'photo'); return data; };
  const listing = async (title, price) => {
    const photo = await call('/listing-media', { token: seller, method: 'POST', body: form({ clientUploadId: randomUUID(), capturePurpose: 'MANUAL_PHOTO' }, 'image') });
    return call('/listings', { token: seller, method: 'POST', body: { clientListingId: randomUUID(), title, description: '自動測試用的合成商品，不是真實販售。', category: 'home', brand: '無品牌',
      condition: 'USED', price, deliveryMethods: ['MEETUP'], location: { county: '臺北市', district: '中正區', latitude: 25.03, longitude: 121.52 }, mediaIds: [photo.id], publish: true, consentToMap: true, mapCheckIn: true } });
  };
  const mug = await listing('合成會員馬克杯', 320);
  // Something of the buyer's own that nobody else sees.
  const kept = await call('/listing-media', { token: buyer, method: 'POST', body: form({ clientUploadId: randomUUID(), capturePurpose: 'MANUAL_PHOTO' }, 'image') });
  await call('/listings', { token: buyer, method: 'POST', body: { clientListingId: randomUUID(), title: '合成未公開草稿', description: '自動測試用的合成商品，不是真實販售。', category: 'home', brand: '無品牌',
    condition: 'USED', price: 90, deliveryMethods: ['MEETUP'], location: { county: '臺北市', district: '中正區', latitude: 25.03, longitude: 121.52 }, mediaIds: [kept.id], publish: false, consentToMap: false, mapCheckIn: false } });
  await call('/native-wishes/lists', { token: buyer, method: 'POST', body: { clientRequestId: randomUUID(), title: '合成願望清單', description: null, isPublic: false } });
  const room = await call('/chat/conversations', { token: buyer, method: 'POST', body: { listingId: mug.id } });
  await call(`/chat/conversations/${room.id}/messages`, { token: buyer, method: 'POST', body: { clientMessageId: randomUUID(), text: '請問還在嗎' } });
  const sharp = createRequire(path.join(process.env.E2E_SERVER, 'package.json'))('sharp');
  await call(`/chat/conversations/${room.id}/photo-messages`, { token: seller, method: 'POST', body: form({ clientMessageId: randomUUID(), text: '這是杯子近照' }, 'photo', 'image/jpeg', await sharp(picture).resize(1024).jpeg().toBuffer()) });
  // The public list is prepared in the background after a change.
  for (let turn = 0; ; turn++) {
    const items = await call('/discovery?source=all&sort=newest&limit=24').then(page => page.items, error => { if (error.status === 503) return []; throw error; });
    if (items.length >= 7) return { goods: items, chat: { roomId: room.id, userId: (await call('/users/me', { token: buyer })).id } };
    if (turn > 60) throw new Error(`探索清單只有 ${items.length} 件`);
    await wait(1000);
  }
}
