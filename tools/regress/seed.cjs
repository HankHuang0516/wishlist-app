// Made-up accounts and outside items for an isolated test database. Nothing here is real.
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const root = path.join(__dirname, '../..');
require(path.join(root, 'scripts/assert-test-database.cjs')).assertTestDatabase(process.env.DATABASE_URL);
const server = name => require(path.join(root, 'server', name));
const prisma = server('dist/lib/prisma').default;
const { parseLead } = server('dist/lib/sourceLeadRules');
const { sourceLeadMedia } = server('dist/lib/sourceLeadMedia');
const { countyIllustration, COUNTY_ILLUSTRATION_SOURCE } = server('dist/lib/sourceCountyIllustration');

function outsideItems() {
  const now = new Date(), posted = new Date(now - 86400000).toISOString(), checkedAt = new Date(now - 60000).toISOString();
  const common = name => {
    const archiveItemId = 'SYNTHETIC-APP-' + randomUUID();
    return { archiveItemId, libraryFileId: 'libfile_' + 'a'.repeat(32), archiveVersion: 1, archiveSha256: 'a'.repeat(64), title: name,
      summary: '公開來源參考，庫存與交易待確認。', canonicalUrl: 'https://www.facebook.com/groups/123456789/posts/' + archiveItemId,
      postedEarliestAt: posted, postedLatestAt: posted, checkedAt };
  };
  const proof = url => ({ sourceUrl: url, sourcePublic: true, publicSourceRef: 'review:synthetic-public', dateRef: 'review:synthetic-date',
    independentlyReviewed: true, selfWrittenSummary: true, noCopiedTextOrImages: true, noPrivateData: true, reviewRef: 'review:synthetic-review' });
  const facts = { priceText: '1000', currencyStatus: 'TWD', priceUnitStatus: 'SOURCE_STATED', sourceAccessNotice: '公開來源', originalDateLabel: '來源昨日貼文', locationRelation: '公共面交點', coordinateQualityNotes: [] };
  const place = common('合成電腦螢幕（公共面交點）'), url = place.canonicalUrl;
  const media = [0, 1].map(sequence => ({ id: randomUUID(), archiveItemId: place.archiveItemId, sourceUrl: url, permission: 'PUBLIC_DISPLAY_AND_STORAGE',
    rightsBasis: 'HANK_USER_DIRECTED', reviewed: true, storageProvider: 'FLICKR', rightsEvidenceRef: 'consent:synthetic-display', mappingEvidenceRef: 'review:synthetic-photo',
    uploadReceiptRef: 'source:synthetic-flickr', sequence, alt: '合成商品照片', checkedAt,
    permissionExpiresAt: new Date(+now + 86400000).toISOString(), flickrPhotoId: String(100 + sequence),
    imageUrl: `https://live.staticflickr.com/1/${100 + sequence}_abc_b.jpg`, thumbnailUrl: `https://live.staticflickr.com/1/${100 + sequence}_abc_s.jpg` }));
  const county = common('合成腳踏車（只知道縣市）'), point = countyIllustration('桃園市');
  const contact = common('合成書櫃（地點問賣家）');
  return [
    [{ ...place, county: '臺南市', district: '永康區', publicPlaceName: '合成公共面交點', publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.236,
      evidence: { ...proof(url), locationRef: 'review:synthetic-location', coordinateRef: 'review:synthetic-coordinate', locationSourceUrl: 'https://public.example.invalid/qa',
        coordinateSourceUrl: 'https://public.example.invalid/map', publicPlace: true, locationType: 'PUBLIC_MEETING_POINT', sourceMeetingPointConfirmed: true, publicFacts: facts, media } }, false],
    [{ ...county, county: '桃園市', district: '桃園區', publicPlaceName: '桃園市概略示意位置', publicAddress: '桃園市（概略位置，非取貨點）', latitude: point.latitude, longitude: point.longitude,
      evidence: { ...proof(county.canonicalUrl), locationRef: 'review:synthetic-county', coordinateRef: 'source:post-dataset-25489', locationSourceUrl: county.canonicalUrl, coordinateSourceUrl: COUNTY_ILLUSTRATION_SOURCE,
        publicPlace: false, locationType: 'COUNTY_ILLUSTRATION', sourceMeetingPointConfirmed: false, publicFacts: { ...facts, locationRelation: '概略位置' },
        countyIllustration: { county: '桃園市', sourceUrl: county.canonicalUrl, sourceCountyRef: 'review:synthetic-county', representativeKey: point.key, approvalRef: 'consent:synthetic-county' } } }, false],
    [{ ...contact, libraryFileId: null, archiveVersion: null, archiveSha256: null, county: null, district: null, publicPlaceName: null, publicAddress: null, latitude: null, longitude: null,
      evidence: { ...proof(contact.canonicalUrl), publicPlace: false, locationType: 'SELLER_CONTACT_REQUIRED', sourceMeetingPointConfirmed: false, sourceCheckRef: 'source:synthetic-check' } }, true],
  ].map(([input, databaseOnly]) => ({ ...parseLead(input, now, databaseOnly), ...(databaseOnly ? { recordOrigin: 'DB_MASTER' } : {}) }));
}

(async () => {
  const password = randomBytes(18).toString('base64url'), hash = server('node_modules/bcryptjs').hashSync(password, 10), run = randomUUID();
  const account = role => prisma.user.create({ data: { phoneNumber: run + role, password: hash, name: '合成' + role, email: run + role + '@example.invalid', isEmailVerified: true }, select: { email: true, id: true } });
  const seller = await account('賣家'), buyer = await account('買家');
  const items = outsideItems();
  // The server leaves out a photo it does not accept without a word, and then no photo field is tested at all.
  if (sourceLeadMedia(items[0]).length !== 2) throw new Error('合成外部商品的照片沒有被伺服器接受，照片欄位會測不到');
  for (const data of items) await prisma.externalSourceLead.create({ data });
  await prisma.$disconnect();
  process.stdout.write(JSON.stringify({ password, seller: seller.email, buyer: buyer.email }));
})().catch(error => { console.error(error); process.exit(1); });
