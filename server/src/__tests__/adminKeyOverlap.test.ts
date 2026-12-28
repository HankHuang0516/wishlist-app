import express from 'express';
import request from 'supertest';
import { adminKeyAdmission, countAdminKeyUse, flushAdminKeyUse, previousAdminKey } from '../lib/adminAdmission';
import { marketplaceAdmin } from '../middleware/marketplaceAdmin';

// Synthetic values only.
const current = 'synthetic-current-admin-key', previous = 'synthetic-previous-admin-key', saved = { ...process.env };
const soon = () => new Date(Date.now() + 60_000).toISOString();
beforeEach(() => { process.env.ADMIN_API_KEY = current; process.env.ADMIN_API_KEY_PREVIOUS = previous; process.env.ADMIN_API_KEY_PREVIOUS_UNTIL = soon(); flushAdminKeyUse(() => {}); });
afterAll(() => { process.env = saved; flushAdminKeyUse(() => {}); });

describe('replacing the admin key without a gap', () => {
    it('accepts both keys during the overlap and says which one was used', () => {
        expect(adminKeyAdmission(current, current)).toEqual({ admission: 'AUTHORIZED', used: 'current' });
        expect(adminKeyAdmission(current, previous)).toEqual({ admission: 'AUTHORIZED', used: 'previous' });
        expect(adminKeyAdmission(current, 'wrong')).toEqual({ admission: 'DENIED' });
    });
    it.each([undefined, '', 'not-a-time', '2020-01-01T00:00:00Z'])('refuses the previous key without a time still ahead: %s', until => {
        if (until === undefined) delete process.env.ADMIN_API_KEY_PREVIOUS_UNTIL; else process.env.ADMIN_API_KEY_PREVIOUS_UNTIL = until;
        expect(previousAdminKey()).toBeUndefined();
        expect(adminKeyAdmission(current, previous)).toEqual({ admission: 'DENIED' });
    });
    it('refuses it once the variable is gone, and never opens a server without a current key', () => {
        delete process.env.ADMIN_API_KEY_PREVIOUS; expect(adminKeyAdmission(current, previous)).toEqual({ admission: 'DENIED' });
        process.env.ADMIN_API_KEY_PREVIOUS = previous; expect(adminKeyAdmission(undefined, previous)).toEqual({ admission: 'DISABLED' });
        expect(adminKeyAdmission('another-credential', previous)).toEqual({ admission: 'DENIED' });
    });
    it('logs counts by route group and never a value', () => {
        countAdminKeyUse('current', '/api/admin/stats'); countAdminKeyUse('previous', '/api/source-lead-admin/records/1234/photos'); countAdminKeyUse('previous', '/api/source-lead-admin/records');
        const lines: string[] = []; flushAdminKeyUse(line => lines.push(line));
        expect(lines).toEqual(['[admin-key] current=1 previous:source-lead-admin=2']);
    });
});

describe('admin pages', () => {
    const app = express().get('/x', marketplaceAdmin(() => process.env.ADMIN_API_KEY), (_q, r) => r.json({ ok: true }));
    it('take the key in the header only', async () => {
        expect((await request(app).get('/x').set('x-admin-key', current)).status).toBe(200);
        expect((await request(app).get('/x').set('x-admin-key', previous)).status).toBe(200);
        expect((await request(app).get('/x').query({ key: current })).status).toBe(400);
        expect((await request(app).get('/x')).status).toBe(401);
    });
    it('covers every /api/admin page except the public health check', () => {
        const source = require('fs').readFileSync(require('path').join(__dirname, '../routes/adminRoutes.ts'), 'utf8') as string;
        const open = [...source.matchAll(/router\.(?:get|post|put|patch|delete)\('([^']+)',(?!\s*adminAuth)/g)].map(m => m[1]);
        expect(open).toEqual(['/health']); expect(source).not.toMatch(/query\.key/);
    });
});
