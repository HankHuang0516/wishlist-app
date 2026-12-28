// Can the App people already have on their phones still read this server's answers?
//
//   node tools/regress/run.mjs signed-in   an isolated server and database, made-up accounts (every pull request)
//   node tools/regress/run.mjs public      the published answers, read-only
//   node tools/regress/run.mjs web         the published website in a real browser
//   node tools/regress/run.mjs daily       public and web: once a day, and after a release or a move
//
// The App refuses a whole answer when one field is unknown or a picture has another address, so a harmless-looking
// server change can leave a screen empty until people update. See README.md.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { outsideEnv } from './outside.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..');
const versions = JSON.parse(readFileSync(path.join(here, 'versions.json'), 'utf8'));
// Every address an installed App may use. The first was built into the Apps made before the move.
const PUBLIC = ['https://wishlist-app-production.up.railway.app', 'https://wishlist.eclawbot.com'];
const mode = process.argv[2], results = [], screenshots = [], untested = [];
if (!['signed-in', 'public', 'web', 'daily'].includes(mode)) { console.error('用法：node tools/regress/run.mjs signed-in|public|web|daily'); process.exit(2); }
const shots = path.resolve(process.env.REGRESS_SCREENSHOTS ?? 'regress-screenshots');
const work = mkdtempSync(path.join(tmpdir(), 'store-app-'));

function appSource({ version, commit }) {
  // Where git is not at hand, each version can be put in a folder of its own beforehand.
  const ready = process.env.REGRESS_APPS && path.join(process.env.REGRESS_APPS, version); if (ready && existsSync(ready)) return ready;
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  try { git('cat-file', '-e', commit + '^{commit}'); } catch { git('fetch', '--quiet', '--depth', '1', 'origin', commit); }
  const folder = path.join(work, version); mkdirSync(folder);
  execFileSync('tar', ['-x', '-C', folder], { input: git('archive', commit, 'mobile/src', 'mobile/shared', 'mobile/package.json') });
  return folder;
}
/** False, and the part is noted as not tested, when this machine cannot do it at all. */
function possible(part, what, addresses) {
  const run = spawnSync(process.execPath, ['--no-warnings', path.join(here, 'probe.mjs'), what, ...addresses],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...outsideEnv() }, encoding: 'utf8', timeout: 150000, stdio: ['ignore', 'pipe', 'inherit'] });
  const answer = JSON.parse((run.stdout ?? '').split('\n').find(line => line.startsWith('RESULT '))?.slice(7) ?? '{"ok":false,"why":"檢查環境的程式中途停掉了"}');
  if (!answer.ok) { untested.push({ at: part, why: answer.why }); console.log(`\n環境跑不起來，${part}今天等於沒有測：${answer.why}`); }
  return answer.ok;
}
function attempt(script, args, env) {
  const run = spawnSync(process.execPath, ['--no-warnings', '--experimental-transform-types', path.join(here, script), ...args],
    { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env }, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = (run.stdout ?? '').split('\n'), answer = lines.find(line => line.startsWith('RESULT '));
  process.stdout.write(lines.filter(line => line && !line.startsWith('RESULT ')).join('\n') + '\n');
  return answer ? JSON.parse(answer.slice(7)) : { rows: [{ step: '跑完全部步驟', ok: false, why: '測試中途停掉了' }], shots: [] };
}
/** `again`: on the open internet one failure proves little, so only a second one in a row counts. */
function check(script, label, args, { env = {}, again = false } = {}) {
  console.log('\n' + label);
  let answer = attempt(script, args, env);
  if (again && answer.rows.some(row => !row.ok)) { console.log('  有一步沒過，整段再跑一次'); answer = attempt(script, args, env); }
  results.push(...answer.rows.map(row => ({ ...row, at: label }))); screenshots.push(...answer.shots);
}
const freePort = () => new Promise((resolve, reject) => { const probe = createServer(); probe.once('error', reject); probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });

async function signedIn() {
  const database = process.env.TEST_DATABASE_URL;
  createRequire(import.meta.url)(path.join(root, 'scripts/assert-test-database.cjs')).assertTestDatabase(database);
  const entry = path.join(root, 'server/dist/index.js');
  if (!existsSync(entry)) throw new Error('先在 server 資料夾跑 npm ci 和 npm run build');
  // The App insists on https; the requests are carried to the local server.
  const address = 'https://store-app.test', port = await freePort(), connect = 'http://127.0.0.1:' + port;
  // Nothing of the caller's settings: no key, no outside service.
  const clean = { PATH: process.env.PATH, HOME: work, DATABASE_URL: database };
  // Counted sign-ins and answers of an earlier run must not matter, so each version gets its own accounts.
  const server = spawn(process.execPath, [entry], { cwd: work, stdio: ['ignore', 'pipe', 'pipe'], env: { ...clean, PORT: String(port), API_URL: address + '/api', CLIENT_URL: address,
    JWT_SECRET: randomBytes(32).toString('hex'), SOURCE_LEADS_PUBLIC_ENABLED: '1', LISTING_MEDIA_STORAGE_PROVIDER: 'local', LISTING_MEDIA_STORAGE_ROOT: path.join(work, 'photos') } });
  let log = ''; for (const stream of [server.stdout, server.stderr]) stream.on('data', part => { log = (log + part).slice(-6000); });
  try {
    for (let turn = 0; ; turn++) {
      if (await fetch(connect + '/api/health').then(answer => answer.ok, () => false)) break;
      if (turn > 60 || server.exitCode !== null) throw new Error('伺服器沒有啟動：\n' + log);
      await new Promise(done => setTimeout(done, 500));
    }
    for (const version of versions) {
      const accounts = execFileSync(process.execPath, [path.join(here, 'seed.cjs')], { env: clean, encoding: 'utf8' });
      check('signed-in.mjs', `App ${version.version}（登入後的畫面）`, [appSource(version), address, connect], { env: { STORE_APP_ACCOUNTS: accounts } });
    }
  } finally { server.kill(); if (process.env.STORE_APP_SERVER_LOG) console.log(log); }
}
async function publicSite() {
  for (const version of versions) { const folder = appSource(version); for (const address of PUBLIC) check('public.mjs', `App ${version.version} 讀 ${address}`, [folder, address], { env: outsideEnv(), again: true }); }
  console.log('\n商店裡的版本');
  const answer = await fetch('https://itunes.apple.com/lookup?bundleId=com.hankhuang.weesh&country=tw').then(value => value.json()).catch(() => null), store = answer?.results?.[0]?.version;
  // The store did not answer: that says nothing about Wishlist, so it is only mentioned.
  if (!store) console.log('  略過  App Store 沒有回應');
  else { const ok = versions.some(each => each.version === store); results.push({ step: '商店版 ' + store + ' 有在測試名單', ok, at: '商店裡的版本', why: ok ? undefined : '把這一版加進 versions.json' }); console.log((ok ? '  過  ' : '  壞  ') + 'App Store 目前是 ' + store); }
}
function website() { mkdirSync(shots, { recursive: true }); check('web.mjs', '網頁 ' + PUBLIC[1], [PUBLIC[1], shots], { env: outsideEnv(), again: true }); }
try {
  if (mode === 'signed-in') await signedIn();
  const online = mode === 'signed-in' || possible(mode === 'web' ? '網頁' : mode === 'public' ? '公開回應' : '整套', 'net', PUBLIC);
  if (online && (mode === 'public' || mode === 'daily')) await publicSite();
  if (online && (mode === 'web' || mode === 'daily') && possible('網頁', 'browser', [PUBLIC[1]])) website();
}
catch (error) { console.error(error.message); results.push({ step: '開始測試', ok: false, at: mode, why: String(error.message).split('\n')[0] }); }
finally { rmSync(work, { recursive: true, force: true }); }
const failed = results.filter(row => !row.ok);
console.log('\n' + JSON.stringify({ project: 'wishlist', test: mode, environment: !untested.length, passed: results.length - failed.length, failed: failed.length, steps: failed.map(({ at, step, why }) => ({ at, step, why })), untested, screenshots }));
// 1: Wishlist is broken. 3: nothing found broken, but something could not be tested here.
process.exit(failed.length ? 1 : untested.length ? 3 : results.length ? 0 : 1);
