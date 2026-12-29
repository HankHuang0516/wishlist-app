import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { look } from './check.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'own-domain-test-')), ours = 'https://our.example', label = ['old-app.up.railway.app'];
const app = (name, text) => { writeFileSync(path.join(folder, name + '.bundle'), text); execFileSync('zip', ['-qj', path.join(folder, name + '.apk'), path.join(folder, name + '.bundle')]); return path.join(folder, name + '.apk'); };
test('an App that only holds our own domain passes', () => assert.deepEqual(look(app('good', `\0${ours}/api\0`), { need: [ours] }), { files: 1, found: [], missing: [] }));
test('an old address inside a packed App is found', () => assert.equal(look(app('old', `x${ours} https://old-app.up.railway.app/api`), { need: [ours] }).found.length, 1));
test('the label may stay as a name, not as an address', () => {
  assert.equal(look(app('label', '"https://old-app.up.railway.app"'), { label }).found.length, 0);
  assert.equal(look(app('used', '"https://old-app.up.railway.app/api"'), { label }).found.length, 1);
  assert.equal(look(app('another', '"https://new-app.up.railway.app"'), { label }).found.length, 1);
});
test('the label with letters of another text stuck to it is still the label', () => {
  assert.equal(look(app('stuck', 'someTextIOSold-app.up.railway.app-locale'), { label }).found.length, 0);
  assert.equal(look(app('stuck-used', 'someTextIOSold-app.up.railway.app/api'), { label }).found.length, 1);
  assert.equal(look(app('longer', 'https://very-old-app.up.railway.app'), { label }).found.length, 1);
});
test('two bytes a letter is read too', () => assert.equal(look(app('wide', Buffer.from('https://old-app.up.railway.app', 'utf16le'))).found.length, 1));
test('an App without the address it needs does not pass', () => assert.deepEqual(look(app('none', 'nothing'), { need: [ours] }).missing, [ours]));
test('a packed Godot script is opened', () => {
  const head = Buffer.alloc(12), script = Buffer.from('const LIVE = "https://old-app.up.railway.app"'); head.write('GDSC'); head.writeUInt32LE(script.length, 8);
  writeFileSync(path.join(folder, 'main.gdc'), Buffer.concat([head, zstdCompressSync(script)]));
  assert.equal(look(path.join(folder, 'main.gdc')).found.length, 1);
});
