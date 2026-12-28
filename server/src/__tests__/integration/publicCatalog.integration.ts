import express from 'express';
import { randomUUID } from 'crypto';
import prisma from '../../lib/prisma';
import { parseLead, leadCurrent } from '../../lib/sourceLeadRules';
import { countyIllustration, COUNTY_ILLUSTRATION_LABEL, COUNTY_ILLUSTRATION_SOURCE, UNKNOWN_SOURCE_DISTRICT } from '../../lib/sourceCountyIllustration';
import { countyOptions, discoveryHash, discoveryPage, discoveryQuery, recommendDiscovery, recommendedDiscovery, retailStanding, scanDiscovery, wishMatchGroups, WISH_MATCH_ITEMS, type DiscoveryProduct } from '../../lib/discovery';
import { attachCp, cpTargets, evaluateCp, type CpTarget } from '../../lib/discoveryCp';
import { cpCoverage } from '../../lib/cpCoverage';
import { normalizeWish } from '../../lib/wishlistMatch';
import * as publicCatalog from '../../lib/publicCatalog';
import { buildCatalog, catalogCounties, catalogDiscoveryPage, catalogEach, catalogFirstPage, catalogPart, catalogProduct, catalogProducts, catalogReady, catalogSourceCount, catalogSourceMap, forgetRetailStandings, reconcileCatalog, takeMarks } from '../../lib/publicCatalog';
import { retailBinding, retailIdentity, retailObservation, retailReferences } from '../../lib/retailPrices';
import { retailMsrpTable } from '../../lib/retailMsrpTable';
import { groupSourceMap, scanSourceMap } from '../../lib/sourceLeadMap';
import { createDiscoveryRoutes } from '../../routes/discoveryRoutes';
import { createRetailPriceAdmin } from '../../routes/retailPriceRoutes';
import { createSourceLeadRoutes } from '../../routes/sourceLeadRoutes';
import { createLoopbackRequest } from './loopbackHttp';
import path from 'path';
import { createSharePageRoutes } from '../../routes/sharePageRoutes';
require('../../../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.TEST_DATABASE_URL);
if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw Error('Isolated DB required');

const ADMIN = 'synthetic-catalog-admin';
const app = express(); app.use(express.json()); app.use('/discovery', createDiscoveryRoutes()); app.use('/source-leads', createSourceLeadRoutes()); app.use('/retail', createRetailPriceAdmin(() => ADMIN));
const http = createLoopbackRequest(app);
const share = express(); share.use(createSharePageRoutes(path.resolve(__dirname, '../../../../client/index.html')));
const page = createLoopbackRequest(share);
const run = randomUUID().slice(0, 8), flags = { source: process.env.SOURCE_LEADS_PUBLIC_ENABLED, off: process.env.PUBLIC_CATALOG_DISABLED };
const leadIds: string[] = [], listingIds: string[] = [];
let userId: number;

const OLD_SUMMARY = '二手社團出售商品，賣家標價700元。未提供地區，面交地點需聯絡賣家；寄送不受影響。', NEW_SUMMARY = '二手社團出售商品，賣家標價700元。賣家沒寫地區，能不能寄送、在哪面交請先問賣家。';
const names: Array<[string, number]> = [['BenQ GW2270 二手電腦螢幕', 900], ['Apple MacBook Air 筆電', 18500], ['Sony 無線耳機', 4200], ['兒童繪本套書', 600], ['IKEA 書桌', 0], ['登山背包', 1300]];
const counties = ['臺北市', '新北市', '臺南市'];
function lead(index: number, now: Date, extra: { title?: string; contact?: boolean; unitStated?: boolean; summary?: string; relation?: string } = {}) {
  const [name, price] = names[index % names.length], county = counties[index % counties.length], point = countyIllustration(county)!;
  const id = randomUUID(), url = 'https://www.facebook.com/groups/9000000002/posts/' + id.replace(/-/g, '');
  const posted = new Date(now.getTime() - (1 + index % 30) * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const located = !extra.contact;
  const data = parseLead({
    archiveItemId: 'PC' + run + '-' + index, libraryFileId: null, archiveVersion: null, archiveSha256: null, title: (extra.title ?? name) + ' ' + run + ' ' + index,
    summary: extra.summary ?? '公開來源參考，庫存與交易待確認。', canonicalUrl: url, county: located ? county : null, district: located ? UNKNOWN_SOURCE_DISTRICT : null,
    publicPlaceName: located ? county + '概略示意位置' : null, publicAddress: located ? county + '（' + COUNTY_ILLUSTRATION_LABEL + '）' : null,
    latitude: located ? point.latitude : null, longitude: located ? point.longitude : null, postedEarliestAt: posted, postedLatestAt: posted, checkedAt: new Date(now.getTime() - 60_000).toISOString(),
    evidence: {
      sourceUrl: url, sourcePublic: true, publicSourceRef: 'source:catalog-test/' + index, dateRef: 'source:catalog-test-date/' + index,
      ...(located ? { locationRef: 'source:catalog-test-location/' + index, coordinateRef: 'source:catalog-test-coordinate/' + index, locationSourceUrl: url, coordinateSourceUrl: COUNTY_ILLUSTRATION_SOURCE } : {}),
      publicPlace: false, locationType: located ? 'COUNTY_ILLUSTRATION' : 'SELLER_CONTACT_REQUIRED', sourceMeetingPointConfirmed: false, independentlyReviewed: true, selfWrittenSummary: true,
      noCopiedTextOrImages: true, noPrivateData: true, reviewRef: 'review:catalog-test', sourceCheckRef: 'source:catalog-test-check/' + index,
      ...(located ? { countyIllustration: { county, sourceUrl: url, sourceCountyRef: 'source:catalog-test-county/' + index, representativeKey: point.key, approvalRef: 'review:catalog-test-county', districtStatus: 'UNKNOWN' } } : {}),
      publicFacts: { priceText: index % 7 === 3 ? '未標價' : 'NT$ ' + (price + index), priceUnitStatus: extra.unitStated ? 'SOURCE_STATED' : 'unknown', currencyStatus: 'TWD', sourceAccessNotice: '合成公開來源。', originalDateLabel: '合成刊登時間 ' + posted, locationRelation: extra.relation ? extra.relation : located ? '概略位置，非取貨點。' : '未提供地區，需向賣家確認。', coordinateQualityNotes: [] },
    },
  }, now, true);
  return { id, ...data, recordOrigin: 'DB_MASTER', status: 'PUBLISHED' };
}
async function listing(index: number, now: Date, data: Record<string, unknown> = {}) {
  const row = await prisma.listing.create({ data: { ownerUserId: userId, clientListingId: randomUUID(), requestHash: 'catalog-' + run, title: names[index % names.length][0] + '（站內）' + run + ' ' + index,
    description: '合成站內商品', category: index % 2 ? 'electronics' : 'home', brand: index % 3 === 0 ? 'BenQ' : null, condition: index % 2 ? 'USED' : 'NEW', price: 300 + index * 111, currency: 'TWD', status: 'ACTIVE',
    publishedAt: new Date(now.getTime() - index * 60_000), expiresAt: new Date(now.getTime() + 86_400_000), mapVisibleUntil: index % 2 ? new Date(now.getTime() + 3_600_000) : null,
    location: { create: { county: '臺北市', district: '中山區', publicLatitude: 25.05 + index * 0.01, publicLongitude: 121.52 + index * 0.01 } }, ...data } });
  listingIds.push(row.id);
  return row.id;
}
// Everything a client can see, minus the two values that are allowed to differ
// between the full scan and the read model: the snapshot token and the clock.
const comparable = (page: any) => { const { snapshot, nextCursor, generatedAt, ...rest } = page; return JSON.parse(JSON.stringify({ ...rest, more: nextCursor !== null })); };
const fullScan = async (raw: Record<string, string>, now: Date) => { const query = discoveryQuery(raw); return discoveryPage(await scanDiscovery(now, query.presentation === 'map'), query); };
const readModel = (raw: Record<string, string>, now: Date) => catalogDiscoveryPage(discoveryQuery(raw), now);
async function everyKey(read: (raw: Record<string, string>) => Promise<any>, raw: Record<string, string>) {
  const keys: string[] = [];
  for (let page = await read(raw); ; page = await read({ ...raw, cursor: page.nextCursor })) { keys.push(...page.items.map((p: DiscoveryProduct) => p.key)); if (!page.nextCursor) return keys; }
}

beforeAll(async () => {
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1'; delete process.env.PUBLIC_CATALOG_DISABLED;
  const now = new Date();
  userId = (await prisma.user.create({ data: { phoneNumber: 'catalog-' + run, password: 'synthetic' } })).id;
  const rows = Array.from({ length: 137 }, (_, index) => lead(index, now, { contact: index % 5 === 4 }));
  leadIds.push(...rows.map(row => row.id));
  await prisma.externalSourceLead.createMany({ data: rows });
  for (let index = 0; index < 9; index++) await listing(index, now);
  // An old App stored the village as the county: sent as 新北市 板橋區柏翠里, kept as it is in the database.
  await listing(9, now, { location: { create: { county: '柏翠里', district: '板橋區', publicLatitude: 25.05, publicLongitude: 121.52 } } });
  // A seller's own word for the area: the product is public like any other, the area list leaves the word out.
  await listing(10, now, { location: { create: { county: '河濱公園', district: '涼亭旁', publicLatitude: 25.05, publicLongitude: 121.52 } } });
  await prisma.listingMedia.create({ data: { ownerUserId: userId, listingId: listingIds[0], imageUrl: 'https://example.invalid/a.webp', thumbnailUrl: 'https://example.invalid/a-thumb.webp', contentHash: 'a'.repeat(64), position: 0 } });
  await buildCatalog();
}, 120_000);
afterAll(async () => {
  for (const [name, value] of [['SOURCE_LEADS_PUBLIC_ENABLED', flags.source], ['PUBLIC_CATALOG_DISABLED', flags.off]] as const) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  await prisma.externalSourceLead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.listing.deleteMany({ where: { ownerUserId: userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

it('is ready after a complete build and lists the same products in the same order as the full scan', async () => {
  expect(await catalogReady()).toBe(true);
  const now = new Date();
  for (const map of [false, true]) expect(JSON.parse(JSON.stringify(await catalogProducts(now, map)))).toEqual(JSON.parse(JSON.stringify(await scanDiscovery(now, map))));
});

it('offers only counties and cities as areas, from the read model as from the full scan', async () => {
  const now = new Date();
  expect(await catalogCounties(now)).toEqual([...counties].sort());
  expect((await readModel({}, now)).counties).toEqual([...counties].sort());
});
it('sends and finds an area stored the wrong way round under its real county, and any other word as written', async () => {
  const now = new Date(), [swapped, odd] = [listingIds[9], listingIds[10]];
  for (const read of [readModel, fullScan]) {
    const found = async (raw: Record<string, string>) => (await read({ source: 'listing', limit: '60', ...raw }, now)).items;
    expect((await found({ county: '新北市' })).filter(p => p.id === swapped)).toMatchObject([{ county: '新北市', district: '板橋區柏翠里' }]);
    expect((await found({ county: '新北市', q: run })).some(p => p.id === swapped)).toBe((await found({ q: run })).some(p => p.id === swapped));
    expect(await found({ county: '柏翠里' })).toEqual([]);
    expect((await found({})).find(p => p.id === odd)).toMatchObject({ county: '河濱公園', district: '涼亭旁' });
  }
  expect(await prisma.listingLocation.findUnique({ where: { listingId: swapped }, select: { county: true, district: true } })).toEqual({ county: '柏翠里', district: '板橋區' });
});

const queries: Array<Record<string, string>> = [
  {}, { limit: '60' }, { limit: '7' }, { q: 'benq' }, { q: run + ' 螢幕' }, { q: '不存在的字' }, { main: 'electronics' }, { main: 'electronics', sub: 'monitors' }, { main: 'books' },
  { source: 'listing' }, { source: 'source' }, { source: 'external' }, { condition: 'USED' }, { condition: 'NEW' }, { condition: 'UNKNOWN' }, { county: '臺北市' }, { county: '臺南市', main: 'electronics' },
  { min: '1000' }, { max: '900' }, { min: '500', max: '5000', sort: 'price-asc' }, { sort: 'price-asc', limit: '60' }, { sort: 'price-desc', limit: '60' }, { sort: 'recommended' },
  { presentation: 'map' }, { presentation: 'map', limit: '60' }, { presentation: 'map', bbox: '121,24.5,122,25.5' }, { presentation: 'map', bbox: '120,22,120.5,23.5', sort: 'price-asc' },
  { presentation: 'map', bbox: '-20,-10,0,10', source: 'listing' }, { presentation: 'map', county: '新北市', min: '100' },
];
it.each(queries)('returns what the full scan returns for %j', async raw => {
  const now = new Date();
  expect(comparable(await readModel(raw, now))).toEqual(comparable(await fullScan(raw, now)));
});
it('counts every placed product by place and reads one stack exactly, as the full scan does', async () => {
  const now = new Date(), whole = await readModel({ presentation: 'map', limit: '1' }, now);
  expect(whole.mapPoints!.length).toBeGreaterThan(1);
  expect(whole.mapPoints!.reduce((n: number, p: { count: number }) => n + p.count, 0)).toBe(whole.mapTotals!.located);
  // The earliest end time of a placed product (a listing's map display) agrees with the full scan, string for string.
  expect(comparable(whole)).toEqual(comparable(await fullScan({ presentation: 'map', limit: '1' }, now)));
  expect(Date.parse(whole.mapPointsUntil!)).toBeGreaterThan(now.getTime());
  const [first, second] = whole.mapPoints!, both = first.coordinates.join(',') + ';' + second.coordinates.join(',');
  for (const raw of [{ presentation: 'map', at: first.coordinates.join(','), limit: '7' }, { presentation: 'map', at: both, sort: 'price-asc' }, { presentation: 'map', at: both, source: 'listing', limit: '3' },
    { presentation: 'map', bbox: '121,24.5,122,25.5', limit: '1', sort: 'price-desc' }] as Array<Record<string, string>>)
    expect(comparable(await readModel(raw, now))).toEqual(comparable(await fullScan(raw, now)));
  const keys = await everyKey(raw => readModel(raw, now), { presentation: 'map', at: both, limit: '7' });
  expect(keys).toHaveLength(first.count + second.count);
  expect(new Set(keys).size).toBe(keys.length);
}, 60_000);
it.each([{ limit: '50' }, { limit: '13', sort: 'price-asc' }, { limit: '20', presentation: 'map' }, { limit: '9', q: run, sort: 'price-desc' }] as Array<Record<string, string>>)('pages through every result exactly once, in the full scan order, for %j', async raw => {
  const now = new Date(), expected = await everyKey(query => fullScan(query, now), raw), actual = await everyKey(query => readModel(query, now), raw);
  expect(actual).toEqual(expected);
  expect(new Set(actual).size).toBe(actual.length);
});

// The retail orders: the route attaches each product's reference price before the full scan orders the list, and the read
// model joins the same comparison in SQL. Some BenQ monitors get a verified observation (one of them unpriced), some
// iPhones get their price from the manufacturer table alone, and everything else has no reference and must come last.
it('orders by the reference-price comparison like the full scan, with every uncompared product last, and pages without gaps or repeats', async () => {
  // Sources whose price unit the source states are compared like listings; the fixtures' other sources are not (the card shows no comparison for them).
  const now = new Date(), retailIds: string[] = [], stated = { unitStated: true };
  const added = [lead(700, now, { ...stated, title: 'Apple iPhone 15 128GB 黑色' }), lead(701, now, { ...stated, title: 'iPhone 15 128GB 粉色 二手' }), lead(702, now, { ...stated, title: 'iPhone 14 128GB 午夜色' }),
    ...[703, 704, 705, 706].map(index => lead(index, now, { ...stated, title: 'BenQ GW2270 螢幕 標明單價' }))];
  expect(retailMsrpTable.has('iphone:15:base:128gb') && retailMsrpTable.has('iphone:14:base:128gb')).toBe(true);
  leadIds.push(...added.map(row => row.id));
  await prisma.externalSourceLead.createMany({ data: added });
  try {
    const monitors = (await catalogProducts(new Date())).filter(p => p.title.startsWith('BenQ GW2270'));
    // A stated unit but no price (703), three priced (704-706), two listings, and two sources whose unit is not stated: all get an observation.
    const benq = [...monitors.filter(p => p.title.includes('標明單價')), ...monitors.filter(p => p.kind === 'listing').slice(0, 2), ...monitors.filter(p => p.kind === 'source' && !p.priceUnitVerified && p.price !== null).slice(0, 2)];
    expect(benq.map(p => [p.price === null, p.priceUnitVerified]).sort()).toEqual([[false, false], [false, false], [false, true], [false, true], [false, true], [false, true], [false, true], [true, true]]);
    for (const [index, p] of benq.entries()) {
      const id = randomUUID(), price = String(4990 + index * 37); retailIds.push(id);
      await prisma.retailPriceObservation.create({ data: retailObservation({ requestId: id, productKey: p.key, bindingHash: retailBinding(p), status: 'VERIFIED', originalPrice: price, currency: 'TWD', priceType: 'MANUFACTURER_MSRP',
        sourceUrl: 'https://www.benq.com/zh-tw/monitor.html', sourceTitle: 'Synthetic original price evidence', sourceProductTitle: 'BenQ GW2270', sourcePeriod: '2026-10', evidenceQuote: 'BenQ GW2270 新品原價 NT$' + price, checkedAt: new Date().toISOString() }, p) });
    }
    forgetRetailStandings();
    const at = new Date(), scanned = await scanDiscovery(at), references = await retailReferences(scanned, at);
    const attach = (products: DiscoveryProduct[]) => products.map(p => references.has(p.key) ? { ...p, retail: references.get(p.key)! } : p);
    const withRetail = attach(scanned), withRetailMap = attach(await scanDiscovery(at, true));
    expect(withRetail.filter(p => p.retail).length).toBe(benq.length + 3);
    const compared = (sort: string) => discoveryPage(withRetail, discoveryQuery({ sort, limit: '60' })).items;
    for (const sort of ['retail-ratio-asc', 'retail-ratio-desc', 'retail-savings-desc']) {
      for (const raw of [{ sort }, { sort, limit: '60' }, { sort, limit: '9' }, { sort, q: 'gw2270' }, { sort, main: 'electronics' }, { sort, presentation: 'map', limit: '60' }, { sort, min: '100', max: '20000' }] as Array<Record<string, string>>) {
        const full = discoveryPage(raw.presentation ? withRetailMap : withRetail, discoveryQuery(raw)), model = await catalogDiscoveryPage(discoveryQuery(raw), at);
        expect({ raw, keys: model.items.map(p => p.key), total: model.total, more: model.nextCursor !== null, categories: model.categories, counts: model.counts })
          .toEqual({ raw, keys: full.items.map(p => p.key), total: full.total, more: full.nextCursor !== null, categories: full.categories, counts: full.counts });
      }
      const fullKeys = await everyKey(query => Promise.resolve(discoveryPage(withRetail, discoveryQuery(query))), { sort, limit: '11' });
      const modelKeys = await everyKey(query => catalogDiscoveryPage(discoveryQuery(query), at), { sort, limit: '11' });
      expect(modelKeys).toEqual(fullKeys); expect(new Set(modelKeys).size).toBe(modelKeys.length);
      // The compared products (priced, with a reference) first, in the asked direction; then the rest, newest first.
      const ranked = compared(sort).filter(p => retailStanding(p));
      expect(fullKeys.slice(0, ranked.length)).toEqual(ranked.map(p => p.key));
      expect(ranked.length).toBe(3 + 3 + 2);
      const ratios = ranked.map(p => sort === 'retail-savings-desc' ? retailStanding(p)!.savings : retailStanding(p)!.ratio);
      expect(ratios).toEqual([...ratios].sort((a, b) => sort === 'retail-ratio-asc' ? a - b : b - a));
    }
    // Through the route: the products come with their reference price, the cheapest against it first.
    const response = await http.get('/discovery?sort=retail-ratio-asc&limit=4');
    expect(response.status).toBe(200);
    expect(response.body.items.map((p: DiscoveryProduct) => p.key)).toEqual(compared('retail-ratio-asc').slice(0, 4).map(p => p.key));
    expect(response.body.items.every((p: DiscoveryProduct) => p.retail && p.retail.productKey === p.key)).toBe(true);
    // A comparison that changes after a page was read invalidates its cursor, even though no product changed.
    const before = await http.get('/discovery?sort=retail-savings-desc&limit=4');
    const comparedAt = benq.findIndex(p => p.price !== null && p.priceUnitVerified);
    await prisma.retailPriceObservation.update({ where: { id: retailIds[comparedAt] }, data: { expiresAt: new Date(0) } });
    forgetRetailStandings();
    expect((await http.get('/discovery?sort=retail-savings-desc&limit=4&cursor=' + before.body.nextCursor)).body.errorCode).toBe('DISCOVERY_RESULTS_CHANGED');
    // The newest-first feed is not affected by any of this.
    const plain = await http.get('/discovery?limit=4');
    expect(plain.body.items.map((p: DiscoveryProduct) => p.key)).toEqual(discoveryPage(scanned, discoveryQuery({ limit: '4' })).items.map(p => p.key));
  } finally {
    await prisma.retailPriceObservation.deleteMany({ where: { id: { in: retailIds } } });
    await prisma.externalSourceLead.deleteMany({ where: { id: { in: added.map(row => row.id) } } });
    forgetRetailStandings();
  }
});

// The explore page's HTML names the first page of the ordinary feed (lib/firstScreenHints.ts); it has to be the
// page the feed then returns, also right after a write.
it('names the same first page, in the same order and with the same thumbnails, as the ordinary feed', async () => {
  const same = async () => {
    const now = new Date();
    expect(await catalogReady(now)).toBe(true);
    const page = await catalogDiscoveryPage(discoveryQuery({}), now, true);
    expect(page.items.length).toBe(24);
    expect(await catalogFirstPage(now)).toEqual(page.items.map(item => ({ key: item.key, thumbnailUrl: item.thumbnailUrl ?? null })));
    return page;
  };
  const before = await same();
  // The newest source joins the first page and pushes the last product off; the photo of an on-site listing changes.
  const added = lead(930, new Date(), { title: '剛剛新增、最新的合成來源' });
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  const media = await prisma.listingMedia.create({ data: { ownerUserId: userId, listingId: listingIds[2], imageUrl: 'https://example.invalid/c.webp', thumbnailUrl: 'https://example.invalid/c-thumb.webp', contentHash: 'c'.repeat(64), position: 0 } });
  const after = await same();
  expect(after.items.map(item => item.key)).toContain('source:' + added.id);
  expect(after.items.map(item => item.key)).not.toEqual(before.items.map(item => item.key));
  expect(after.items.find(item => item.key === 'listing:' + listingIds[2])?.thumbnailUrl).toBe('https://example.invalid/c-thumb.webp');
  await prisma.externalSourceLead.update({ where: { id: added.id }, data: { status: 'WITHDRAWN' } });
  await prisma.listingMedia.delete({ where: { id: media.id } });
  await same();

  // With enough photos the page is read from the newest dates only; the ones without stand a day back there too.
  const pictured = Array.from({ length: 30 }, () => randomUUID()), date = (n: number) => new Date(Date.now() - 3_600_000 * (2 + n * 1.7));
  await prisma.publicCatalogEntry.createMany({ data: pictured.map((id, n) => ({ key: 'listing:' + id, kind: 'listing', refId: id, kindRank: 0, visible: true, searchText: 'synthetic', mainId: 'home', subId: 'other', condition: 'USED', price: 100, contentHash: id,
    date: date(n), thumbnailUrl: 'https://example.invalid/' + id + '.webp', product: { kind: 'listing', id, key: 'listing:' + id, title: 'synthetic', date: date(n).toISOString(), thumbnailUrl: 'https://example.invalid/' + id + '.webp', canonicalUrl: null } })) });
  try {
    const page = await same(), photos = page.items.map(item => !!item.thumbnailUrl);
    expect(photos[0]).toBe(true); expect(photos.filter(Boolean).length).toBeGreaterThan(12); expect(photos).toContain(false);
  } finally { await prisma.publicCatalogEntry.deleteMany({ where: { refId: { in: pictured } } }); }
});

// The home page matches every wish at once (lib/discovery.ts wishMatchGroups), reading only candidate products.
// It has to give, for each wish, exactly what 你會想要 gives for that one wish, best first.
it('matches every open wish against the candidates only, with the same rule and order as 你會想要 for that wish', async () => {
  const buyer = (await prisma.user.create({ data: { phoneNumber: 'catalog-buyer-' + run, password: 'synthetic' } })).id;
  try {
    const list = await prisma.wishlist.create({ data: { userId: buyer, title: '合成願望 ' + run, items: { create: [
      { name: '電腦螢幕', maxPrice: 1500, priceCurrency: 'TWD', aiStatus: 'SKIPPED' }, { name: 'MacBook Air', aiStatus: 'SKIPPED' },
      { name: '無線耳機', aiStatus: 'SKIPPED' }, { name: '完全無關小提琴', aiStatus: 'SKIPPED' }, { name: '登山背包', isHidden: true, aiStatus: 'SKIPPED' },
      { name: '兒童繪本', isPurchased: true, aiStatus: 'SKIPPED' },
    ] } }, include: { items: true } });
    const now = new Date();
    expect(await catalogReady(now)).toBe(true);
    const all = await catalogProducts(now, false, true), { groups } = await wishMatchGroups(buyer, now);
    // Open wishes only, newest first.
    expect(groups.map(group => group.wish.name)).toEqual(['完全無關小提琴', '無線耳機', 'MacBook Air', '電腦螢幕']);
    const newest = (a: DiscoveryProduct, b: DiscoveryProduct) => Date.parse(b.date) - Date.parse(a.date) || a.key.localeCompare(b.key);
    for (const group of groups) {
      const expected = (await recommendDiscovery(all, buyer, group.wish.id)).sort((a, b) => b.match!.score - a.match!.score || newest(a, b));
      expect(group.total).toBe(expected.length);
      expect(group.items).toEqual(JSON.parse(JSON.stringify(expected.slice(0, WISH_MATCH_ITEMS))));
    }
    expect(groups.find(group => group.wish.name === '電腦螢幕')!.items.every(item => item.match!.reasons.includes('BUDGET') && item.price! <= 1500)).toBe(true);
    expect(groups.find(group => group.wish.name === '無線耳機')!.total).toBeGreaterThan(WISH_MATCH_ITEMS);
    expect(groups.find(group => group.wish.name === '完全無關小提琴')).toMatchObject({ total: 0, items: [] });
    const macbook = list.items.find(item => item.name === 'MacBook Air')!;
    expect(groups.find(group => group.wish.name === 'MacBook Air')!.wish).toEqual({ id: macbook.id, name: 'MacBook Air', maxPrice: null, priceCurrency: macbook.priceCurrency, wishlist: { id: list.id, title: '合成願望 ' + run } });
    // The candidates are a superset of every product whose title holds a word, and nothing else.
    const words = ['benq', '耳機'];
    expect((await catalogPart({ words }, now)).map(p => p.key).sort()).toEqual(all.filter(p => words.some(word => normalizeWish(p.title + ' ' + p.description + ' ' + (p.brand ?? '')).includes(word))).map(p => p.key).sort());
    // A seller never sees their own listings among the matches.
    await prisma.wishlist.create({ data: { userId, title: '賣家自己的願望', items: { create: { name: 'MacBook Air 筆電', aiStatus: 'SKIPPED' } } } });
    const seller = (await wishMatchGroups(userId, now)).groups[0];
    expect(seller.total).toBeGreaterThan(0);
    expect(seller.items.some(item => item.kind === 'listing' && listingIds.includes(item.id))).toBe(false);
    expect((await recommendDiscovery(all, userId)).some(item => item.kind === 'listing' && listingIds.includes(item.id))).toBe(true);
    // Through the route: signed in only, no parameters.
    expect((await http.get('/discovery/wish-matches')).status).toBe(401);
  } finally {
    await prisma.wishlist.deleteMany({ where: { userId: { in: [buyer, userId] } } });
    await prisma.user.deleteMany({ where: { id: buyer } });
  }
});

// The feeds that work on products in memory (high-value picks, 你會想要, the retail admin tools) used to read every
// product first, and answered 503 from the day the catalogue passed 20,000 products. Each now reads the part it
// needs. The full scan still holds every product, so it is the reference: with the read model switched off the same
// requests take the old path, and every answer has to be the same.
it('answers the feeds that work on products in memory from part of the catalogue, as the whole catalogue answers them', async () => {
  const now = new Date(), stated = { unitStated: true }, retailIds: string[] = [], model = 'synthetic-catalog-cp-' + run, oldModel = process.env.DISCOVERY_CP_MODEL;
  const buyerKey = randomUUID(), buyer = (await prisma.user.create({ data: { phoneNumber: 'catalog-part-' + run, password: 'synthetic', apiKey: buyerKey } })).id;
  // More products than one batch of the batch reader (two in three with a price a lookup can use, so the lookup queue
  // is chosen across batches), two the price table answers, and five monitors that get an observation.
  const added = [...Array.from({ length: 520 }, (_, index) => lead(2000 + index, now, { contact: index % 4 === 0, unitStated: index % 3 !== 0 })),
    lead(2600, now, { ...stated, title: 'Apple iPhone 15 128GB 黑色' }), lead(2601, now, { ...stated, title: 'iPhone 14 128GB 午夜色 二手' }),
    ...[2602, 2603, 2604, 2605, 2606].map(index => lead(index, now, { ...stated, title: 'BenQ GW2270 二手螢幕 部分讀取', summary: OLD_SUMMARY }))];
  await prisma.externalSourceLead.createMany({ data: added });
  process.env.DISCOVERY_CP_MODEL = model;
  // The module's own exports object: the import above is a read-only view of it.
  const whole = jest.spyOn(require('../../lib/publicCatalog'), 'catalogProducts');
  try {
    expect(await catalogReady()).toBe(true);
    const monitors = (await catalogPart({ words: ['部分讀取'] })).filter(p => added.some(row => row.id === p.id));
    expect(monitors.map(p => [p.condition, p.priceUnitVerified, p.price !== null])).toEqual(Array(5).fill(['USED', true, true]));
    for (const p of monitors) {
      const id = randomUUID(); retailIds.push(id);
      await prisma.retailPriceObservation.create({ data: retailObservation({ requestId: id, productKey: p.key, bindingHash: retailBinding(p), status: 'VERIFIED', originalPrice: '9990', currency: 'TWD', priceType: 'MANUFACTURER_MSRP',
        sourceUrl: 'https://www.benq.com/zh-tw/monitor.html', sourceTitle: 'Synthetic original price evidence', sourceProductTitle: 'BenQ GW2270', sourcePeriod: '2026-10', evidenceQuote: 'BenQ GW2270 新品原價 NT$9990', checkedAt: new Date().toISOString() }, p) });
    }
    forgetRetailStandings();
    // Scores for the five monitors and the second-hand iPhone: three monitors are cheap enough to be picks.
    const phone = (await catalogPart({ keys: ['source:' + added[521].id] }))[0], scoredKeys = [...monitors, phone].map(p => p.key);
    const provider = async (targets: CpTarget[]) => targets.map(t => ({ key: t.product.key, verdict: 'COMPARABLE', basisKeys: [t.comparables[0].key], dimensions: { specification: 25, condition: 20, evidence: 15 },
      reasons: [{ zh: '同型號新品原價比較。', en: 'Same-model original-new comparison.' }], limitations: [{ zh: '品況與庫存待確認。', en: 'Condition and stock unconfirmed.' }] }));
    expect(await evaluateCp(await catalogPart({ keys: scoredKeys }), provider)).toMatchObject({ state: 'COMPLETE', evaluated: 6, cached: false });
    const list = await prisma.wishlist.create({ data: { userId: buyer, title: '部分讀取願望 ' + run, items: { create: [
      { name: '電腦螢幕', maxPrice: 5000, priceCurrency: 'TWD', aiStatus: 'SKIPPED' }, { name: 'iPhone 14', aiStatus: 'SKIPPED' }, { name: '完全無關小提琴', aiStatus: 'SKIPPED' }] } }, include: { items: true } });
    const wishIds = list.items.map(item => item.id), monitorWish = list.items.find(item => item.name === '電腦螢幕')!.id;

    // ---- the parts themselves, against every product ----
    const at = new Date(), all = await catalogProducts(at), allMap = await catalogProducts(at, true);
    const text = (p: DiscoveryProduct) => normalizeWish(p.title + ' ' + p.description + ' ' + (p.brand ?? ''));
    expect(all.length).toBeGreaterThan(500);
    const keys = [all[0].key, all[Math.floor(all.length / 2)].key, all[all.length - 1].key, 'source:' + randomUUID()];
    expect(await catalogPart({ keys }, at)).toEqual(all.filter(p => keys.includes(p.key)));
    expect(await catalogPart({ keys }, at, true)).toEqual(allMap.filter(p => keys.includes(p.key)));
    const words = ['benq', '耳機'];
    expect(await catalogPart({ words }, at)).toEqual(all.filter(p => words.some(word => text(p).includes(word))));
    expect(await catalogPart({ words }, at, true)).toEqual(allMap.filter(p => words.some(word => text(p).includes(word))));
    expect([await catalogPart({ keys: [] }, at), await catalogPart({ words: [] }, at)]).toEqual([[], []]);
    // The retail part: a product with a verified observation or a word of a price-table family, so every product with a reference price.
    const observed = new Set((await prisma.retailPriceObservation.findMany({ where: { status: 'VERIFIED', expiresAt: { gt: at } }, select: { productKey: true } })).map(row => row.productKey));
    const retail = await catalogPart({ retail: true }, at), references = await retailReferences(all, at);
    expect(retail).toEqual(all.filter(p => observed.has(p.key) || retailMsrpTable.titleWords()!.some(word => text(p).includes(word))));
    expect(references.size).toBeGreaterThanOrEqual(7);
    expect([...references.keys()].filter(key => !retail.some(p => p.key === key))).toEqual([]);
    expect(retail.length).toBeLessThan(all.length / 2);
    // The batch reader: every product once, in the same order, 500 at a time.
    const batches: DiscoveryProduct[][] = [];
    await catalogEach(batch => { batches.push(batch); }, at);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.slice(0, -1).every(batch => batch.length === 500)).toBe(true);
    expect(batches.flat()).toEqual(all);
    expect(await catalogCounties(at)).toEqual(countyOptions(all.map(p => p.county)));
    // 你會想要 from the candidates of the wishes is 你會想要 over every product.
    for (const wish of [undefined, ...wishIds]) for (const map of [false, true])
      expect(await recommendedDiscovery(buyer, wish, at, map)).toEqual(await recommendDiscovery(map ? allMap : all, buyer, wish));
    expect((await recommendedDiscovery(buyer, monitorWish, at)).length).toBeGreaterThan(0);
    await expect(recommendedDiscovery(buyer, 2147483000, at)).rejects.toMatchObject({ status: 404, code: 'DISCOVERY_WISH_UNAVAILABLE' });

    // ---- the routes: the same requests with the read model on (parts) and off (the full scan holds everything) ----
    const paths = ['/discovery/cp', '/discovery/cp?limit=2', '/discovery/cp?main=electronics&sub=monitors&sort=price-asc', '/discovery/cp?presentation=map', '/discovery/cp?main=books',
      '/discovery/cp?q=gw2270&county=' + encodeURIComponent(monitors[0].county ?? '臺北市'), '/discovery/for-you', '/discovery/for-you?presentation=map&wish=' + monitorWish,
      '/retail/candidates?limit=100', '/retail/candidates?limit=7&source=listing', '/retail/candidates?productKey=' + monitors[0].key, '/retail/coverage', '/retail/pending-evaluations?limit=100',
      '/retail/evaluations?productKeys=' + [...scoredKeys, all[0].key].join(',')];
    const answers = async () => {
      const out: Record<string, { status: number; body: any }> = {};
      for (const path of paths) {
        const response = await (path.startsWith('/retail') ? http.get(path).set('X-Admin-Key', ADMIN) : http.get(path).set('X-Api-Key', buyerKey));
        // As `comparable` above: the snapshot token (and the cursor made of it) and the clock may differ between the two paths.
        const { snapshot, nextCursor, generatedAt, checkedAt, ...body } = response.body;
        out[path] = { status: response.status, body: { ...body, more: nextCursor !== undefined && nextCursor !== null } };
      }
      return out;
    };
    whole.mockClear();
    const part = await answers();
    expect(await http.post('/retail/evaluate').set('X-Admin-Key', ADMIN).send({ productKeys: scoredKeys }).then(r => [r.status, r.body])).toEqual([200, { state: 'COMPLETE', evaluated: 0, reason: 'INSUFFICIENT_RETAIL_PRICE_EVIDENCE' }]);
    expect(await http.post('/discovery/cp-evaluations').set('X-Api-Key', buyerKey).send({ q: '部分讀取' }).then(r => [r.status, r.body])).toEqual([200, { state: 'COMPLETE', evaluated: 0, reason: 'INSUFFICIENT_RETAIL_PRICE_EVIDENCE' }]);
    // Not one of these read every product.
    expect(whole).not.toHaveBeenCalled();
    process.env.PUBLIC_CATALOG_DISABLED = '1';
    const full = await answers();
    delete process.env.PUBLIC_CATALOG_DISABLED;
    expect(Object.values(part).map(answer => answer.status)).toEqual(paths.map(() => 200));
    expect(part).toEqual(full);
    // And the answers are not empty ones: the three cheap monitors and the iPhone are picks, the two dear monitors are scored only.
    const picks = part['/discovery/cp'].body;
    const cheap = monitors.filter(p => p.price! < 5000).map(p => p.key);
    expect(cheap).toHaveLength(3);
    expect(picks.total).toBeGreaterThanOrEqual(4);
    for (const key of [...cheap, phone.key]) expect(picks.items.some((p: DiscoveryProduct) => p.key === key) || picks.total > picks.items.length).toBe(true);
    expect(part['/discovery/cp?main=electronics&sub=monitors&sort=price-asc'].body.items.filter((p: DiscoveryProduct) => p.title.includes('部分讀取')).map((p: DiscoveryProduct) => p.key).sort()).toEqual([...cheap].sort());
    // The picks say it the new way, while the reference prices and the scores, which hash the stored text, still hold.
    expect(monitors.every(p => p.description === OLD_SUMMARY)).toBe(true);
    for (const path of paths.filter(path => path.startsWith('/discovery'))) expect(JSON.stringify(part[path].body)).not.toContain('寄送不受影響');
    expect(part['/discovery/cp?main=electronics&sub=monitors&sort=price-asc'].body.items.filter((p: DiscoveryProduct) => p.title.includes('部分讀取')).map((p: DiscoveryProduct) => p.description)).toEqual(cheap.map(() => NEW_SUMMARY));
    expect(picks.cpStatus.scored).toBeGreaterThanOrEqual(6);
    expect(picks.counties).toEqual(await catalogCounties());
    expect(part['/discovery/for-you'].body.total).toBeGreaterThan(0);
    expect(part['/retail/coverage'].body.byKind.source.total).toBe(all.filter(p => p.kind === 'source').length);
    expect(part['/retail/coverage'].body.byKind.source.highCp).toBeGreaterThanOrEqual(4);
    // The admin answers that go through every product a batch at a time, against the same answers worked out the way
    // they were when every product was in memory: one filter and one sort for the lookup queue, one count for the coverage.
    const evaluatedAll = await attachCp(all), stated2 = (p: DiscoveryProduct) => Number(!!retailIdentity(p) && ['NEW', 'USED'].includes(p.condition));
    const live = new Set((await prisma.retailPriceObservation.findMany({ where: { expiresAt: { gt: new Date() } }, select: { productKey: true, bindingHash: true } })).map(row => row.productKey + ':' + row.bindingHash));
    const queue = all.filter(p => p.cpAllowed !== false && p.price !== null && p.price > 0 && p.currency === 'TWD' && p.priceUnitVerified && !live.has(p.key + ':' + retailBinding(p)) && !retailMsrpTable.has(retailIdentity(p)))
      .sort((a, b) => stated2(b) - stated2(a) || Number(!!retailIdentity(b)) - Number(!!retailIdentity(a)) || a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
    expect(queue.length).toBeGreaterThan(100);
    expect(part['/retail/candidates?limit=100'].body.remaining).toBe(queue.length);
    expect(part['/retail/candidates?limit=100'].body.items.map((item: { productKey: string }) => item.productKey)).toEqual(queue.slice(0, 100).map(p => p.key));
    expect(part['/retail/candidates?limit=7&source=listing'].body.items.map((item: { productKey: string }) => item.productKey)).toEqual(queue.filter(p => p.kind === 'listing').slice(0, 7).map(p => p.key));
    expect(part['/retail/coverage'].body.byKind).toEqual(cpCoverage(evaluatedAll).byKind);
    expect(part['/retail/pending-evaluations?limit=100'].body.items.map((item: { productKey: string }) => item.productKey))
      .toEqual(cpTargets(evaluatedAll, new Set(evaluatedAll.filter(p => p.cp).map(p => p.key)), 100).map(target => target.product.key));
    expect(part['/retail/candidates?productKey=' + monitors[0].key].body).toMatchObject({ remaining: 1, items: [{ productKey: monitors[0].key, bindingHash: retailBinding(monitors[0]) }] });
    expect(part['/retail/evaluations?productKeys=' + [...scoredKeys, all[0].key].join(',')].body.items.filter((item: { score: number | null }) => item.score !== null)).toHaveLength(6);
  } finally {
    whole.mockRestore();
    delete process.env.PUBLIC_CATALOG_DISABLED;
    if (oldModel === undefined) delete process.env.DISCOVERY_CP_MODEL; else process.env.DISCOVERY_CP_MODEL = oldModel;
    await prisma.discoveryCpRun.deleteMany({ where: { model } });
    await prisma.retailPriceObservation.deleteMany({ where: { id: { in: retailIds } } });
    await prisma.externalSourceLead.deleteMany({ where: { id: { in: added.map(row => row.id) } } });
    await prisma.wishlist.deleteMany({ where: { userId: buyer } });
    await prisma.user.deleteMany({ where: { id: buyer } });
    forgetRetailStandings();
  }
  expect(await catalogReady()).toBe(true);
}, 120_000);

it('shows a write to the very next read and rejects the cursor of the previous result', async () => {
  const first = await http.get('/discovery?limit=5&q=' + run);
  expect(first.status).toBe(200); expect(first.body.nextCursor).toBeTruthy();
  const total = first.body.total, now = new Date();
  const added = lead(900, now, { title: '剛剛新增的合成來源' });
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  const after = await http.get('/discovery?limit=5&q=' + run);
  expect(after.body.total).toBe(total + 1);
  expect((await http.get('/discovery?limit=5&q=' + run + '&cursor=' + first.body.nextCursor)).body.errorCode).toBe('DISCOVERY_RESULTS_CHANGED');
  expect((await http.get('/discovery/products/source/' + added.id)).status).toBe(200);
  await prisma.externalSourceLead.update({ where: { id: added.id }, data: { status: 'WITHDRAWN' } });
  expect((await http.get('/discovery?limit=5&q=' + run)).body.total).toBe(total);
  expect((await http.get('/discovery/products/source/' + added.id)).status).toBe(404);
  expect(await catalogProduct('source:' + added.id)).toBeNull();
});
it('follows listing, photo and location changes made through any write', async () => {
  const id = listingIds[1], find = async () => (await catalogProducts(new Date(), true)).find(p => p.id === id);
  expect((await find())?.thumbnailUrl).toBeNull();
  const media = await prisma.listingMedia.create({ data: { ownerUserId: userId, listingId: id, imageUrl: 'https://example.invalid/b.webp', thumbnailUrl: 'https://example.invalid/b-thumb.webp', contentHash: 'b'.repeat(64), position: 0 } });
  expect((await find())?.thumbnailUrl).toBe('https://example.invalid/b-thumb.webp');
  await prisma.listingLocation.update({ where: { listingId: id }, data: { county: '高雄市', district: '苓雅區' } });
  expect((await find())?.county).toBe('高雄市');
  // A statement that names no ids, as a script or console session might run.
  await prisma.$executeRaw`UPDATE "Listing" SET "title" = "title" || ' 改', "price" = 123 WHERE "id" = ${id}`;
  expect(await find()).toMatchObject({ price: 123, title: expect.stringMatching(/ 改$/) });
  await prisma.listingMedia.delete({ where: { id: media.id } });
  expect((await find())?.thumbnailUrl).toBeNull();
  await prisma.listing.update({ where: { id }, data: { status: 'SOLD' } });
  expect(await find()).toBeUndefined();
  const now = new Date();
  expect(comparable(await readModel({ source: 'listing' }, now))).toEqual(comparable(await fullScan({ source: 'listing' }, now)));
});
it('applies listing and map deadlines at the moment of the read', async () => {
  const now = new Date(), soon = await listing(40, now, { expiresAt: new Date(now.getTime() + 60_000), mapVisibleUntil: new Date(now.getTime() + 30_000) });
  for (const moment of [now, new Date(now.getTime() + 45_000), new Date(now.getTime() + 61_000)]) {
    for (const raw of [{ source: 'listing' }, { source: 'listing', presentation: 'map' }] as Array<Record<string, string>>) expect(comparable(await readModel(raw, moment))).toEqual(comparable(await fullScan(raw, moment)));
  }
  expect(await catalogProduct('listing:' + soon, new Date(now.getTime() + 61_000))).toBeNull();
});
it('counts public source references like the full scan and honours the feature switch at read time', async () => {
  const now = new Date(), expected = (await prisma.externalSourceLead.findMany({ where: { status: 'PUBLISHED' } })).filter(row => leadCurrent(row, now)).length;
  expect(await catalogSourceCount(now)).toBe(expected);
  expect((await http.get('/source-leads/summary')).body).toEqual({ count: expected, enabled: true });
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '0';
  expect((await http.get('/discovery')).body.counts.source).toBe(0);
  expect((await http.get('/source-leads/summary')).body).toEqual({ count: 0, enabled: false });
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1';
});
// What the map page did before: read every page of the list, then keep one point per place.
async function mapFromEveryListPage() {
  type Listed = { id: string; latitude: number | null; longitude: number | null; publicPlaceName: string | null };
  const listed: Listed[] = [];
  for (let cursor: string | null = null, pages = 0; pages < 200; pages++) {
    const page: { items: Listed[]; nextCursor: string | null } = (await http.get('/source-leads?presentation=1&photos=2&approximate=1' + (cursor ? '&cursor=' + cursor : ''))).body;
    listed.push(...page.items);
    cursor = page.nextCursor;
    if (!cursor) return { pages: pages + 1, summary: groupSourceMap(listed) };
  }
  throw Error('The list did not end');
}
it('answers the source map in one read with the places and counts of the whole paged list', async () => {
  const now = new Date(), { pages, summary } = await mapFromEveryListPage();
  expect(pages).toBeGreaterThan(3); expect(summary.points.length).toBeGreaterThan(1);
  expect(summary.total).toBe(summary.points.reduce((sum, point) => sum + point.count, 0));
  expect(await catalogSourceMap(now)).toEqual(summary);
  expect(await scanSourceMap(now)).toEqual(summary);
  expect((await http.get('/source-leads/map')).body).toEqual({ ...summary, enabled: true });
  // A reference without a place is in the public count but never on the map.
  expect(await catalogSourceCount(now)).toBeGreaterThan(summary.total);
  // The next read after a write already has it; a withdrawn reference leaves its place.
  const added = lead(905, now, { title: '剛剛新增、有概略位置的合成來源' });
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  const grown = (await http.get('/source-leads/map')).body;
  expect(grown.total).toBe(summary.total + 1);
  expect(grown).toEqual({ ...(await mapFromEveryListPage()).summary, enabled: true });
  await prisma.externalSourceLead.update({ where: { id: added.id }, data: { status: 'WITHDRAWN' } });
  expect((await http.get('/source-leads/map')).body).toEqual({ ...summary, enabled: true });
  // The same answer while the read model is switched off, nothing while the feature is, and no parameters.
  process.env.PUBLIC_CATALOG_DISABLED = '1';
  expect((await http.get('/source-leads/map')).body).toEqual({ ...summary, enabled: true });
  delete process.env.PUBLIC_CATALOG_DISABLED;
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '0';
  expect((await http.get('/source-leads/map')).body).toEqual({ total: 0, points: [], enabled: false });
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1';
  expect((await http.get('/source-leads/map?bbox=1')).body).toEqual({ errorCode: 'INVALID_QUERY' });
});
it('answers the ordinary feed, the count and a single product without reading any source table', async () => {
  const touched: string[] = [];
  prisma.$use(async (params, next) => { if (params.model) touched.push(params.model); return next(params); });
  await http.get('/discovery'); await http.get('/discovery?main=electronics&sort=price-asc&limit=60'); await http.get('/source-leads/summary'); await http.get('/discovery/products/source/' + leadIds[0]);
  expect(touched.filter(model => ['Listing', 'ExternalSourceLead', 'ExternalListingCandidate', 'ListingMedia'].includes(model))).toEqual([]);
  // The recorder does see model reads: the next line is one.
  await prisma.user.findUnique({ where: { id: userId } });
  expect(touched).toContain('User');
});
it('uses the full scan while more changes are pending than a request should rebuild, and returns once they are done', async () => {
  // Thousands of rows changed at once: the next read must still be exact, without doing all that work itself.
  await prisma.$executeRaw`INSERT INTO "PublicCatalogDirty" ("kind", "refId") SELECT 'source', 'pending-' || n FROM generate_series(1, 2001) AS n`;
  const now = new Date(), added = lead(950, now, { title: '大量異動期間新增的合成來源' });
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  expect(await catalogReady()).toBe(false);
  const during = await http.get('/discovery?q=' + encodeURIComponent('大量異動期間新增 ' + run));
  expect(during.status).toBe(200);
  expect(during.body.items.map((p: DiscoveryProduct) => p.id)).toEqual([added.id]);
  expect((await http.get('/source-leads/summary')).body.count).toBe((await prisma.externalSourceLead.findMany({ where: { status: 'PUBLISHED' } })).filter(row => leadCurrent(row, new Date())).length);
  await buildCatalog();
  expect(await catalogReady()).toBe(true);
  const after = new Date();
  expect(comparable(await readModel({ q: run, limit: '60' }, after))).toEqual(comparable(await fullScan({ q: run, limit: '60' }, after)));
});
it('tells buyers to ask first wherever a tool had promised shipping, and leaves the stored text, its hashes and an open inquiry alone', async () => {
  const OLD_RELATION = '社團名稱與介紹都沒有單一地區，貼文也沒寫；不放上地圖，面交地點需聯絡賣家，寄送不受影響。';
  const now = new Date(), word = '合成無地區展示櫃', theirs = '自取優先。未提供地區，面交地點需聯絡賣家；寄送不受影響。';
  // One as the tool wrote it, one with a county, and one whose text only contains the same words.
  const tool = lead(920, now, { contact: true, title: word, summary: OLD_SUMMARY, relation: OLD_RELATION }), placed = lead(921, now, { title: word, summary: OLD_SUMMARY });
  const own = lead(922, now, { contact: true, title: word, summary: theirs, relation: '賣家說：寄送不受影響。' }), rows = [tool, placed, own], ids = rows.map(row => row.id);
  const buyerKey = randomUUID(), buyer = (await prisma.user.create({ data: { phoneNumber: 'catalog-copy-' + run, password: 'synthetic', apiKey: buyerKey } })).id;
  const member = await listing(11, now, { title: word + ' 會員', description: OLD_SUMMARY });
  leadIds.push(...ids);
  await prisma.externalSourceLead.createMany({ data: rows });
  try {
    await prisma.wishlist.create({ data: { userId: buyer, title: word, items: { create: [{ name: word, aiStatus: 'SKIPPED' }] } } });
    const stored = async () => ({ leads: await prisma.externalSourceLead.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' }, select: { id: true, summary: true, evidence: true, contentHash: true, updatedAt: true } }),
      entries: await prisma.publicCatalogEntry.findMany({ where: { refId: { in: ids } }, orderBy: { key: 'asc' }, select: { key: true, contentHash: true, product: true } }),
      bindings: (await catalogPart({ keys: ids.map(id => 'source:' + id) })).map(retailBinding) });
    expect(await catalogReady()).toBe(true);
    const before = await stored();
    expect(before.entries).toHaveLength(3);
    const q = encodeURIComponent(word), as = (path: string) => http.get(path).set('X-Api-Key', buyerKey);
    // The feed, the map, 你會想要 and the home page's matches: description of every product by id.
    const seen = (items: DiscoveryProduct[]) => Object.fromEntries(items.filter(p => [...ids, member].includes(p.id)).map(p => [p.id, p.description]));
    const said = { [tool.id]: NEW_SUMMARY, [placed.id]: NEW_SUMMARY, [own.id]: theirs, [member]: OLD_SUMMARY };
    for (const off of [false, true]) {
      if (off) process.env.PUBLIC_CATALOG_DISABLED = '1';
      for (const path of ['/discovery?q=' + q, '/discovery?presentation=map&limit=60&q=' + q, '/discovery/for-you?limit=60']) expect({ path, off, said: seen((await as(path)).body.items) }).toEqual({ path, off, said });
      expect(seen((await as('/discovery/wish-matches')).body.groups.flatMap((group: { items: DiscoveryProduct[] }) => group.items))).toEqual(said);
      for (const id of ids) expect((await http.get('/discovery/products/source/' + id)).body.items[0].description).toBe(said[id]);
    }
    delete process.env.PUBLIC_CATALOG_DISABLED;
    // The source list and one source, as the website and every App version ask for them.
    for (const flags of ['approximate=1&unlocated=1', 'presentation=1&approximate=1&unlocated=1', 'presentation=1&photos=2&approximate=1&unlocated=1']) {
      const listed = (await http.get('/source-leads?' + flags + '&q=' + q)).body.items;
      expect(listed).toHaveLength(3);
      for (const id of ids) {
        const one = (await http.get('/source-leads/' + id + '?' + flags)).body;
        for (const item of [one, listed.find((row: { id: string }) => row.id === id)]) expect(item.summary).toBe(said[id]);
      }
      const one = (await http.get('/source-leads/' + tool.id + '?' + flags)).body;
      expect(JSON.stringify(one)).not.toContain('寄送不受影響');
      expect(one.publicFacts).toMatchObject({ locationRelation: '社團名稱與介紹都沒有單一地區，貼文也沒寫；不放上地圖，能不能寄送、在哪面交請先問賣家。', priceText: (tool.evidence as any).publicFacts.priceText });
      expect((await http.get('/source-leads/' + own.id + '?' + flags)).body.publicFacts.locationRelation).toBe('賣家說：寄送不受影響。');
    }
    expect((await http.get('/source-leads/map')).text).not.toContain('寄送不受影響');
    // The preview another app draws of a shared address.
    const preview = (await page.get('/products/source/' + tool.id)).text;
    expect(preview).toContain('能不能寄送、在哪面交請先問賣家'); expect(preview).not.toContain('寄送不受影響');
    expect((await page.get('/products/source/' + own.id)).text).toContain('寄送不受影響');
    // An inquiry opened before and read after: still open, still bound to the same content.
    const room = await http.post('/source-leads/' + tool.id + '/inquiry?presentation=1').set('X-Api-Key', buyerKey).send({});
    expect(room.body).toMatchObject({ available: true, leadId: tool.id });
    const again = await as('/source-leads/' + tool.id + '/inquiry?presentation=1'), inbox = await as('/source-leads/inquiries/mine');
    expect([again.body.available, again.body.transferHash]).toEqual([true, room.body.transferHash]);
    expect(JSON.stringify([again.body, inbox.body])).not.toContain('寄送不受影響');
    expect((await prisma.sourceLeadInquiry.findUniqueOrThrow({ where: { id: room.body.id } })).leadContentHash).toBe(tool.contentHash);
    // Reading changed nothing, and a later full upkeep finds nothing to rewrite.
    expect(await stored()).toEqual(before);
    await reconcileCatalog(); await buildCatalog();
    expect(await stored()).toEqual(before);
    expect((await prisma.externalSourceLead.findMany({ where: { id: { in: ids } } })).map(row => leadCurrent(row))).toEqual([true, true, true]);
  } finally {
    delete process.env.PUBLIC_CATALOG_DISABLED;
    await prisma.sourceLeadInquiry.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.externalSourceLead.updateMany({ where: { id: { in: ids } }, data: { status: 'WITHDRAWN' } });
    await prisma.listing.update({ where: { id: member }, data: { status: 'REMOVED' } });
    await prisma.wishlist.deleteMany({ where: { userId: buyer } });
    await prisma.user.deleteMany({ where: { id: buyer } });
  }
}, 60_000);
it.each([['name', 910, { title: '合成公仔A賞全新未拆' }], ['description', 911, { title: '合成公仔', summary: '旋轉拍賣商品，標價100元。全新，附吊牌。' }]])('finds a %s that says 全新 under the 全新 filter, and brings an entry stored before that rule up to date', async (_where, index, extra) => {
  const now = new Date(), added = lead(index, now, extra), key = 'source:' + added.id;
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  try {
    const listed = async (condition: string) => (await http.get('/discovery?limit=60&q=' + encodeURIComponent('合成公仔') + '&condition=' + condition)).body.items.map((p: DiscoveryProduct) => [p.key, p.condition]);
    expect(await listed('NEW')).toEqual([[key, 'UNKNOWN']]);
    expect(await listed('UNKNOWN')).toEqual([]);
    for (const condition of ['NEW', 'UNKNOWN']) expect(comparable(await readModel({ condition, limit: '60' }, new Date()))).toEqual(comparable(await fullScan({ condition, limit: '60' }, new Date())));
    // The entry as the previous release stored it: the product's own condition, and a hash without the filter value.
    const stored = await prisma.publicCatalogEntry.findUniqueOrThrow({ where: { key } });
    await prisma.publicCatalogEntry.update({ where: { key }, data: { condition: 'UNKNOWN', contentHash: discoveryHash([stored.product, stored.mapLocation]).slice(0, 32) } });
    expect(await listed('NEW')).toEqual([]);
    await reconcileCatalog();
    await buildCatalog();
    expect(await listed('NEW')).toEqual([[key, 'UNKNOWN']]);
  } finally { await prisma.externalSourceLead.update({ where: { id: added.id }, data: { status: 'WITHDRAWN' } }); }
});
it('repairs an entry that no longer matches its source row, and the full scan stays available as the switch-off path', async () => {
  await prisma.$executeRaw`UPDATE "PublicCatalogEntry" SET "price" = 1, "contentHash" = 'tampered' WHERE "key" = ${'source:' + leadIds[0]}`;
  await reconcileCatalog();
  await buildCatalog();
  const now = new Date();
  expect(comparable(await readModel({ q: run, limit: '60' }, now))).toEqual(comparable(await fullScan({ q: run, limit: '60' }, now)));
  process.env.PUBLIC_CATALOG_DISABLED = '1';
  expect(await catalogReady()).toBe(false);
  const scanned = await http.get('/discovery?limit=3&q=' + run);
  delete process.env.PUBLIC_CATALOG_DISABLED;
  const projected = await http.get('/discovery?limit=3&q=' + run);
  expect(scanned.status).toBe(200);
  expect(comparable(projected.body)).toEqual(comparable(scanned.body));
});

// ---- a reader and another builder at the same time --------------------------------
// Test instrument: counts the page reads of the full scan, and can stop one rebuild
// step at the moment it reads its source rows, which is after it has taken its marks
// and before it commits.
let scans = 0;
let gate: { holds: (ids: string[]) => boolean; reached: () => void; released: Promise<void> } | null = null;
prisma.$use(async (params, next) => {
  if (params.model === 'ExternalSourceLead' && params.action === 'findMany') {
    if (params.args?.take === 500) scans++;
    const ids = params.args?.where?.id?.in, held = gate;
    if (held && Array.isArray(ids) && held.holds(ids)) { gate = null; held.reached(); await held.released; }
  }
  return next(params);
});
// Runs `body` while another builder (the background worker, or a second server
// process; here buildCatalog) is stopped in the step whose source rows `holds`
// describes. `finish` lets that builder run to its end.
async function duringHeldStep(holds: (ids: string[]) => boolean, body: (finish: () => Promise<void>, bypasses: () => string[]) => Promise<void>) {
  let reached!: () => void, release!: () => void;
  const stopped = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('No rebuild step read the expected source rows')), 20_000);
    reached = () => { clearTimeout(timer); resolve(); };
  });
  gate = { holds, reached, released: new Promise<void>(resolve => { release = resolve; }) };
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const builder = buildCatalog();
  builder.catch(() => undefined); // Reported where it is awaited.
  try {
    await stopped;
    scans = 0;
    await body(async () => { release(); await builder; }, () => warn.mock.calls.map(call => String(call[0])).filter(line => line.startsWith('Public catalogue bypassed')));
  } finally {
    gate = null; release();
    await builder.catch(() => undefined);
    warn.mockRestore();
  }
}
const found = (response: { body: { items: DiscoveryProduct[] } }) => response.body.items.map(p => p.id);

it('waits for a write that another step is rebuilding instead of scanning, and then shows it', async () => {
  await buildCatalog(); expect(await catalogReady()).toBe(true);
  const added = lead(960, new Date(), { title: '別的步驟正在重建的合成來源' });
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  await duringHeldStep(ids => ids.includes(added.id), async (finish, bypasses) => {
    let answered = false;
    const reading = http.get('/discovery?q=' + encodeURIComponent('別的步驟正在重建 ' + run)).then(response => { answered = true; return response; });
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(answered).toBe(false);
    await finish();
    const response = await reading;
    expect(response.status).toBe(200);
    expect(found(response)).toEqual([added.id]);
    expect(scans).toBe(0);
    expect(bypasses()).toEqual([]);
  });
}, 60_000);
it('rebuilds a pending write in a step of its own, so background work never keeps it from readers', async () => {
  await buildCatalog(); expect(await catalogReady()).toBe(true);
  const before = lead(961, new Date(), { title: '背景重算之前寫入的合成來源' });
  leadIds.push(before.id);
  await prisma.externalSourceLead.create({ data: before });
  // What the worker does once a day: every entry is marked for re-derivation.
  await reconcileCatalog();
  // The first step that rebuilds anything besides that write is the one that is stopped.
  await duringHeldStep(ids => ids.some(id => id !== before.id), async (finish, bypasses) => {
    expect(found(await http.get('/discovery?q=' + encodeURIComponent('背景重算之前寫入 ' + run)))).toEqual([before.id]);
    // A write that arrives while the background step is in progress is rebuilt by its reader.
    const during = lead(962, new Date(), { title: '背景重算期間寫入的合成來源' });
    leadIds.push(during.id);
    await prisma.externalSourceLead.create({ data: during });
    expect(found(await http.get('/discovery?q=' + encodeURIComponent('背景重算期間寫入 ' + run)))).toEqual([during.id]);
    expect(scans).toBe(0);
    expect(bypasses()).toEqual([]);
    await finish();
    expect(await catalogReady()).toBe(true);
  });
}, 60_000);
it('answers from the full scan, once, when the step it waits for takes too long, and from the read model again afterwards', async () => {
  await buildCatalog(); expect(await catalogReady()).toBe(true);
  const added = lead(963, new Date(), { title: '重建步驟遲遲不結束的合成來源' });
  leadIds.push(added.id);
  await prisma.externalSourceLead.create({ data: added });
  const url = '/discovery?q=' + encodeURIComponent('重建步驟遲遲不結束 ' + run);
  await duringHeldStep(ids => ids.includes(added.id), async (finish, bypasses) => {
    const waited = await http.get(url);
    expect(waited.status).toBe(200);
    expect(found(waited)).toEqual([added.id]);
    expect(scans).toBeGreaterThan(0);
    // One request waits once: the full scan is not preceded by a second look at the read model.
    expect(bypasses()).toEqual(['Public catalogue bypassed, full scan used: reason busy, reads so far 1']);
    await finish();
    scans = 0;
    expect(found(await http.get(url))).toEqual([added.id]);
    expect(scans).toBe(0);
    expect(bypasses()).toHaveLength(1);
  });
}, 60_000);
it('takes the marks of one class and no more than a step asks for, whichever plan the database chooses', async () => {
  await buildCatalog(); expect(await catalogReady()).toBe(true); // Nothing is pending, so the only marks are the ones made here.
  const undo = Error('undo');
  // Left to itself the planner makes the choice of marks once. With these switched off
  // the choice becomes the inner side of a nested loop, which is the plan the database
  // keeps for a table that is usually empty: the server's own case.
  const plans = { chosen: [] as string[], nestedLoop: ['enable_hashjoin', 'enable_mergejoin', 'enable_material', 'enable_hashagg', 'enable_sort'] };
  const seen: Record<string, number[]> = {};
  for (const [plan, off] of Object.entries(plans)) {
    await expect(prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL plan_cache_mode = force_custom_plan'); // Planned at each execution, under the settings below.
      for (const name of off) await tx.$executeRawUnsafe('SET LOCAL ' + name + ' = off');
      // Three marks made by writes, then 300 made by the background re-derivation.
      await tx.$executeRaw`INSERT INTO "PublicCatalogDirty" ("kind", "refId", "priority") SELECT 'source', 'limit-check-' || n, CASE WHEN n <= 3 THEN 0 ELSE 1 END FROM generate_series(1, 303) AS n`;
      const taken = async (maxPriority: number) => [(await takeMarks(tx, maxPriority, 40)).length,
        (await tx.$queryRaw<Array<{ pending: number }>>`SELECT count(*)::int AS "pending" FROM "PublicCatalogDirty" WHERE "refId" LIKE 'limit-check-%'`)[0].pending];
      // The worker's step takes the writes alone, then 40 background marks; a reader's step takes no background mark.
      seen[plan] = [...await taken(1), ...await taken(1), ...await taken(0)];
      throw undo; // Nothing made here is kept.
    })).rejects.toBe(undo);
  }
  // Marks taken and marks left, after each of the three steps.
  expect(seen).toEqual({ chosen: [3, 300, 40, 260, 0, 260], nestedLoop: [3, 300, 40, 260, 0, 260] });
  expect(await prisma.publicCatalogDirty.count({ where: { refId: { startsWith: 'limit-check-' } } })).toBe(0);
}, 60_000);
