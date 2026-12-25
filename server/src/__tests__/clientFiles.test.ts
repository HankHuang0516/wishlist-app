import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { clientFiles } from '../lib/clientFiles';

it('a browser keeps what is named by its content and asks again for everything whose name stays the same', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wishlist-client-files-test-'));
  try {
    for (const directory of ['assets', 'features']) fs.mkdirSync(path.join(root, directory));
    const kept = ['assets/index-AbCd1234.js', 'assets/ExplorePage-CMcUCqgC.css', 'assets/SharedWishPage-4__Qf5hk.js', 'assets/index-_-3dZ2ab.js'];
    const asked = ['index.html', 'sw.js', 'web-version.json', 'registerSW.js', 'logo.png', 'features/feature1.webp', 'assets/plain.js', 'features/feature-AbCd1234.webp'];
    for (const file of [...kept, ...asked]) fs.writeFileSync(path.join(root, file), '{}');
    const app = express().use(clientFiles(root));
    for (const file of kept) expect([file, (await request(app).get('/' + file)).headers['cache-control']]).toEqual([file, 'public, max-age=31536000, immutable']);
    for (const file of asked) expect([file, (await request(app).get('/' + file)).headers['cache-control']]).toEqual([file, 'public, max-age=0']);
    // A file an older page still asks for after a release is not there: nothing may tell the browser to keep that answer.
    expect((await request(app).get('/assets/index-OLD45678.js')).headers['cache-control'] ?? '').not.toMatch(/immutable/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
