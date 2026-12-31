/* The server as somebody who is not signed in meets it, for tests that open the whole application.
 *
 * Each read below is one the server answers without a sign-in. That was read off the server's own routes
 * (server/src/routes): none of them stands behind authenticateToken. Look a read's route up there before adding it
 * here. A page that asks a visitor's browser for anything else is not a page a visitor can read.
 */
import { makeListing } from './marketplace';

export const visitorId = 'ab427730-60af-40c4-b568-37170d93e605', visitorWish = 'AbCdEfGhIjKlMnOpQrSt_-';

export const visitorProduct = (kind: 'source' | 'external') => ({ kind, id: visitorId, key: kind + ':' + visitorId, title: 'BenQ 合成螢幕', description: '公開來源參考', mainId: 'electronics', subId: 'monitors',
  price: 1200, priceText: '1200', currency: 'TWD', priceUnitVerified: true, photos: [{ id: 'a', url: 'https://example.invalid/a', thumbnailUrl: 'https://example.invalid/a' }], thumbnailUrl: 'https://example.invalid/a',
  county: '臺北市', district: null, condition: 'USED', stockStatus: 'UNKNOWN', canonicalUrl: 'https://example.invalid/original', detailPath: '/explore', sourceLabel: '公開來源',
  date: '2026-11-10T00:00:00Z', dateBasis: 'SOURCE_POST_RANGE', dateEarliest: null });
const catalogue = (items: unknown[], counts: { listing: number; source: number; external: number }) => ({ items, categories: [], nextCursor: null, snapshot: 'fixed', total: items.length,
  counts, counties: ['臺北市'], complete: true, generatedAt: '2026-11-10T00:00:00Z', unknownPriceExcluded: false });
export const visitorDiscovery = (kind: 'source' | 'external') => catalogue([visitorProduct(kind)], { listing: 0, source: kind === 'source' ? 1 : 0, external: kind === 'external' ? 1 : 0 });
export const visitorListing = { ...makeListing('二手檯燈'), id: visitorId, version: 3, description: '九成新', price: '590', owner: { id: 3, name: '賣家' }, location: { ...makeListing().location, district: '中山區' } };
export const visitorSharedWish = { name: '橘色桌燈', maxPrice: 1500, priceCurrency: 'TWD' };

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const reads: [RegExp, (found: RegExpExecArray) => unknown][] = [
  // listingRoutes: GET /:id is optionalAuthenticateToken.
  [new RegExp(`^/listings/${uuid}$`), () => visitorListing],
  // discoveryRoutes: the catalogue, the high-value feed and a single product take no sign-in (for-you and wish-matches do).
  [new RegExp(`^/discovery/products/(source|external)/${uuid}$`), found => visitorDiscovery(found[1] as 'source' | 'external')],
  [new RegExp(`^/discovery/products/listing/${uuid}$`), () => catalogue([], { listing: 0, source: 0, external: 0 })],
  [/^\/discovery(?:\/cp)?(?:\?[^#]*)?$/, () => visitorDiscovery('source')],
  // sharedWishRoutes: the token is the whole permission.
  [/^\/shared-wishes\/[A-Za-z0-9_-]{22}$/, () => visitorSharedWish],
  // productInterestRoutes: GET / is optionalAuthenticateToken.
  [/^\/product-interest\?keys=[^&#]+$/, () => ({ capturedAt: '2026-11-10T00:00:00Z', windowDays: 7, items: [] })],
  // sourceLeadRoutes: the public router.
  [/^\/source-leads\/(?:map|summary)$/, () => ({})],
  [/^\/source-leads\?[^#]*$/, () => ({})],
];

/** The answer to a read made without a sign-in, or undefined when the server keeps that read for somebody signed in.
 *  `path` is the address under /api, with its query. */
export function visitorRead(path: string): { body: unknown } | undefined {
  for (const [pattern, answer] of reads) { const found = pattern.exec(path); if (found) return { body: answer(found) }; }
  return undefined;
}

/** The one write a visitor may make: discoveryRoutes POST /products/:kind/:id/view takes no sign-in,
 *  counts the open anonymously and answers 204 with nothing. Anything else a visitor sends is refused. */
export function visitorView(row: { method: string; path: string }): boolean {
  return row.method === 'POST' && new RegExp(`^/discovery/products/(listing|source|external)/${uuid}/view$`).test(row.path);
}
