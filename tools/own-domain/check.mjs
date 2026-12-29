// An App on a phone cannot be told a new address; a store has to publish another one first. So it may only hold our own
// domain, which we can point anywhere. Fails when an App file, a folder or a source tree still holds a Railway address.
//
//   node check.mjs [--need https://our.address] [--label name.up.railway.app] <App.aab|.apk|.ipa|.zip|folder|file>...
//
// --need: this address has to be in there, which also shows that the file could be read.
// --label: this one name may stay as a name (saved data is filed under it), but not as an address with a path or port.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { zstdDecompressSync } from 'node:zlib';
import path from 'node:path';

const HOST = /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.up\.railway\.app(?::\d+|\/[a-z0-9_-]+)?/gi;
const PACKAGE = /\.(aab|apk|ipa|zip|apks|pck)$/i, SKIP = new Set(['node_modules', '.git', '__tests__', 'app-e2e']);

// An iPhone App keeps its texts end to end, so the name can have the last letters of another text stuck to its front.
const named = (host, name) => host.toLowerCase() === name || (host.toLowerCase().endsWith(name) && /[a-z]/i.test(host.at(-name.length - 1)));

export function look(target, { need = [], label = [] } = {}) {
  const found = [], seen = new Set(), folders = []; let files = 0;
  const file = (name, shown) => {
    if (PACKAGE.test(name) && !name.endsWith('.pck')) {
      const folder = mkdtempSync(path.join(tmpdir(), 'own-domain-')); folders.push(folder);
      execFileSync('unzip', ['-q', '-o', name, '-d', folder]); return walk(folder, shown + '!');
    }
    files++;
    let bytes = readFileSync(name);
    // A Godot script is packed on its own inside the App.
    if (name.endsWith('.gdc') && bytes.subarray(0, 4).toString() === 'GDSC' && bytes.readUInt32LE(8)) bytes = zstdDecompressSync(bytes.subarray(12));
    // iOS keeps some text two bytes a letter.
    for (const text of [bytes.toString('latin1'), bytes.includes('\0r\0a\0i\0l\0w\0a\0y') || bytes.includes('r\0a\0i\0l\0w\0a\0y\0') ? bytes.toString('latin1').replaceAll('\0', '') : '']) {
      for (const [host] of text.matchAll(HOST)) if (!label.some(name => named(host, name))) found.push(`${shown}: ${host}`);
      for (const address of need) if (text.includes(address)) seen.add(address);
    }
  };
  const walk = (folder, shown) => { for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!SKIP.has(entry.name)) walk(path.join(folder, entry.name), `${shown}/${entry.name}`); }
    else if (entry.isFile() && !/\.test\.[a-z]+$/.test(entry.name)) file(path.join(folder, entry.name), `${shown}/${entry.name}`);
  } };
  try { if (statSync(target).isDirectory()) walk(target, target); else file(target, target); }
  finally { for (const folder of folders) rmSync(folder, { recursive: true, force: true }); }
  return { files, found: [...new Set(found)], missing: need.filter(address => !seen.has(address)) };
}

if (process.argv[1] === import.meta.filename) {
  const need = [], label = [], targets = [], args = process.argv.slice(2);
  while (args.length) { const arg = args.shift(); if (arg === '--need') need.push(args.shift()); else if (arg === '--label') label.push(args.shift()); else targets.push(arg); }
  if (!targets.length) { console.error('要給一個 App 檔、資料夾或檔案'); process.exit(2); }
  let bad = 0;
  for (const target of targets) {
    const { files, found, missing } = look(target, { need, label });
    for (const line of found) console.error('Railway 舊網址  ' + line);
    for (const address of missing) console.error(`沒有找到應該有的網址  ${target}: ${address}`);
    bad += found.length + missing.length;
    console.log(`${target}：看了 ${files} 個檔，${found.length || missing.length ? '沒過' : '過'}`);
  }
  process.exit(bad ? 1 : 0);
}
