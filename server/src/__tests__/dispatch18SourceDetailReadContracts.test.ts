import express from 'express';
import sharp from 'sharp';
import { createLoopbackRequest } from './integration/loopbackHttp';
import { ListingFlickrStorage } from '../lib/listingFlickrStorage';
import prisma from '../lib/prisma';
import { parseLead } from '../lib/sourceLeadRules';
import { createSourceLeadRoutes } from '../routes/sourceLeadRoutes';

jest.mock('../lib/prisma', () => ({
  __esModule: true, default: { externalSourceLead: { findUnique: jest.fn() } },
}));
jest.mock('../lib/listingFlickrStorage', () => ({
  ...jest.requireActual('../lib/listingFlickrStorage'),
  ListingFlickrStorage: jest.fn(),
}));

const app = express();
app.use('/api/source-leads', createSourceLeadRoutes());
const http = createLoopbackRequest(app);
const read = jest.mocked(prisma.externalSourceLead.findUnique);
const store = jest.mocked(ListingFlickrStorage);
const readBytes = jest.fn();
const id = '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const photoId = '5bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const archiveItemId = 'qa-source-fixture';
const canonicalUrl = 'https://example.invalid/qa/product';
const syntheticFlickrId = '123';
const thumbnailUrl = 'https://live.staticflickr.com/1/123_abc_s.jpg';
let jpeg: Buffer;
const previousFlag = process.env.SOURCE_LEADS_PUBLIC_ENABLED;
const previousMaxAge = process.env.MEDIA_THUMBNAIL_MAX_AGE_S;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#38a' } }).jpeg().toBuffer();
});
beforeEach(() => {
  jest.resetAllMocks();
  store.mockImplementation(() => ({ read: readBytes } as never));
  process.env.SOURCE_LEADS_PUBLIC_ENABLED = '1';
  process.env.MEDIA_THUMBNAIL_MAX_AGE_S = '600';
});
afterAll(() => {
  for (const [key,value] of [['SOURCE_LEADS_PUBLIC_ENABLED',previousFlag],['MEDIA_THUMBNAIL_MAX_AGE_S',previousMaxAge]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function fixture() {
  const now = new Date(), past = new Date(now.getTime() - 3600_000).toISOString();
  const evidence = {
    sourceUrl: canonicalUrl, sourcePublic: true, independentlyReviewed: true, selfWrittenSummary: true,
    noCopiedTextOrImages: true, noPrivateData: true, publicPlace: true, sourceMeetingPointConfirmed: true,
    locationType: 'PUBLIC_MEETING_POINT', publicSourceRef: 'source:qa-public', dateRef: 'source:qa-date',
    locationRef: 'source:qa-location', coordinateRef: 'source:qa-coordinate', reviewRef: 'review:qa-approved',
    locationSourceUrl: 'https://example.invalid/qa/location', coordinateSourceUrl: 'https://example.invalid/qa/coordinates',
    media: [{
      id: photoId, archiveItemId, sourceUrl: canonicalUrl, permission: 'PUBLIC_DISPLAY_AND_STORAGE',
      reviewed: true, storageProvider: 'FLICKR', rightsEvidenceRef: 'consent:fixture-rights',
      mappingEvidenceRef: 'review:fixture-mapping', uploadReceiptRef: 'review:fixture-upload',
      sequence: 0, alt: '合成檯燈照片', checkedAt: past,
      permissionExpiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
      flickrPhotoId: syntheticFlickrId, imageUrl: 'https://live.staticflickr.com/1/123_abc_b.jpg', thumbnailUrl,
    }],
  };
  const parsed = parseLead({
    title: '合成來源檯燈', summary: '合成測試用商品資料', canonicalUrl, archiveItemId,
    libraryFileId: 'libfile_' + '0'.repeat(32), archiveVersion: 1, archiveSha256: '0'.repeat(64),
    county: '新北市', district: '板橋區', publicPlaceName: '合成測試廣場', publicAddress: '新北市板橋區合成廣場',
    latitude: 25.01, longitude: 121.46, checkedAt: past, postedEarliestAt: past, postedLatestAt: past, evidence,
  }, now);
  return { ...parsed, id, status: 'PUBLISHED', recordOrigin: 'ARCHIVE_IMPORT', sellerRoute: null };
}

it('public source detail returns a valid synthetic lead and excludes a withdrawn lead', async () => {
  const lead = fixture();
  read.mockResolvedValueOnce(lead as never).mockResolvedValueOnce({ ...lead, status: 'WITHDRAWN' } as never);
  const url = '/api/source-leads/' + id;
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['cache-control']).toBe('no-store');
  expect(ok.body).toMatchObject({ id, title: lead.title, county: '新北市', stockStatus: 'UNKNOWN', checkoutEnabled: false });
  expect(ok.body).not.toHaveProperty('evidence');
  expect(ok.body).not.toHaveProperty('archiveSha256');
  const gone = await http.get(url);
  expect(gone.status).toBe(404);
  expect(gone.text).not.toContain(lead.title);
  expect(read).toHaveBeenCalledTimes(2);
  expect(readBytes).not.toHaveBeenCalled();
});

it('public source thumbnail serves only synthetic bytes from the media double and stops after withdrawal', async () => {
  const lead = fixture();
  read.mockResolvedValueOnce(lead as never).mockResolvedValueOnce({ ...lead, status: 'WITHDRAWN' } as never);
  readBytes.mockResolvedValueOnce(jpeg);
  const url = '/api/source-leads/' + id + '/media/' + photoId + '/thumbnail';
  const ok = await http.get(url);
  expect(ok.status).toBe(200);
  expect(ok.headers['content-type']).toBe('image/jpeg');
  expect(ok.headers['x-content-type-options']).toBe('nosniff');
  expect(ok.headers['cache-control']).toBe('private, max-age=600');
  expect(ok.body).toEqual(jpeg);
  expect(readBytes).toHaveBeenCalledWith(thumbnailUrl, syntheticFlickrId);
  const gone = await http.get(url);
  expect(gone.status).toBe(404);
  expect(gone.headers['content-type']).not.toContain('image/jpeg');
  expect(readBytes).toHaveBeenCalledTimes(1);
});
