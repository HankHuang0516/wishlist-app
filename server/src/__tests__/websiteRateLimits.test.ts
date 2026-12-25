import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import express from 'express';
import request from 'supertest';
import { publicBuildPaths, websiteRateLimits, WEBSITE_LIMITS, adminRequestBudget, ADMIN_REQUEST_LIMIT, workerRequestBudget, WORKER_REQUEST_LIMIT } from '../middleware/websiteRateLimits';

let buildRoot: string;
beforeEach(() => {
  buildRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wishlist-build-budget-test-'));
  for (const directory of ['assets', 'icons', 'features', 'uploads', 'api']) fs.mkdirSync(path.join(buildRoot, directory));
  for (const file of ['index.html', 'web-version.json', 'sw.js', 'workbox-abc.js', 'assets/app-abc.js', 'icons/logo.png', 'features/feature1.png', 'logo.png', 'analytics-frame.js', 'uploads/private.png', 'api/profile.json', '.env', 'secret.txt']) fs.writeFileSync(path.join(buildRoot, file), 'synthetic fixture');
});
afterEach(() => fs.rmSync(buildRoot, { recursive: true, force: true }));
function app(limits: Partial<typeof WEBSITE_LIMITS> = {}) {
  const instance = express();
  instance.use(...websiteRateLimits(buildRoot, limits));
  instance.use((_req, res) => res.json({ ok: true }));
  return instance;
}

describe('published build and data request budgets', () => {
  it('admits only actual public build files, without following links or inventing missing assets', () => {
    fs.symlinkSync(path.join(buildRoot, '.env'), path.join(buildRoot, 'assets', 'linked.js'));
    const paths = publicBuildPaths(buildRoot);
    expect([...paths].sort()).toEqual(['/', '/analytics-frame.js', '/assets/app-abc.js', '/features/feature1.png', '/icons/logo.png', '/index.html', '/logo.png', '/sw.js', '/web-version.json', '/workbox-abc.js']);
    expect(publicBuildPaths(path.join(buildRoot, 'missing')).size).toBe(0);
  });
  it('leaves the API at 500 per address and 15 minutes, and keeps files, pages and the API apart when one is used up', async () => {
    expect(WEBSITE_LIMITS).toEqual({ pages: 120, files: 6000, thumbnails: 6000, data: 500 });
    const server = app({ files: 200 }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
    const instance = server;
    for (let i = 0; i < 95; i++) expect((await request(instance).get('/assets/app-abc.js')).status).toBe(200);
    const firstRead = await request(instance).get('/api/users/me');
    expect(firstRead.headers['ratelimit-limit']).toBe('500'); expect(firstRead.headers['ratelimit-remaining']).toBe('499');
    for (let i = 1; i < 500; i++) expect((await request(instance).get('/api/chat/conversations')).status).toBe(200);
    const blocked = await request(instance).get('/api/users/me');
    expect(blocked.status).toBe(429); expect(blocked.body.errorCode).toBe('RATE_LIMIT_EXCEEDED'); expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    const shell = await request(instance).get('/index.html');
    expect(shell.status).toBe(200); expect(shell.headers['ratelimit-policy']).toBe('120;w=60'); expect(shell.headers['ratelimit-remaining']).toBe('119');
    expect((await request(instance).get('/explore?feed=for-you')).headers['ratelimit-remaining']).toBe('118');
    const file = await request(instance).get('/assets/app-abc.js');
    expect(file.status).toBe(200); expect(file.headers['ratelimit-policy']).toBe('200;w=900'); expect(file.headers['ratelimit-remaining']).toBe('104');
    for (let i = 96; i < 200; i++) expect((await request(instance).get('/assets/app-abc.js')).status).toBe(200);
    expect((await request(instance).get('/sw.js')).status).toBe(429);
    expect((await request(instance).get('/api/users/me')).status).toBe(429);
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  }, 15000);
  it('counts POST, private paths, unknown and encoded assets against data while allowing build HEAD', async () => {
    const instance = app();
    for (const resource of ['/uploads/private.png', '/api/users/me?file=/assets/app-abc.js', '/assets/missing.js', '/assets/%61pp-abc.js']) {
      expect((await request(instance).get(resource)).headers['ratelimit-remaining']).toBeDefined();
    }
    expect((await request(instance).post('/assets/app-abc.js')).headers['ratelimit-remaining']).toBe('495');
    expect((await request(instance).head('/assets/app-abc.js')).headers['ratelimit-remaining']).toBe('5999');
    expect((await request(instance).get('/api/users/me')).headers['ratelimit-remaining']).toBe('494');
  });
});

it('public source pictures have their own budgets, full-size ones still 500, without exhausting public queries or writes',async()=>{
 const server=app({thumbnails:20}).listen(0,'127.0.0.1');await once(server,'listening');try{
 const instance=server,media='/api/source-leads/11111111-1111-4111-8111-111111111111/media/22222222-2222-4222-8222-222222222222/thumbnail';
 for(let i=0;i<20;i++)expect((await request(instance).get(media)).status).toBe(200);
 expect((await request(instance).get(media)).status).toBe(429);
 const image=await request(instance).get(media.replace(/thumbnail$/,'image'));expect([image.status,image.headers['ratelimit-policy'],image.headers['ratelimit-remaining']]).toEqual([200,'500;w=900','499']);
 expect((await request(instance).get('/api/source-leads?cursor=next')).headers['ratelimit-remaining']).toBe('499');
 expect((await request(instance).post(media)).headers['ratelimit-remaining']).toBe('498');
 expect((await request(instance).get('/api/source-leads/not-a-uuid/media/private/thumbnail')).headers['ratelimit-remaining']).toBe('497');
 }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
},15000);

describe('admin credential budget', () => {
  const KEY = 'synthetic-admin-key-for-tests';
  function adminApp() {
    const instance = express();
    instance.use(adminRequestBudget(() => KEY));
    instance.use(...websiteRateLimits(buildRoot));
    instance.use((_req, res) => res.json({ ok: true }));
    return instance;
  }
  it('lets only the matching x-admin-key bypass the public 500/IP budget', async () => {
    const server = adminApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      for (let i = 0; i < 500; i++) expect((await request(server).get('/api/source-leads?unlocated=1')).status).toBe(200);
      expect((await request(server).get('/api/source-leads?unlocated=1')).status).toBe(429);
      expect((await request(server).post('/api/source-lead-admin/records').set('x-admin-key', 'wrong-key')).status).toBe(429);
      const admin = await request(server).post('/api/source-lead-admin/records').set('x-admin-key', KEY);
      expect(admin.status).toBe(200);
      expect(admin.headers['ratelimit-limit']).toBe(String(ADMIN_REQUEST_LIMIT));
      expect(JSON.stringify(admin.headers)).not.toContain(KEY);
    } finally { server.close(); }
  });
  it('does not admit anyone when the server has no admin key configured', async () => {
    const instance = express();
    instance.use(adminRequestBudget(() => undefined));
    instance.use((_req, res) => res.json({ admin: res.locals.verifiedAdminRequest === true }));
    expect((await request(instance).get('/api/x').set('x-admin-key', '')).body.admin).toBe(false);
    expect((await request(instance).get('/api/x').set('x-admin-key', 'anything')).body.admin).toBe(false);
  });
  it('caps the admin credential at its own limit', async () => {
    const instance = express();
    instance.use(adminRequestBudget(() => KEY));
    instance.use((_req, res) => res.json({ ok: true }));
    const server = instance.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const first = await request(server).get('/api/x').set('x-admin-key', KEY);
      expect(first.headers['ratelimit-remaining']).toBe(String(ADMIN_REQUEST_LIMIT - 1));
    } finally { server.close(); }
  });
});

describe('worker poller budget', () => {
  const ok = (h: string | undefined) => h === 'Bearer synthetic-worker-token';
  function workerApp() {
    const instance = express();
    instance.use(workerRequestBudget(ok));
    instance.use(...websiteRateLimits(buildRoot));
    instance.use((_req, res) => res.json({ ok: true }));
    return instance;
  }
  it('keeps authenticated worker polling out of the public 500/IP budget', async () => {
    const server = workerApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      for (let i = 0; i < 500; i++) expect((await request(server).get('/api/source-leads?unlocated=1')).status).toBe(200);
      expect((await request(server).get('/api/source-leads?unlocated=1')).status).toBe(429);
      expect((await request(server).get('/api/internal/marketing/next').set('authorization', 'Bearer wrong')).status).toBe(429);
      const worker = await request(server).get('/api/internal/minimax-vision/next').set('authorization', 'Bearer synthetic-worker-token');
      expect(worker.status).toBe(200);
      expect(worker.headers['ratelimit-limit']).toBe(String(WORKER_REQUEST_LIMIT));
    } finally { server.close(); }
  });
  it('does not exempt the worker token on other paths', async () => {
    const instance = express();
    instance.use(workerRequestBudget(ok));
    instance.use((_req, res) => res.json({ worker: res.locals.verifiedWorkerRequest === true }));
    expect((await request(instance).get('/api/source-lead-admin/records').set('authorization', 'Bearer synthetic-worker-token')).body.worker).toBe(false);
    expect((await request(instance).get('/api/internal/marketing/next').set('authorization', 'Bearer synthetic-worker-token')).body.worker).toBe(true);
  });
});
