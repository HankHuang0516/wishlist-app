import type { DiscoveryProduct } from './discovery';
import { scamCaseUrlFor } from './scamBlacklist';
import { sourceDescription } from './sourceDescription';
import { shownSummary } from './noAreaCopy';
import type { SharedWish } from './wishShare';
import { canonicalTag, injectRootBody, productBodyHtml, productJsonLd, rootMinHeightStyle } from './seoPage';

// A shared address shows its own name, price and picture in the preview LINE and other apps draw before anyone opens
// it. Those apps read only the first HTML, so the page's general description (between the two markers in index.html)
// is replaced there. A listing's own page does the same in listingShareMeta.ts.
const START = '<!-- LISTING_SHARE_META_START -->';
const END = '<!-- LISTING_SHARE_META_END -->';

export type ShareMeta = { url: string; title: string; description: string; type: 'product' | 'website'; image?: { url: string; alt: string }; canonical?: string; jsonLd?: string; bodyHtml?: string; noindex?: boolean };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
const meta = (attribute: 'name' | 'property', key: string, value: string) => `  <meta ${attribute}="${key}" content="${escapeHtml(value)}" />`;
const oneLine = (value: string, length: number) => value.replace(/\s+/g, ' ').trim().slice(0, length);
const amount = (value: number) => new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 }).format(value);

export function renderShareMetaHtml(template: string, share: ShareMeta): string {
    const start = template.indexOf(START), end = template.indexOf(END, start + START.length);
    if (start < 0 || end < 0 || template.indexOf(START, start + START.length) >= 0 || template.indexOf(END, end + END.length) >= 0) {
        throw new Error('Share metadata markers are missing or duplicated');
    }
    const tags = [
        `  <title>${escapeHtml(share.title)}</title>`,
        canonicalTag(share.canonical ?? share.url),
        ...(share.bodyHtml ? [rootMinHeightStyle] : []),
        ...(share.noindex ? [meta('name', 'robots', 'noindex, nofollow')] : []),
        ...(share.jsonLd ? [`  ${share.jsonLd}`] : []),
        meta('name', 'title', share.title),
        meta('name', 'description', share.description),
        meta('property', 'og:type', share.type),
        meta('property', 'og:url', share.url),
        meta('property', 'og:title', share.title),
        meta('property', 'og:description', share.description),
        ...(share.image ? [meta('property', 'og:image', share.image.url), meta('property', 'og:image:alt', share.image.alt)] : []),
        meta('property', 'og:locale', 'zh_TW'),
        meta('property', 'og:site_name', 'Wishlist.ai'),
        meta('property', 'twitter:card', share.image ? 'summary_large_image' : 'summary'),
        meta('property', 'twitter:url', share.url),
        meta('property', 'twitter:title', share.title),
        meta('property', 'twitter:description', share.description),
        ...(share.image ? [meta('property', 'twitter:image', share.image.url)] : []),
    ].join('\n');
    return injectRootBody(`${template.slice(0, start)}${START}\n${tags}\n  ${template.slice(end)}`, share.bodyHtml ?? '');
}

export const productPriceLabel = (product: Pick<DiscoveryProduct, 'price' | 'currency' | 'priceText'>) =>
    product.price === 0 ? '免費贈送' : product.price !== null && product.currency === 'TWD' ? `NT$ ${amount(product.price)}` : oneLine(product.priceText, 40) || '價格待詢問';

/** A public-source or partner product's own page: /products/<kind>/<id>. */
export function productShareMeta(product: DiscoveryProduct, siteUrl: string): ShareMeta {
    const origin = new URL(siteUrl).origin, price = productPriceLabel(product), details = oneLine(product.kind === 'source' ? sourceDescription(shownSummary(product.description, !!product.canonicalUrl)) : product.description, 160);
    // A blacklisted seller's product stays listed with a red 疑似詐騙 label; the share preview must say so too,
    // or a forwarded link would look like an ordinary listing. Always derive from the source URL when there
    // is one: a stored scamCaseUrl may predate the case being published or withdrawn.
    const scam = product.canonicalUrl ? scamCaseUrlFor(product.canonicalUrl) : product.scamCaseUrl;
    let image: ShareMeta['image'];
    try { if (product.thumbnailUrl) image = { url: new URL(product.thumbnailUrl, origin).toString(), alt: `${product.title}商品照片` }; } catch { /* No picture in the preview. */ }
    const url = `${origin}/products/${product.kind}/${product.id}`;
    const seo = {
        name: product.title, description: details || product.title, url, scam: Boolean(scam),
        ...(image ? { image: image.url } : {}),
        price: product.price, priceCurrency: product.currency ?? 'TWD',
        // Source/partner stock is not confirmed here; do not claim InStock.
        ...(product.stockStatus === 'IN_STOCK' ? { availability: 'InStock' as const } : product.stockStatus === 'OUT_OF_STOCK' ? { availability: 'OutOfStock' as const } : {}),
        ...(product.condition === 'NEW' ? { condition: 'NewCondition' as const } : product.condition === 'USED' ? { condition: 'UsedCondition' as const } : {}),
        brand: product.brand ?? null,
    };
    // Suspected-scam products stay reachable with their warning label, but
    // search engines and AI crawlers must not index or recommend them as an
    // ordinary product: noindex, no Product JSON-LD, og:type website, and
    // the sitemap excludes them (publicCatalog catalogSeo*).
    return {
        type: scam ? 'website' : 'product', url, canonical: url,
        ...(scam ? { noindex: true } : { jsonLd: productJsonLd(seo) }),
        bodyHtml: productBodyHtml({ ...seo, priceLabel: price, sourceLabel: product.sourceLabel ? `來源：${product.sourceLabel}` : undefined }),
        title: `${scam ? '疑似詐騙｜' : ''}${product.title}｜${price}｜Wishlist.ai`,
        description: scam ? `疑似詐騙黑名單商品，請勿交易 · ${price}${details ? ` · ${details}` : ''}` : `公開來源商品 · ${price} · 庫存待確認${details ? ` · ${details}` : ''}`,
        ...(image ? { image } : {}),
    };
}

/** A wish its owner shared. The preview says what the page says: the name and the budget, nothing else. */
export function sharedWishMeta(wish: SharedWish, token: string, siteUrl: string): ShareMeta {
    const origin = new URL(siteUrl).origin;
    const budget = wish.maxPrice === null ? '' : `，預算 ${wish.priceCurrency ?? ''} ${amount(wish.maxPrice)}`.replace(/\s+/g, ' ');
    return {
        type: 'website', url: `${origin}/shared-wishes/${token}`,
        title: `願望：${oneLine(wish.name, 80)}｜Wishlist.ai`,
        description: `有人許了這個願望${budget}。如果你剛好看到，告訴對方吧！`,
    };
}
