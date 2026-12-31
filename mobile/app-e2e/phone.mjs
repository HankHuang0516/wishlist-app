// What a walk needs from a virtual phone, once for Android and once for iPhone.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// A runner's simulator can take minutes for what usually takes seconds.
const run = (command, args) => execFileSync(command, args, { maxBuffer: 1 << 28, timeout: 600000 });
const adb = (...args) => run('adb', args), simctl = (...args) => run('xcrun', ['simctl', ...args]);

export const android = {
  name: 'Android', id: 'com.hank_huang0516.snack425e646aa6a74ad8a964aadeb4741fc1',
  /** Where the App finds the isolated server, and where that server has to listen for it. */
  address: 'https://10.0.2.2', listen: '127.0.0.1',
  install(file) {
    // The walking tool's own helper Apps too: what is left of a failed walk can stop the next one.
    for (const name of [this.id, 'dev.mobile.maestro', 'dev.mobile.maestro.test']) spawnSync('adb', ['uninstall', name]);
    adb('install', '-r', file); adb('logcat', '-c');
  },
  /** Over what is there, as a store does it: whatever the App kept stays. */
  update(file) { adb('install', '-r', file); },
  addPhoto(file) { adb('push', file, '/sdcard/Pictures/' + path.basename(file)); adb('shell', 'content call --method scan_volume --uri content://media --arg external_primary'); },
  /** What Google's part of the phone hands the App for a notice of ours. The way from Expo and Google to the phone is not in this. */
  push(data) {
    const extras = { title: 'Wishlist', message: 'E2E new message', channelId: 'transactions', body: JSON.stringify(data), 'google.message_id': 'e2e-' + data.eventId };
    adb('shell', `am broadcast -n ${this.id}/com.google.firebase.iid.FirebaseInstanceIdReceiver -a com.google.android.c2dm.intent.RECEIVE ${Object.entries(extras).map(([key, value]) => `--es ${key} '${value}'`).join(' ')}`);
    spawnSync('sleep', ['4']); adb('shell', 'cmd', 'statusbar', 'expand-notifications');
  },
  useProxy(port) { adb('shell', 'settings', 'put', 'global', 'http_proxy', port ? '10.0.2.2:' + port : ':0'); },
  /** The same phone at another width, for screenshots: 360dp wide, a tablet, or back to itself. */
  setSize(mode) {
    if (mode === 'tablet') { adb('shell', 'wm', 'size', '1600x2560'); adb('shell', 'wm', 'density', '320'); }
    else if (mode === 'phone') { adb('shell', 'wm', 'size', 'reset'); adb('shell', 'wm', 'density', '480'); }
    else { adb('shell', 'wm', 'size', 'reset'); adb('shell', 'wm', 'density', 'reset'); }
  },
  screen() { const bytes = adb('exec-out', 'screencap'), width = bytes.readUInt32LE(0), height = bytes.readUInt32LE(4); return { bytes, width, height, start: bytes.length - width * height * 4, row: width * 4 }; },
  keep(folder) { writeFileSync(path.join(folder, 'failed-screen.png'), adb('exec-out', 'screencap', '-p')); writeFileSync(path.join(folder, 'phone.log'), adb('logcat', '-d', '-t', '4000')); },
};

export const iphone = {
  name: 'iPhone', id: 'com.hankhuang.weesh',
  // A Mac lets only a server open to every address use port 443 without being root.
  address: 'https://localhost', listen: '::',
  install(file) {
    const folder = mkdtempSync(path.join(tmpdir(), 'app-'));
    // A sign-in outlives the App in the keychain, and emptying that also forgets which certificate the phone trusts.
    simctl('keychain', 'booted', 'reset'); simctl('keychain', 'booted', 'add-root-cert', path.join(process.env.E2E_CERTIFICATE, 'ca.crt'));
    spawnSync('xcrun', ['simctl', 'uninstall', 'booted', this.id]); run('ditto', ['-x', '-k', file, folder]);
    simctl('install', 'booted', path.join(folder, readdirSync(folder).find(name => name.endsWith('.app'))));
  },
  update(file) {
    const folder = mkdtempSync(path.join(tmpdir(), 'app-')); run('ditto', ['-x', '-k', file, folder]);
    simctl('install', 'booted', path.join(folder, readdirSync(folder).find(name => name.endsWith('.app'))));
  },
  addPhoto(file) { simctl('addmedia', 'booted', file); },
  /** What Expo hands the phone for a notice of ours. The way from Apple to the phone is not in this. */
  push(data) {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'push-')), 'push.json');
    writeFileSync(file, JSON.stringify({ aps: { alert: { title: 'Wishlist', body: 'E2E new message' }, sound: 'default' }, body: data }));
    simctl('push', 'booted', this.id, file);
  },
  // The simulator has no setting of its own; it follows the Mac it runs on.
  setSize() {},
  useProxy(port) {
    const service = run('networksetup', ['-listnetworkserviceorder']).toString().match(/^\(1\) (.+)$/m)[1];
    if (port) run('sudo', ['networksetup', '-setsecurewebproxy', service, '127.0.0.1', String(port)]);
    else run('sudo', ['networksetup', '-setsecurewebproxystate', service, 'off']);
  },
  screen() {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'screen-')), 'screen.bmp'); simctl('io', 'booted', 'screenshot', '--type=bmp', file);
    const bytes = readFileSync(file), width = bytes.readInt32LE(18), height = bytes.readInt32LE(22), row = width * 4;
    if (bytes.readUInt16LE(28) !== 32) throw new Error('看不懂這種截圖');
    // This format usually keeps the bottom line first.
    return height < 0 ? { bytes, width, height: -height, start: bytes.readUInt32LE(10), row } : { bytes, width, height, start: bytes.readUInt32LE(10) + (height - 1) * row, row: -row };
  },
  keep(folder) {
    simctl('io', 'booted', 'screenshot', path.join(folder, 'failed-screen.png'));
    writeFileSync(path.join(folder, 'phone.log'), simctl('spawn', 'booted', 'log', 'show', '--last', '3m', '--style', 'compact', '--predicate', 'process == "Wishlistai"').subarray(-2000000));
  },
};
