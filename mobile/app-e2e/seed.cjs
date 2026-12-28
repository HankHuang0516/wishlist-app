// Made-up accounts and outside items for the isolated database. Prints the accounts, whose password exists only here.
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
require('../../scripts/assert-test-database.cjs').assertTestDatabase(process.env.DATABASE_URL);
const server = name => require(path.join(process.env.E2E_SERVER, name));
const prisma = server('dist/lib/prisma').default;
const { parseLead } = server('dist/lib/sourceLeadRules');
const { countyIllustration, COUNTY_ILLUSTRATION_SOURCE } = server('dist/lib/sourceCountyIllustration');

// The three kinds of outside item: at a public meeting point, with only a county, and with no area at all.
function outsideItem(number, kind) {
  const now = Date.now(), posted = new Date(now - number * 3600000).toISOString(), checkedAt = new Date(now - 60000).toISOString();
  const archiveItemId = 'SYNTHETIC-E2E-' + randomUUID(), url = 'https://www.facebook.com/groups/123456789/posts/' + archiveItemId;
  const media = [0, 1].map(sequence => { const photo = String(1000 + number * 10 + sequence); return { id: randomUUID(), archiveItemId, sourceUrl: url,
    permission: 'PUBLIC_DISPLAY_AND_STORAGE', rightsBasis: 'HANK_USER_DIRECTED', reviewed: true, storageProvider: 'FLICKR', rightsEvidenceRef: 'consent:synthetic-display',
    mappingEvidenceRef: 'review:synthetic-photo', uploadReceiptRef: 'source:synthetic-flickr', sequence, alt: '合成商品照片', checkedAt, permissionExpiresAt: new Date(now + 86400000).toISOString(), flickrPhotoId: photo,
    imageUrl: `https://live.staticflickr.com/1/${photo}_abc_b.jpg`, thumbnailUrl: `https://live.staticflickr.com/1/${photo}_abc_s.jpg` }; });
  const evidence = { sourceUrl: url, sourcePublic: true, publicSourceRef: 'review:synthetic-public', dateRef: 'review:synthetic-date', independentlyReviewed: true,
    selfWrittenSummary: true, noCopiedTextOrImages: true, noPrivateData: true, reviewRef: 'review:synthetic-review', media,
    publicFacts: { priceText: String(1000 + number), currencyStatus: 'TWD', priceUnitStatus: 'SOURCE_STATED', sourceAccessNotice: '公開來源', originalDateLabel: '合成貼文', locationRelation: '合成位置', coordinateQualityNotes: [] } };
  const item = { archiveItemId, libraryFileId: 'libfile_' + 'a'.repeat(32), archiveVersion: 1, archiveSha256: 'a'.repeat(64), title: `合成外部商品 ${number}`,
    summary: '自動測試用的合成商品，不是真實販售。', canonicalUrl: url, postedEarliestAt: posted, postedLatestAt: posted, checkedAt };
  if (kind === 'place') return parseLead({ ...item, county: '臺南市', district: '永康區', publicPlaceName: '合成公共面交點', publicAddress: '臺南市永康區合成路123號', latitude: 23, longitude: 120.236,
    evidence: { ...evidence, locationRef: 'review:synthetic-location', coordinateRef: 'review:synthetic-coordinate', locationSourceUrl: 'https://public.example.invalid/qa',
      coordinateSourceUrl: 'https://public.example.invalid/map', publicPlace: true, locationType: 'PUBLIC_MEETING_POINT', sourceMeetingPointConfirmed: true } }, new Date());
  if (kind === 'county') { const point = countyIllustration('桃園市'); return parseLead({ ...item, county: '桃園市', district: '桃園區', publicPlaceName: '桃園市概略示意位置', publicAddress: '桃園市（概略位置，非取貨點）',
    latitude: point.latitude, longitude: point.longitude, evidence: { ...evidence, locationRef: 'review:synthetic-county', coordinateRef: 'source:post-dataset-25489', locationSourceUrl: url,
      coordinateSourceUrl: COUNTY_ILLUSTRATION_SOURCE, publicPlace: false, locationType: 'COUNTY_ILLUSTRATION', sourceMeetingPointConfirmed: false,
      countyIllustration: { county: '桃園市', sourceUrl: url, sourceCountyRef: 'review:synthetic-county', representativeKey: point.key, approvalRef: 'consent:synthetic-county' } } }, new Date()); }
  return { ...parseLead({ ...item, libraryFileId: null, archiveVersion: null, archiveSha256: null, county: null, district: null, publicPlaceName: null, publicAddress: null, latitude: null, longitude: null,
    evidence: { ...evidence, publicPlace: false, locationType: 'SELLER_CONTACT_REQUIRED', sourceMeetingPointConfirmed: false, sourceCheckRef: 'source:synthetic-check' } }, new Date(), true), recordOrigin: 'DB_MASTER' };
}

(async () => {
  const password = 'Qa1' + randomBytes(12).toString('hex'), hash = server('node_modules/bcryptjs').hashSync(password, 10), run = randomBytes(6).toString('hex');
  const account = async (role, name) => (await prisma.user.create({ data: { phoneNumber: run + role, password: hash, name, email: `${role}${run}@example.invalid`, isEmailVerified: true }, select: { email: true } })).email;
  const accounts = { password, seller: await account('seller', '合成賣家'), buyer: await account('buyer', '合成買家') };
  for (const [index, kind] of ['place', 'county', 'contact', 'place', 'county', 'contact'].entries()) await prisma.externalSourceLead.create({ data: { ...outsideItem(index + 1, kind), status: 'PUBLISHED' } });
  await prisma.$disconnect();
  process.stdout.write(JSON.stringify(accounts));
})().catch(error => { console.error(error); process.exit(1); });
