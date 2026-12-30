// Server-rendered SEO body + structured data for public product pages.
// Crawlers that do not run JavaScript (search engines and AI bots) read only
// the first HTML: the SPA shell alone gives them an empty <div id="root">.
// The markup injected here is replaced by React on load (createRoot), so
// visitors see the ordinary page; nothing private is ever included — callers
// pass only fields already public on the product page.
//
// Buyers on a slow network also see this markup before the JS bundle runs,
// so it carries inline styles close to the real product page (white card,
// max-width 768px, 20px padding, 24-30px title, blue 24px price, photo
// capped to the card width and 480px tall): the swap to React must not
// flash an unstyled giant title/photo or shift the layout sideways.
import { scamCaseUrlFor } from './scamBlacklist';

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
    /** Suspected-scam blacklist product: labelled, noindex, no Product JSON-LD, kept out of the sitemap. */
    scam?: boolean;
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

// Persisted in <head> (React replaces #root, not this): reserves a
// viewport of height for the app's <main> while it shows its short loading
// state, so the footer stays below the fold instead of jumping up into
// view and back down when the product arrives (CLS, board card 1384).
export const rootMinHeightStyle = '  <style>#root main{min-height:calc(100dvh - 57px)}</style>';

export const canonicalTag = (url: string) => `  <link rel="canonical" href="${escapeHtml(url)}" />`;

// Inline styles mirroring the real app shell + product page (header bar,
// white rounded card with 12px side margins, stone text, blue price), so
// the pre-JS paint on a slow network already sits where React will put the
// page: same header height, same card box, photo in a capped frame, and a
// viewport-tall card so the footer never starts on-screen and jumps away.
// Measured CLS (board card 1384 evidence) must stay at or below the empty-
// #root production baseline; keep these boxes aligned with the real page.
const FONT = `font-family:system-ui,-apple-system,'Segoe UI','Noto Sans TC',sans-serif`;
const HEADER = `box-sizing:border-box;height:57px;padding:16px;background:#fff;border-bottom:1px solid #e7e5e4;color:#1c1917;${FONT};font-size:18px;font-weight:700;line-height:24px`;
const CARD = `box-sizing:border-box;width:calc(100% - 24px);max-width:768px;min-height:calc(100dvh - 81px);margin:12px auto;padding:20px;background:#fff;border:1px solid #e7e5e4;border-radius:24px;color:#1c1917;${FONT};overflow-wrap:anywhere`;
const H1 = `margin:0 0 12px;font-size:clamp(24px,6vw,30px);line-height:1.3;font-weight:700;color:#1c1917`;
const PRICE = `margin:0 0 16px;font-size:24px;line-height:1.35;font-weight:600;color:#1d4ed8`;
const IMG = `display:block;box-sizing:border-box;width:100%;max-width:100%;height:auto;aspect-ratio:1/1;max-height:480px;object-fit:contain;margin:0 0 16px;border-radius:16px;background:#f5f5f4`;
const TEXT = `margin:0 0 12px;font-size:16px;line-height:1.6;color:#44403c`;
const LINKS = `margin:16px 0 0;font-size:16px;line-height:1.6`;
const LINK = `color:#1e40af`;
const SCAM = `margin:0 0 12px;padding:12px;border-radius:12px;background:#fef2f2;color:#b91c1c;font-size:16px;line-height:1.6;font-weight:700`;
const shell = (inner: string) => `<div style="${HEADER}">Wishlist.ai</div><main style="${CARD}">${inner}</main>`;

/** Visible-to-crawlers product body placed inside #root; React replaces it on load. */
export function productBodyHtml(p: SeoProduct & { priceLabel: string; sourceLabel?: string }): string {
    const parts = [
        p.scam ? `<p style="${SCAM}">疑似詐騙黑名單商品，請勿交易</p>` : '',
        `<h1 style="${H1}">${p.scam ? '疑似詐騙｜' : ''}${escapeHtml(p.name)}</h1>`,
        p.image ? `<img style="${IMG}" src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" />` : '',
        `<p style="${PRICE}">${escapeHtml(p.priceLabel)}</p>`,
        `<p style="${TEXT}">${escapeHtml(p.description)}</p>`,
        p.sourceLabel ? `<p style="${TEXT}">${escapeHtml(p.sourceLabel)}</p>` : '',
        `<p style="${LINKS}"><a style="${LINK}" href="/explore">探索更多二手商品</a> · <a style="${LINK}" href="/">Wishlist.ai 首頁</a></p>`,
    ];
    return shell(parts.filter(Boolean).join(''));
}

/** Crawlable explore list body inside #root, styled like the product body. */
export function exploreBodyHtml(items: Array<{ href: string; title: string; scam?: boolean }>): string {
    const links = items.map(i =>
        `<li style="margin:0 0 8px"><a style="${LINK}" href="${escapeHtml(i.href)}">${i.scam ? '疑似詐騙｜' : ''}${escapeHtml(i.title)}</a></li>`).join('');
    return shell(`<h1 style="${H1}">探索二手商品</h1>`
        + `<ul style="margin:0;padding:0 0 0 20px;font-size:16px;line-height:1.6">${links}</ul>`
        + `<p style="${LINKS}"><a style="${LINK}" href="/">Wishlist.ai 首頁</a></p>`);
}

/**
 * Sitemap rows with suspected-scam products removed. The blacklist verdict
 * is read-time (cases publish/withdraw without a catalogue rebuild), so the
 * filter runs here against each row's source URL, exactly as the product
 * page derives its label. Removing this filter re-lists scam products in
 * the sitemap; seoPage.test.ts pins that.
 */
export function excludeScamFromSitemap<T extends { canonicalUrl?: string | null }>(rows: T[]): T[] {
    return rows.filter(r => !r.canonicalUrl || !scamCaseUrlFor(r.canonicalUrl));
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
