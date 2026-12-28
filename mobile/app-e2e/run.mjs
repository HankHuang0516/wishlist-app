// Walks the App people have on their phones, on a real (virtual) phone, and judges what the screen says.
//
//   node mobile/app-e2e/run.mjs isolated <app.apk>   signed in, on this repository's server with made-up data
//   node mobile/app-e2e/run.mjs public <app.apk>     a guest on the published site, reading only
//
// A failing walk is done once more from the start; only the second failure counts. See README.md.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { startCounted } from './counted.mjs';
import { startIsolated } from './isolated.mjs';

const [mode, app] = process.argv.slice(2), here = import.meta.dirname;
if (!['isolated', 'public'].includes(mode) || !app) { console.error('用法：node mobile/app-e2e/run.mjs isolated|public <app.apk>'); process.exit(2); }
const PACKAGE = 'com.hank_huang0516.snack425e646aa6a74ad8a964aadeb4741fc1', HELPER = 18891, PROXY = 18892;
// The address inside the App of today, and the one the server has moved to.
const PUBLIC = 'wishlist-app-production.up.railway.app', MOVED = 'wishlist.eclawbot.com';
const output = path.resolve(process.env.E2E_OUTPUT ?? 'app-e2e-output'), flows = path.join(here, 'flows', mode);
mkdirSync(output, { recursive: true });
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 26, timeout: 120000 });
const wait = ms => new Promise(done => setTimeout(done, ms));

/** How many colours a part of the screen has: a loaded photo has many, an empty frame or a spinner only a few. */
function colours({ left, top, right, bottom }) {
  const raw = adb('exec-out', 'screencap'), width = raw.readUInt32LE(0), height = raw.readUInt32LE(4), start = raw.length - width * height * 4, seen = new Set();
  for (let y = Math.round(height * top); y < height * bottom; y += 4) for (let x = Math.round(width * left); x < width * right; x += 4) {
    const at = start + (y * width + x) * 4; seen.add((raw[at] >> 4) << 8 | (raw[at + 1] >> 4) << 4 | raw[at + 2] >> 4);
  }
  return seen.size;
}
// The walk asks this for what it cannot do itself: judge a photo, and wait between two page openings.
const helper = createServer(async (request, answer) => {
  const url = new URL(request.url, 'http://helper'), part = Object.fromEntries([...url.searchParams].map(([key, value]) => [key, Number(value)]));
  try {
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
async function walk(attempt) {
  const folder = path.join(output, 'attempt-' + attempt); mkdirSync(folder, { recursive: true });
  let isolated;
  const steps = readdirSync(flows).filter(name => /^\d/.test(name)).sort().map(name => readFileSync(path.join(flows, name), 'utf8').match(/^name: (.+)$/m)[1]);
  const all = why => steps.map((step, index) => ({ step, ok: false, why: index ? '前面沒過，沒有走到' : why }));
  try {
    let values;
    if (mode === 'isolated') {
      isolated = await startIsolated({ server: path.resolve(process.env.E2E_SERVER), address: 'https://10.0.2.2', certificate: path.resolve(process.env.E2E_CERTIFICATE), attempt, logs: folder });
      values = { ...choose(isolated.goods), ACCOUNT: isolated.accounts.buyer, PASSWORD: isolated.accounts.password };
      adb('push', path.join(here, '../qa-fixtures/synthetic-used-orange-desk-lamp.png'), '/sdcard/Pictures/lamp.png');
      adb('shell', 'content call --method scan_volume --uri content://media --arg external_primary');
    } else {
      values = choose([...await published('source'), ...await published('listing')]);
      adb('shell', 'settings', 'put', 'global', 'http_proxy', '10.0.2.2:' + PROXY);
    }
    // The walking tool's own helper Apps too: what is left of a failed walk can stop the next one.
    for (const name of [PACKAGE, 'dev.mobile.maestro', 'dev.mobile.maestro.test']) spawnSync('adb', ['uninstall', name]);
    adb('install', '-r', path.resolve(app)); adb('logcat', '-c');
    const report = path.join(folder, 'report.xml');
    const args = ['test', '--no-ansi', '--format', 'junit', '--output', report, '--debug-output', path.join(folder, 'maestro'), '--flatten-debug-output',
      ...Object.entries({ APP: PACKAGE, HELPER: String(HELPER), ...values }).flatMap(([key, value]) => ['-e', `${key}=${value}`]), flows];
    const code = await new Promise(done => spawn('maestro', args, { cwd: folder, stdio: ['ignore', 'inherit', 'inherit'], timeout: 25 * 60000,
      env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true', MAESTRO_DRIVER_STARTUP_TIMEOUT: '120000' } }).once('close', done));
    if (code) { writeFileSync(path.join(folder, 'failed-screen.png'), adb('exec-out', 'screencap', '-p')); writeFileSync(path.join(folder, 'phone.log'), adb('logcat', '-d', '-t', '4000')); }
    if (!existsSync(report)) return all('測試工具沒有跑起來');
    const cases = new Map([...readFileSync(report, 'utf8').matchAll(/<testcase\b[^>]*?\bname="([^"]*)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g)]
      .map(([, name, inside = '']) => [name, inside.match(/<failure[^>]*>([\s\S]*?)<\/failure>/)?.[1].trim() ?? (/<(failure|error)/.test(inside) ? '沒過' : '')]));
    return steps.map(step => !values.MEMBER && /會員刊登/.test(step) && cases.get(step) === '' ? { step, ok: null, why: '沒有可測的：目前沒有附照片的會員刊登' } : ({ step, ok: cases.get(step) === '', why: cases.has(step) ? cases.get(step).slice(0, 300) || undefined : '前面沒過，沒有走到' }));
  } catch (error) { console.error(error); return all(String(error.message).split('\n')[0]); }
  finally { isolated?.stop(); if (isolated) forget(folder, isolated.accounts.password); }
}

let rows, attempt = 1;
for (; ; attempt++) {
  rows = await walk(attempt);
  for (const row of rows) console.log(`  ${row.ok ? '過' : row.ok === null ? '沒測' : '壞'}  ${row.step}${row.why ? ' | ' + row.why : ''}`);
  if (attempt === 2 || rows.every(row => row.ok !== false)) break;
  console.log('有一步沒過，從頭再走一次');
}
helper.closeAllConnections(); helper.close(); site?.stop();
const failed = rows.filter(row => row.ok === false), skipped = rows.filter(row => row.ok === null), passed = rows.length - failed.length - skipped.length, last = path.join(output, 'attempt-' + attempt);
const screenshots = readdirSync(last, { recursive: true }).filter(name => /(takeScreenshot\/.*|failed-screen)\.png$/.test(name)).map(name => `attempt-${attempt}/${name}`).sort();
const summary = { project: 'wishlist', test: 'app-android-' + mode, app: JSON.parse(readFileSync(path.join(here, 'app.json'), 'utf8')).version, passed, failed: failed.length, skipped: skipped.map(({ step, why }) => ({ step, why })),
  attempts: attempt, steps: failed.map(({ step, why }) => ({ step, why })), screenshots, ...(site ? { requests: site.total(), busiestMinute: site.busiestMinute() } : {}) };
writeFileSync(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
// tools/regress/e2e-status.mjs reads these; anyone can, without a key.
if (process.env.GITHUB_ACTIONS) for (const row of failed) if (!row.why?.startsWith('前面沒過')) console.log(`::error title=App E2E::${`${row.step} | ${row.why}`.replaceAll('%', '%25').replace(/[\r\n]+/g, ' ')}`);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, [`### 商店版 App ${summary.app}（Android，${mode === 'public' ? '正式站、訪客' : '隔離伺服器、登入'}）：${failed.length ? '沒過' : '全過'}`, '',
  `通過 ${passed}、失敗 ${failed.length}、沒測 ${skipped.length}，走了 ${attempt} 次${site ? `；對正式站共 ${summary.requests} 次請求，最多的一分鐘 ${summary.busiestMinute} 次` : ''}`, '', ...rows.map(row => `- ${row.ok ? '✅' : row.ok === null ? '➖' : '❌'} ${row.step}${row.why ? '：' + row.why.replace(/\s+/g, ' ') : ''}`), ''].join('\n'), { flag: 'a' });
console.log('\n' + JSON.stringify(summary));
process.exit(failed.length ? 1 : 0);
