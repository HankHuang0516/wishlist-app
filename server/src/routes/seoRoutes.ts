import { Router } from 'express';
import fs from 'fs/promises';
import { getClientUrl } from '../config/constants';
import { catalogFirstPage, catalogPart, catalogReady, catalogSeoCount, catalogSeoPage } from '../lib/publicCatalog';
import { exploreBodyHtml, llmsTxt, robotsTxt, SITEMAP_SHARD_SIZE, sitemapIndexXml, urlsetXml, type ExploreSeoItem } from '../lib/seoPage';
import { productPriceLabel } from '../lib/shareMeta';
import { renderShareMetaHtml } from '../lib/shareMeta';
import { exploreHints, renderFirstScreenHints } from '../lib/firstScreenHints';

// SEO / AI-crawler surface: robots, sitemap index + product shards, llms.txt,
// and the explore list page with crawlable product links. Product pages
// themselves are answered by listingSharePageRoutes / sharePageRoutes.
// Everything here reads the same public catalogue scope as /api/discovery,
// so counts reconcile and sold/removed products drop out automatically.
// No API response shape changes: the shipped app reads none of these routes.

const productPath = (kind: string, refId: string) =>
    kind === 'listing' ? `/listings/${refId}` : `/products/${kind}/${refId}`;

const day = (d: Date) => d.toISOString().slice(0, 10);

// Sitemap shards are cacheable briefly; catalogue changes still show within
// the hour, and crawlers re-read sitemaps on their own schedule anyway.
const SITEMAP_CACHE = 'public, max-age=3600';

export function createSeoRoutes(clientIndexPath: string): Router {
    const router = Router();
    const origin = () => new URL(getClientUrl()).origin;

    router.get('/robots.txt', (_req, res) => {
        res.setHeader('Cache-Control', SITEMAP_CACHE);
        return res.type('text/plain').send(robotsTxt(origin()));
    });

    router.get('/llms.txt', (_req, res) => {
        res.setHeader('Cache-Control', SITEMAP_CACHE);
        return res.type('text/plain').send(llmsTxt(origin()));
    });

    router.get('/sitemap.xml', async (_req, res) => {
        try {
            const now = new Date();
            if (!(await catalogReady(now))) return res.status(503).type('text/plain').send('sitemap temporarily unavailable');
            const total = await catalogSeoCount(now, true);
            const shards = Math.max(1, Math.ceil(total / SITEMAP_SHARD_SIZE));
            res.setHeader('Cache-Control', SITEMAP_CACHE);
            res.setHeader('X-Sitemap-Products', String(total));
            return res.type('application/xml').send(sitemapIndexXml(origin(), shards, day(now)));
        } catch { return res.status(503).type('text/plain').send('sitemap temporarily unavailable'); }
    });

    router.get('/sitemaps/pages.xml', (_req, res) => {
        const o = origin(), today = day(new Date());
        res.setHeader('Cache-Control', SITEMAP_CACHE);
        return res.type('application/xml').send(urlsetXml([
            { loc: `${o}/`, lastmod: today },
            { loc: `${o}/explore`, lastmod: today },
        ]));
    });

    router.get('/sitemaps/products-:shard.xml', async (req, res) => {
        const shard = Number(req.params.shard);
        if (!Number.isInteger(shard) || shard < 0 || shard > 10000) return res.status(404).type('text/plain').send('not found');
        try {
            const now = new Date();
            if (!(await catalogReady(now))) return res.status(503).type('text/plain').send('sitemap temporarily unavailable');
            const rows = await catalogSeoPage(shard * SITEMAP_SHARD_SIZE, SITEMAP_SHARD_SIZE, now, true);
            if (!rows.length && shard > 0) return res.status(404).type('text/plain').send('not found');
            res.setHeader('Cache-Control', SITEMAP_CACHE);
            return res.type('application/xml').send(urlsetXml(rows.map(r => ({
                loc: origin() + productPath(r.kind, r.refId),
                lastmod: day(new Date(r.updatedAt)),
            }))));
        } catch { return res.status(503).type('text/plain').send('sitemap temporarily unavailable'); }
    });

    // Explore list page: own title/meta/canonical plus crawlable links to the
    // first products (the SPA replaces #root on load; first-screen hints kept).
    router.get('/explore', async (req, res, next) => {
        if (Object.keys(req.query).length) return next();
        try {
            const now = new Date(), o = origin();
            let items: ExploreSeoItem[] = [];
            if (await catalogReady(now)) {
                const rows = await catalogFirstPage(now, 24);
                const products = await catalogPart({ keys: rows.map(r => r.key) }, now, false, true).catch(() => []);
                const byKey = new Map(products.map(p => [p.key, p]));
                items = rows.map(r => {
                    const [kind, id] = r.key.split(':');
                    const p = byKey.get(r.key);
                    return {
                        href: productPath(kind, id), title: p?.title ?? '二手商品', scam: Boolean(p?.scamCaseUrl),
                        image: p?.thumbnailUrl ?? r.thumbnailUrl,
                        ...(p ? { priceLabel: productPriceLabel(p), meta: [p.county, p.sourceLabel].filter(Boolean).join(' · ') } : {}),
                    };
                });
            }
            let html = renderShareMetaHtml(await fs.readFile(clientIndexPath, 'utf8'), {
                type: 'website', url: `${o}/explore`, canonical: `${o}/explore`,
                title: '探索二手商品｜Wishlist.ai',
                description: '瀏覽附近的公開二手商品，每件商品都有獨立頁面可分享與收藏。',
                bodyHtml: exploreBodyHtml(items),
            });
            const hints = await exploreHints(now).catch(() => null);
            if (hints) html = renderFirstScreenHints(html, hints) ?? html;
            res.setHeader('Cache-Control', 'no-store');
            return res.type('html').send(html);
        } catch { return next(); }
    });

    return router;
}
