/** A gift email, opened the way its reader opens it (Hank 2026-12-01: a link in the email showed 「探索連結參數不正確」,
 *  「這是明顯e2e的嚴重問題」). The real gift worker writes the email for a real follower; every product link in it is
 *  opened in Chrome against the built web page and the real public routes, on an isolated DB. A link that names the
 *  catalogue's internal explore query (what emails of Web 2.0.862–2.0.866 carried) must land on the product page too. */
import { webQaArgs, webQaBrowser } from './webQaBrowser';
import express from 'express';
import request from 'supertest';
import { createServer } from 'http';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';

describe('gift email links open the product they name (built web, real worker, isolated DB)', () => {
  const origin = 'https://wishlist-gift-mail-qa.invalid', root = path.resolve(__dirname, '../../../../client/dist');
  const title = '合成E2E實木書桌' + randomUUID().slice(0, 6), errors: string[] = [];
  let server: any, browser: any, db: any, leadId = '', userId = 0;
  const saved = { api: process.env.API_URL, client: process.env.CLIENT_URL, enabled: process.env.SOURCE_LEADS_PUBLIC_ENABLED, off: process.env.PUBLIC_CATALOG_DISABLED };
  const restore = (name: string, value: string | undefined) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };

  beforeAll(async () => {
    require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw Error('Equal isolated DB required');
    if (!fs.existsSync(path.join(root, 'index.html'))) throw Error('Build the web page first (client: npm run build)');
    Object.assign(process.env, { API_URL: origin + '/api', CLIENT_URL: origin, SOURCE_LEADS_PUBLIC_ENABLED: '1' }); delete process.env.PUBLIC_CATALOG_DISABLED;
    db = require('../../../dist/lib/prisma').default;
    const { parseLead } = require('../../../dist/lib/sourceLeadRules');
    const canonicalUrl = 'https://www.dcard.tw/f/synthetic_secondhand/p/' + Date.now(), posted = new Date(Date.now() - 600_000).toISOString();
    const lead = await db.externalSourceLead.create({ data: parseLead({ archiveItemId: 'SYNTHETIC-GIFT-MAIL-' + randomUUID(), libraryFileId: 'libfile_' + 'd'.repeat(32), archiveVersion: 3, archiveSha256: 'd'.repeat(64),
      title: '來源線索：' + title, summary: '隔離測試來源，非真實贈送。', canonicalUrl, county: '臺南市', district: '永康區', publicPlaceName: '合成公開面交點', publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.236,
      postedEarliestAt: posted, postedLatestAt: posted, checkedAt: new Date().toISOString(),
      evidence: { sourceUrl: canonicalUrl, sourcePublic: true, publicSourceRef: 'self:synthetic-public', dateRef: 'self:synthetic-date', locationRef: 'self:synthetic-location', coordinateRef: 'self:synthetic-coordinate',
        locationSourceUrl: 'https://public.example.invalid/place/qa', coordinateSourceUrl: 'https://public.example.invalid/map/qa', publicPlace: true, locationType: 'PUBLIC_MEETING_POINT', sourceMeetingPointConfirmed: true,
        independentlyReviewed: true, selfWrittenSummary: true, noCopiedTextOrImages: true, noPrivateData: true, reviewRef: 'self:synthetic-review',
        publicFacts: { priceText: '免費贈送', priceUnitStatus: 'SOURCE_STATED', currencyStatus: 'TWD', sourceAccessNotice: '合成公開來源。', originalDateLabel: '合成刊登時間', locationRelation: '概略位置，非取貨點。', coordinateQualityNotes: [] } } }) });
    leadId = lead.id;
    await require('../../../dist/lib/publicCatalog').rebuildCatalogRows([{ kind: 'source', refId: leadId }]);
    const past = new Date(Date.now() - 60_000);
    userId = (await db.user.create({ data: { phoneNumber: 'synthetic-gift-mail-' + randomUUID(), email: 'gift-mail-' + randomUUID().slice(0, 8) + '@example.invalid', isEmailVerified: true, password: 'unused', name: '合成' } })).id;
    await db.giftWatch.create({ data: { userId, types: ['home'], email: true, pushedThrough: past, emailedThrough: past, askedThrough: past } });
    const app = express(); app.use(express.json());
    app.use('/api/discovery', require('../../../dist/routes/discoveryRoutes').createDiscoveryRoutes());
    app.use('/api/source-leads', require('../../../dist/routes/sourceLeadRoutes').createSourceLeadRoutes());
    server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const qa = webQaBrowser(); browser = await qa.puppeteer.launch({ executablePath: qa.executablePath, headless: true, args: ['--no-first-run', ...webQaArgs] });
  }, 90_000);
  afterAll(async () => {
    if (browser) await browser.close();
    if (server?.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    if (db) {
      if (leadId) { await db.giftArrival.deleteMany({ where: { productKey: 'source:' + leadId } }); await db.publicCatalogEntry.deleteMany({ where: { key: 'source:' + leadId } }); await db.externalSourceLead.deleteMany({ where: { id: leadId } }); }
      if (userId) await db.user.deleteMany({ where: { id: userId } });
      await db.$disconnect();
    }
    restore('API_URL', saved.api); restore('CLIENT_URL', saved.client); restore('SOURCE_LEADS_PUBLIC_ENABLED', saved.enabled); restore('PUBLIC_CATALOG_DISABLED', saved.off);
  });

  async function open(url: string) {
    const page = await browser.newPage(); await page.setRequestInterception(true);
    page.on('pageerror', (e: Error) => errors.push(e.message));
    await page.evaluateOnNewDocument((host: string) => { if (window === window.top && location.origin === host) localStorage.setItem('user-locale', 'zh-TW'); }, origin);
    page.on('request', async (req: any) => { try {
      const u = new URL(req.url()); if (u.protocol === 'blob:' || u.protocol === 'data:') { await req.continue(); return; }
      if (u.origin !== origin) { await req.abort(); return; }
      if (u.pathname.startsWith('/api/')) {
        const result = await (request(server) as any)[req.method().toLowerCase()](u.pathname + u.search);
        await req.respond({ status: result.status, contentType: result.headers['content-type'] || 'application/json', body: Buffer.isBuffer(result.body) ? result.body : result.text }); return;
      }
      const target = path.resolve(root, u.pathname === '/' ? 'index.html' : '.' + u.pathname);
      const asset = target.startsWith(root + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(root, 'index.html');
      const ext = path.extname(asset);
      await req.respond({ status: 200, contentType: ext === '.js' ? 'application/javascript' : ext === '.css' ? 'text/css' : ext === '.png' ? 'image/png' : ext === '.svg' ? 'image/svg+xml' : ext === '.webmanifest' || ext === '.json' ? 'application/json' : 'text/html', body: fs.readFileSync(asset) });
    } catch { try { await req.abort(); } catch { /* page closed */ } } });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return page;
  }
  const bodyText = (page: any) => page.evaluate(() => document.body.innerText);

  test('every product link of the email opens that product; an old email link lands there too', async () => {
    const sent: { to: string; html: string }[] = [];
    await require('../../../dist/lib/giftWatch').processGiftArrivals(new Date(), async (to: string, _subject: string, html: string) => { sent.push({ to, html }); return { success: true }; });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } }), mail = sent.find(m => m.to === user.email);
    expect(mail).toBeTruthy();
    const links = [...mail!.html.matchAll(/href="([^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&'));
    const product = links.find(l => l.includes(leadId))!;
    expect(product).toBe(origin + '/products/source/' + leadId);
    for (const l of links) expect(new URL(l).search).not.toMatch(/view=/);

    // The link as the email gives it: the product's own page, its name and 免費贈送, no error.
    const page = await open(product);
    await page.waitForFunction((t: string) => document.body.innerText.includes(t), { timeout: 20_000 }, title);
    const shown = await bodyText(page);
    expect(shown).toContain('免費贈送'); expect(shown).not.toMatch(/參數不正確|暫時無法載入商品|404/);
    expect(await page.evaluate(() => location.pathname)).toBe('/products/source/' + leadId);
    await page.close();

    // The link an email of Web 2.0.862–2.0.866 carried for this same gift (the catalogue's detailPath).
    const arrival = await db.giftArrival.findUniqueOrThrow({ where: { productKey: 'source:' + leadId } });
    expect(arrival.detailPath).toMatch(/^\/explore\?view=source-leads&source=/);
    const old = await open(origin + arrival.detailPath);
    await old.waitForFunction((t: string) => document.body.innerText.includes(t), { timeout: 20_000 }, title);
    expect(await bodyText(old)).not.toMatch(/參數不正確/);
    expect(await old.evaluate(() => location.pathname + location.search)).toBe('/products/source/' + leadId);
    await old.close();
    expect(errors).toEqual([]);
  }, 90_000);
});
