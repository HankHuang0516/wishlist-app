// Walks the App people have on their phones, on a real (virtual) phone, and judges what the screen says.
//
//   node mobile/app-e2e/run.mjs isolated <App>   signed in, on this repository's server with made-up data
//   node mobile/app-e2e/run.mjs public <App>     a guest on the published site, reading only
//   node mobile/app-e2e/run.mjs upgrade <App of the store> <next App>   signed in with the first, updated to the second
//   node mobile/app-e2e/run.mjs shots <App of main> <next App>          the same screens on both, normal and offline, for comparing
//
// The App is an .apk for the Android emulator or a zipped .app for the iPhone simulator.
// A failing walk is done once more from the start; only the second failure counts. See README.md.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import path from 'node:path';
import { startCounted } from './counted.mjs';
import { startIsolated } from './isolated.mjs';
import { android, iphone } from './phone.mjs';

const [mode, app, next] = process.argv.slice(2), here = import.meta.dirname;
if (!['isolated', 'public', 'upgrade', 'shots'].includes(mode) || !app || (mode === 'upgrade' || mode === 'shots') !== !!next) { console.error('用法：node mobile/app-e2e/run.mjs isolated|public <app.apk 或 app.zip>，或 upgrade <商店版> <新版>'); process.exit(2); }
const phone = app.endsWith('.apk') ? android : iphone, HELPER = 18891, PROXY = 18892;
// The address inside the App of today, and the one the server has moved to.
const PUBLIC = 'wishlist-app-production.up.railway.app', MOVED = 'wishlist.eclawbot.com';
const output = path.resolve(process.env.E2E_OUTPUT ?? 'app-e2e-output'), folders = (mode === 'upgrade' ? ['upgrade-before', 'upgrade-after'] : mode === 'shots' ? ['shots-main', 'shots-next'] : [mode]).map(name => path.join(here, 'flows', name));
const NOT_REACHED = '前面沒過，沒有走到';
mkdirSync(output, { recursive: true });
const wait = ms => new Promise(done => setTimeout(done, ms));

/** How many colours a part of the screen has: a loaded photo has many, an empty frame or a spinner only a few. */
function colours({ left, top, right, bottom }) {
  const { bytes, width, height, start, row } = phone.screen(), seen = new Set();
  for (let y = Math.round(height * top); y < height * bottom; y += 4) for (let x = Math.round(width * left); x < width * right; x += 4) {
    const at = start + y * row + x * 4; seen.add((bytes[at] >> 4) << 8 | (bytes[at + 1] >> 4) << 4 | bytes[at + 2] >> 4);
  }
  return seen.size;
}
// The walk asks this for what it cannot do itself: judge a photo, and wait between two page openings.
const helper = createServer(async (request, answer) => {
  const url = new URL(request.url, 'http://helper'), part = Object.fromEntries([...url.searchParams].map(([key, value]) => [key, Number(value)]));
  try {
    if (url.pathname === '/hold') running?.hold(!!part.on);
    if (url.pathname === '/dark') running?.darken(!!part.on);
    if (url.pathname === '/cut') running?.cut(!!part.on);
    if (url.pathname === '/size') phone.setSize(url.searchParams.get('mode'));
    if (url.pathname === '/push') phone.push({ eventId: randomUUID(), kind: 'chat', ...running.chat });
    if (url.pathname === '/pause') await wait(Math.min(5, part.seconds) * 1000);
    answer.end(JSON.stringify({ colours: url.pathname === '/photo' ? colours(part) : 0, quiet: site?.quiet() ?? true }));
  } catch { answer.statusCode = 500; answer.end('{}'); }
});
await new Promise(done => helper.listen(HELPER, '127.0.0.1', done));

const site = mode === 'public' ? await startCounted({ certificate: path.resolve(process.env.E2E_CERTIFICATE), hosts: [PUBLIC, MOVED], port: PROXY, log: path.join(output, 'requests.log') }) : undefined;
async function published(source) {
  await site.take();
  const answer = await fetch(`https://${PUBLIC}/api/discovery?source=${source}&sort=newest&limit=24`);
  if (!answer.ok) throw new Error('正式站的探索清單回應 ' + answer.status);
  return (await answer.json()).items;
}

/** What the walk looks for on screen; anything but letters and digits may be written another way. */
const pattern = text => text.trim().replace(/[^\p{L}\p{N}]/gu, '.');
function choose(items) {
  const outside = items.filter(item => item.kind === 'source' && item.photos.length), member = items.find(item => item.kind === 'listing' && item.photos.length);
  if (outside.length < 3) throw new Error('清單裡有照片的外部商品不到 3 件');
  // A signed-in member reads the source's own words on an outside item; every other page writes the amount.
  const price = item => pattern((mode === 'public' || item.kind === 'listing') && item.currency === 'TWD' && item.price !== null ? item.price ? item.price.toLocaleString('zh-TW') : '免費贈送' : item.priceText || '待詢問');
  return { FIRST: pattern(outside[0].title), FIRST_PRICE: price(outside[0]), THIRD: pattern(outside[2].title), THIRD_PRICE: price(outside[2]), MEMBER: member ? pattern(member.title) : '', MEMBER_PRICE: member ? price(member) : '' };
}
/** The results can be downloaded by anyone, so even a password that no longer opens anything is taken out. */
function forget(folder, password) {
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) if (entry.isFile() && !entry.name.endsWith('.png')) {
    const file = path.join(entry.parentPath, entry.name), text = readFileSync(file, 'utf8');
    if (text.includes(password)) writeFileSync(file, text.replaceAll(password, '***'));
  }
}
let photoAdded = false, running;
/** Upgrade: the phone finds both addresses, the old and the new one, at the isolated server; the rest is only tunnelled. */
const both = mode === 'upgrade' || mode === 'shots' ? createServer() : undefined, tunnels = new Set();
both?.on('connect', (incoming, socket, head) => {
  const [host, port] = incoming.url.split(':'), ours = [PUBLIC, MOVED].includes(host);
  const far = connect(Number(port), ours ? '127.0.0.1' : host, () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); far.write(head); far.pipe(socket).pipe(far); });
  for (const end of [socket, far]) { tunnels.add(end); end.on('error', () => {}).once('close', () => { tunnels.delete(end); socket.destroy(); far.destroy(); }); }
});
if (both) await new Promise(done => both.listen(PROXY, '127.0.0.1', done));
async function walk(attempt) {
  const folder = path.join(output, 'attempt-' + attempt); mkdirSync(folder, { recursive: true });
  let isolated;
  const steps = folders.flatMap(flows => readdirSync(flows).filter(name => /^\d/.test(name)).sort().map(name => readFileSync(path.join(flows, name), 'utf8').match(/^name: (.+)$/m)[1]));
  const all = why => steps.map((step, index) => ({ step, ok: false, why: index ? NOT_REACHED : why }));
  try {
    let values;
    if (mode !== 'public') {
      running = isolated = await startIsolated({ server: path.resolve(process.env.E2E_SERVER), ...(both ? { address: 'https://' + MOVED, former: 'https://' + PUBLIC } : { address: phone.address }), listen: phone.listen, certificate: path.resolve(process.env.E2E_CERTIFICATE), attempt, logs: folder });
      values = { ...choose(isolated.goods), ACCOUNT: isolated.accounts.buyer, PASSWORD: isolated.accounts.password };
      if (!photoAdded) phone.addPhoto(path.join(here, '../qa-fixtures/synthetic-used-orange-desk-lamp.png'));
      photoAdded = true;
      if (both) phone.useProxy(PROXY);
    } else {
      values = choose([...await published('source'), ...await published('listing')]);
      phone.useProxy(PROXY);
    }
    phone.install(path.resolve(app));
    const cases = new Map();
    for (const [turn, flows] of folders.entries()) {
      if (turn) phone.update(path.resolve(next));
      const report = path.join(folder, `report${turn || ''}.xml`);
      const args = ['test', '--no-ansi', '--format', 'junit', '--output', report, '--debug-output', path.join(folder, 'maestro' + (turn || '')), '--flatten-debug-output',
        ...Object.entries({ APP: phone.id, HELPER: String(HELPER), ...values }).flatMap(([key, value]) => ['-e', `${key}=${value}`]), flows];
      const code = await new Promise(done => spawn('maestro', args, { cwd: folder, stdio: ['ignore', 'inherit', 'inherit'], timeout: 25 * 60000,
        env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true', MAESTRO_DRIVER_STARTUP_TIMEOUT: '240000' } }).once('close', done));
      if (code) phone.keep(folder);
      if (!existsSync(report)) return all('測試工具沒有跑起來');
      for (const [, name, inside = ''] of readFileSync(report, 'utf8').matchAll(/<testcase\b[^>]*?\bname="([^"]*)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g))
        cases.set(name, inside.match(/<failure[^>]*>([\s\S]*?)<\/failure>/)?.[1].trim() ?? (/<(failure|error)/.test(inside) ? '沒過' : ''));
      if (code) break;
    }
    return steps.map(step => !values.MEMBER && /會員刊登/.test(step) && cases.get(step) === '' ? { step, ok: null, why: '沒有可測的：目前沒有附照片的會員刊登' } : ({ step, ok: cases.get(step) === '', why: cases.has(step) ? cases.get(step).slice(0, 300) || undefined : NOT_REACHED }));
  } catch (error) { console.error(error); return all(String(error.message).split('\n')[0]); }
  finally { if (site || both) phone.useProxy(); isolated?.stop(); running = undefined; if (isolated) forget(folder, isolated.accounts.password); }
}

let rows, attempt = 1;
for (; ; attempt++) {
  rows = await walk(attempt);
  for (const row of rows) console.log(`  ${row.ok ? '過' : row.ok === null ? '沒測' : '壞'}  ${row.step}${row.why ? ' | ' + row.why : ''}`);
  if (attempt === 2 || rows.every(row => row.ok !== false)) break;
  console.log('有一步沒過，從頭再走一次');
}
helper.closeAllConnections(); helper.close(); site?.stop(); both?.close(); for (const end of tunnels) end.destroy();
const failed = rows.filter(row => row.ok === false), skipped = rows.filter(row => row.ok === null), passed = rows.length - failed.length - skipped.length, last = path.join(output, 'attempt-' + attempt);
const screenshots = readdirSync(last, { recursive: true }).filter(name => /(takeScreenshot\/.*|failed-screen)\.png$/.test(name)).map(name => `attempt-${attempt}/${name}`).sort();
const summary = { project: 'wishlist', test: `app-${phone.name.toLowerCase()}-${mode}`, app: JSON.parse(readFileSync(path.join(here, 'app.json'), 'utf8')).version, passed, failed: failed.length, skipped: skipped.map(({ step, why }) => ({ step, why })),
  attempts: attempt, steps: failed.map(({ step, why }) => ({ step, why })), screenshots, ...(site ? { requests: site.total(), busiestMinute: site.busiestMinute() } : {}) };
writeFileSync(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, [`### 商店版 App ${summary.app}（${phone.name}，${mode === 'public' ? '正式站、訪客' : mode === 'shots' ? '隔離伺服器、main 與新版同畫面截圖' : both ? '隔離伺服器、從商店版更新成新版' : '隔離伺服器、登入'}）：${failed.length ? '沒過' : '全過'}`, '',
  `通過 ${passed}、失敗 ${failed.length}、沒測 ${skipped.length}，走了 ${attempt} 次${site ? `；對正式站共 ${summary.requests} 次請求，最多的一分鐘 ${summary.busiestMinute} 次` : ''}`, '', ...rows.map(row => `- ${row.ok ? '✅' : row.ok === null ? '➖' : '❌'} ${row.step}${row.why ? '：' + row.why.replace(/\s+/g, ' ') : ''}`), ''].join('\n'), { flag: 'a' });
// tools/regress/e2e-status.mjs reads these; anyone can, without a key.
if (process.env.GITHUB_ACTIONS) for (const row of failed) if (row.why !== NOT_REACHED) console.log(`::error title=App E2E::${`${row.step} | ${row.why}`.replaceAll('%', '%25').replace(/[\r\n]+/g, ' ')}`);
console.log('\n' + JSON.stringify(summary));
process.exit(failed.length ? 1 : 0);
