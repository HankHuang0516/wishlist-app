import { excludeScamFromSitemap, exploreBodyHtml, injectRootBody, llmsTxt, productBodyHtml, productJsonLd, robotsTxt, sitemapIndexXml, urlsetXml } from '../lib/seoPage';
import { productShareMeta, renderShareMetaHtml } from '../lib/shareMeta';
import { refreshScamBlacklist, resetScamBlacklistCacheForTest } from '../lib/scamBlacklist';
import type { DiscoveryProduct } from '../lib/discovery';

const product = {
    kind: 'source', id: '117a83ab-3192-4981-a7d5-f53d64f3c16d', key: 'source:117a83ab-3192-4981-a7d5-f53d64f3c16d',
    title: '黑色辦公椅 <script>', description: '二手辦公椅，保存良好', mainId: 'other', subId: 'misc',
    classificationMethod: 'UNCLASSIFIED', brand: null, price: 600, priceText: '600', currency: 'TWD',
    priceUnitVerified: true, thumbnailUrl: 'https://wishlist.eclawbot.com/thumb.jpg', photos: [],
    county: '臺中市', district: '東區', condition: 'USED', sourceLabel: 'facebook.com', stockStatus: 'UNKNOWN',
    canonicalUrl: 'https://example.com/post', detailPath: '/explore?view=source-leads', date: '2026-12-30T00:00:00.000Z',
    dateBasis: 'SOURCE_POST_RANGE', dateEarliest: null,
} as unknown as DiscoveryProduct;

const template = '<html><head><!-- LISTING_SHARE_META_START --><title>old</title><!-- LISTING_SHARE_META_END --></head><body><div id="root"></div></body></html>';

it('product page HTML carries canonical, JSON-LD and crawlable body without JS', () => {
    const html = renderShareMetaHtml(template, productShareMeta(product, 'https://wishlist.eclawbot.com'));
    expect(html).toContain('<link rel="canonical" href="https://wishlist.eclawbot.com/products/source/117a83ab-3192-4981-a7d5-f53d64f3c16d" />');
    expect(html).toContain('"@type":"Product"');
    expect(html).toContain('"price":600');
    expect(html).not.toContain('InStock'); // unknown stock is not invented
    expect(html).toMatch(/<h1 style="[^"]*font-size:clamp\(24px,6vw,30px\)[^"]*">黑色辦公椅 &lt;script&gt;<\/h1>/);
    expect(html).toContain('NT$ 600');
    expect(html).toContain('href="/explore"');
    expect(html).not.toContain('<div id="root"></div>');
});

it('json-ld escapes script breakouts and omits missing price', () => {
    const ld = productJsonLd({ name: 'x</script><script>alert(1)', description: 'd', url: 'https://e.example/p', price: null });
    expect(ld).not.toContain('</script><script>');
    expect(ld).not.toContain('offers');
});

it('body html escapes and root injection is a no-op without body', () => {
    expect(productBodyHtml({ name: '<b>', description: 'd', url: 'u', priceLabel: 'NT$ 1' })).toContain('&lt;b&gt;');
    expect(injectRootBody(template, '')).toBe(template);
});

it('pre-JS body is styled like the product page: capped photo, no horizontal overflow', () => {
    const body = productBodyHtml({
        name: '椅子', description: 'd', url: 'u', priceLabel: 'NT$ 600',
        image: 'https://wishlist.eclawbot.com/big.jpg',
    });
    expect(body).toContain('max-width:768px');
    expect(body).toContain('box-sizing:border-box');
    expect(body).toContain('overflow-wrap:anywhere');
    expect(body).toMatch(/<img style="[^"]*width:100%;max-width:100%;height:auto;aspect-ratio:1\/1;max-height:480px;object-fit:contain/);
    expect(body).toContain('font-size:24px'); // price, as on the real page
    const explore = exploreBodyHtml([{ href: '/products/source/x', title: '椅子', image: 'https://wishlist.eclawbot.com/t.jpg', priceLabel: 'NT$ 600', meta: '臺中市' }]);
    // Cards like the real explore grid, not a blue text-link list: wide
    // container, photo frame, inherit-colour card link crawlers can follow.
    expect(explore).toContain('max-width:1216px');
    expect(explore).toContain('display:grid');
    expect(explore).toContain('aspect-ratio:1/1.02');
    expect(explore).toContain('object-fit:cover');
    expect(explore).toContain('href="/products/source/x"');
    expect(explore).toContain('color:#1d1d1f;text-decoration:none');
    expect(explore).not.toContain('<ul');
    expect(explore).toContain('NT$ 600');
});

it('suspected-scam product: h1 labelled, noindex, no Product JSON-LD', () => {
    const scamProduct = {
        ...product, canonicalUrl: null,
        scamCaseUrl: 'https://eclawbot.com/scam-records/#case/11111111-1111-4111-8111-111111111111',
    } as unknown as DiscoveryProduct;
    const html = renderShareMetaHtml(template, productShareMeta(scamProduct, 'https://wishlist.eclawbot.com'));
    expect(html).toMatch(/<h1 style="[^"]*">疑似詐騙｜黑色辦公椅/);
    expect(html).toContain('疑似詐騙黑名單商品，請勿交易');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).not.toContain('"@type":"Product"');
    expect(html).not.toContain('application/ld+json');
    expect(html).toContain('<meta property="og:type" content="website" />');
    // The ordinary product keeps its JSON-LD and stays indexable.
    const normal = renderShareMetaHtml(template, productShareMeta(product, 'https://wishlist.eclawbot.com'));
    expect(normal).toContain('"@type":"Product"');
    expect(normal).not.toContain('noindex');
});

it('sitemap rows exclude suspected-scam products (blacklist read-time)', async () => {
    process.env.SCAM_RECORDS_API_URL = 'https://scam-records.example.invalid';
    const realFetch = global.fetch;
    global.fetch = jest.fn(async (url: string) => ({
        ok: true, status: 200,
        json: async () => url.endsWith('/scam-records/api/cases')
            ? { cases: [{ id: '11111111-1111-4111-8111-111111111111', platform: 'Threads', accountName: '@qa-scam-account', accountUrl: 'https://www.threads.com/@qa-scam-account' }] }
            : { case: { id: '11111111-1111-4111-8111-111111111111', platform: 'Threads', accountName: '@qa-scam-account', posts: [] } },
    })) as unknown as typeof fetch;
    try {
        resetScamBlacklistCacheForTest();
        await refreshScamBlacklist();
        const rows = [
            { kind: 'source', refId: 'scam-1', canonicalUrl: 'https://www.threads.com/@qa-scam-account/post/ABC' },
            { kind: 'source', refId: 'ok-1', canonicalUrl: 'https://www.threads.com/@someoneelse/post/XYZ' },
            { kind: 'listing', refId: 'ok-2', canonicalUrl: null },
        ];
        expect(excludeScamFromSitemap(rows).map(r => r.refId)).toEqual(['ok-1', 'ok-2']);
    } finally {
        global.fetch = realFetch;
        delete process.env.SCAM_RECORDS_API_URL;
        resetScamBlacklistCacheForTest();
    }
});

it('robots, llms and sitemaps are well-formed and point at each other', () => {
    expect(robotsTxt('https://wishlist.eclawbot.com')).toContain('Sitemap: https://wishlist.eclawbot.com/sitemap.xml');
    expect(llmsTxt('https://wishlist.eclawbot.com')).toContain('/sitemap.xml');
    const index = sitemapIndexXml('https://wishlist.eclawbot.com', 9, '2026-12-30');
    expect(index.match(/<sitemap>/g)).toHaveLength(10); // pages + 9 product shards
    expect(urlsetXml([{ loc: 'https://e.example/a?x=1&y=2', lastmod: '2026-12-30' }])).toContain('a?x=1&amp;y=2');
});
