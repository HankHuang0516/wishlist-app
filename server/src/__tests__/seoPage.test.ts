import { injectRootBody, llmsTxt, productBodyHtml, productJsonLd, robotsTxt, sitemapIndexXml, urlsetXml } from '../lib/seoPage';
import { productShareMeta, renderShareMetaHtml } from '../lib/shareMeta';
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
    expect(html).toContain('<h1>黑色辦公椅 &lt;script&gt;</h1>');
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

it('robots, llms and sitemaps are well-formed and point at each other', () => {
    expect(robotsTxt('https://wishlist.eclawbot.com')).toContain('Sitemap: https://wishlist.eclawbot.com/sitemap.xml');
    expect(llmsTxt('https://wishlist.eclawbot.com')).toContain('/sitemap.xml');
    const index = sitemapIndexXml('https://wishlist.eclawbot.com', 9, '2026-12-30');
    expect(index.match(/<sitemap>/g)).toHaveLength(10); // pages + 9 product shards
    expect(urlsetXml([{ loc: 'https://e.example/a?x=1&y=2', lastmod: '2026-12-30' }])).toContain('a?x=1&amp;y=2');
});
