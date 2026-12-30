// Server-rendered SEO body + structured data for public product pages.
// Crawlers that do not run JavaScript (search engines and AI bots) read only
// the first HTML: the SPA shell alone gives them an empty <div id="root">.
// The markup injected here is replaced by React on load (createRoot), so
// visitors see the ordinary page; nothing private is ever included — callers
// pass only fields already public on the product page.

export const escapeHtml = (value: string) =>
    value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type SeoProduct = {
    name: string;
    description: string;
    url: string; // canonical, no tracking/version query
    image?: string;
    price?: number | null;
    priceCurrency?: string;
    availability?: 'InStock' | 'OutOfStock' | 'PreOrder';
    condition?: 'NewCondition' | 'UsedCondition';
    brand?: string | null;
};

/** schema.org Product JSON-LD. Fields the data does not have are omitted, never invented. */
export function productJsonLd(p: SeoProduct): string {
    const data: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: p.name,
        description: p.description,
        url: p.url,
    };
    if (p.image) data.image = [p.image];
    if (p.brand) data.brand = { '@type': 'Brand', name: p.brand };
    if (p.price !== null && p.price !== undefined && Number.isFinite(p.price)) {
        data.offers = {
            '@type': 'Offer',
            url: p.url,
            priceCurrency: p.priceCurrency ?? 'TWD',
            price: p.price,
            ...(p.availability ? { availability: `https://schema.org/${p.availability}` } : {}),
            ...(p.condition ? { itemCondition: `https://schema.org/${p.condition}` } : {}),
        };
    }
    // No "<" may appear inside <script>: it could close the element early.
    return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

export const canonicalTag = (url: string) => `  <link rel="canonical" href="${escapeHtml(url)}" />`;

/** Visible-to-crawlers product body placed inside #root; React replaces it on load. */
export function productBodyHtml(p: SeoProduct & { priceLabel: string; sourceLabel?: string }): string {
    const parts = [
        `<main><h1>${escapeHtml(p.name)}</h1>`,
        `<p>${escapeHtml(p.priceLabel)}</p>`,
        p.image ? `<img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" />` : '',
        `<p>${escapeHtml(p.description)}</p>`,
        p.sourceLabel ? `<p>${escapeHtml(p.sourceLabel)}</p>` : '',
        `<p><a href="/explore">探索更多二手商品</a> · <a href="/">Wishlist.ai 首頁</a></p></main>`,
    ];
    return parts.filter(Boolean).join('');
}

/** Put server-rendered body markup into the SPA shell's #root. */
export function injectRootBody(template: string, bodyHtml: string): string {
    if (!bodyHtml) return template;
    return template.replace('<div id="root"></div>', () => `<div id="root">${bodyHtml}</div>`);
}

export const xmlEscape = escapeHtml;

export function sitemapIndexXml(origin: string, shardCount: number, lastmod: string): string {
    const shards = Array.from({ length: shardCount }, (_, i) =>
        `  <sitemap><loc>${xmlEscape(origin)}/sitemaps/products-${i}.xml</loc><lastmod>${lastmod}</lastmod></sitemap>`);
    return ['<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        `  <sitemap><loc>${xmlEscape(origin)}/sitemaps/pages.xml</loc><lastmod>${lastmod}</lastmod></sitemap>`,
        ...shards, '</sitemapindex>', ''].join('\n');
}

export function urlsetXml(urls: Array<{ loc: string; lastmod?: string }>): string {
    const rows = urls.map(u =>
        `  <url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`);
    return ['<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...rows, '</urlset>', ''].join('\n');
}

export const SITEMAP_SHARD_SIZE = 10000;

export function robotsTxt(origin: string): string {
    return [
        '# Wishlist.ai robots.txt',
        '# Public product pages are open to search engines and AI crawlers.',
        '',
        'User-agent: *',
        'Allow: /',
        'Allow: /api/swagger.json',
        'Allow: /api/ai-guide',
        'Allow: /.well-known/ai-plugin.json',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
    ].join('\n');
}

export function llmsTxt(origin: string): string {
    return [
        '# Wishlist.ai',
        '',
        '> 二手商品探索平台。每個公開商品都有獨立頁面，伺服器端直接輸出商品名、價格、圖片與 JSON-LD，不需執行 JavaScript 即可讀取。',
        '',
        '## 商品',
        `- [探索商品](${origin}/explore): 公開二手商品列表`,
        `- [Sitemap](${origin}/sitemap.xml): 全部公開商品頁面清單（分片）`,
        '',
        '## API',
        `- [AI guide](${origin}/api/ai-guide)`,
        `- [OpenAPI](${origin}/api/swagger.json)`,
        '',
        '私人願望清單與會員資料不在公開頁面與 sitemap 內。',
        '',
    ].join('\n');
}
