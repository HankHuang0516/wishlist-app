import { describe, expect, it } from 'vitest';
import { earliestExtensionDate, listingEditBody, managementTab, MANAGEMENT_TABS, mapShownUntilEnd, mapStatusText, parseManagedListing, parseManagedListingPage } from '../managedListing';

const id = 'b5abf861-a66d-4072-876b-4f0ab3172dac';
const mediaId = 'fab22941-2df0-4ca4-90c2-70c504527243';
const api = 'https://example.com';
const row = { id, ownerUserId: 42, owner: { id: 42, name: 'Tester' }, version: 3,
  title: '檯燈', description: '二手檯燈', status: 'ACTIVE', condition: 'USED', category: 'home',
  price: '590', currency: 'TWD', createdAt: '2026-09-25T00:00:00.000Z', publishedAt: '2026-09-25T00:00:00.000Z', expiresAt: '2026-10-25T00:00:00.000Z',
  location: { county: '新北市', district: '板橋區' }, media: [{ id: mediaId, thumbnailUrl: `${api}/api/listing-media/${mediaId}/thumbnail` }] };

describe('my listings safety and management', () => {
  it('keeps the approved seller tab order without losing removed listings', () => {
    expect(MANAGEMENT_TABS).toEqual(['在售', '已保留', '草稿', '已售出', '已失效', '已移除']);
  });
  it('projects only own listing fields and checks owner identity', () => {
    expect(parseManagedListing({ ...row, requestHash: 'private' }, 42, api)).not.toHaveProperty('requestHash');
    expect(() => parseManagedListing({ ...row, ownerUserId: 43 }, 42, api)).toThrow();
    expect(() => parseManagedListing({ ...row, owner: { id: 43 } }, 42, api)).toThrow();
    expect(() => parseManagedListing({ ...row, media: [{ id: mediaId, thumbnailUrl: 'https://evil.test/photo' }] }, 42, api)).toThrow();
  });
  it('rejects malformed pages, duplicates and non-progressing cursors', () => {
    expect(parseManagedListingPage({ items: [row], nextCursor: id }, 42, api).items).toHaveLength(1);
    for (const value of [{ items: [row, row], nextCursor: null }, { items: [], nextCursor: id },
      { items: [row], nextCursor: mediaId }, { items: 'bad', nextCursor: null }])
      expect(() => parseManagedListingPage(value, 42, api)).toThrow();
  });
  it('classifies expired active goods separately from true active goods', () => {
    const item = parseManagedListing(row, 42, api);
    expect(managementTab(item, Date.parse('2026-10-01T00:00:00Z'))).toBe('在售');
    expect(managementTab(item, Date.parse('2026-11-01T00:00:00Z'))).toBe('已失效');
    expect(managementTab({ ...item, status: 'RESERVED' }, Date.parse('2026-10-01T00:00:00Z'))).toBe('已保留');
    expect(managementTab({ ...item, status: 'SOLD' })).toBe('已售出');
    expect(managementTab({ ...item, status: 'DRAFT' })).toBe('草稿');
  });
  it('builds versioned edits without writing arbitrary fields', () => {
    const item = parseManagedListing(row, 42, api);
    expect(listingEditBody(item, ' 新檯燈 ', ' 九成新 ', '600')).toEqual({ expectedVersion: 3, title: '新檯燈', description: '九成新', price: 600 });
    expect(() => listingEditBody(item, '檯燈', '', '600')).toThrow();
    expect(() => listingEditBody(item, '檯燈', '說明', '1e3')).toThrow();
  });
  it('starts extension after the current deadline or today if already expired', () => {
    const now = new Date('2026-09-26T10:00:00.000Z');
    expect(earliestExtensionDate('2026-10-26T15:59:59.999Z', now)).toBe('2026-10-27');
    expect(earliestExtensionDate('2026-09-20T15:59:59.999Z', now)).toBe('2026-09-26');
    expect(earliestExtensionDate(null, now)).toBe('2026-09-26');
    expect(() => earliestExtensionDate('not-a-date', now)).toThrow();
  });
});

describe('map display until the listing ends', () => {
  it('keeps the public grid point and names how long the map display lasts', () => {
    const parsed = parseManagedListing({ ...row, location: { county: '新北市', district: '板橋區', publicLatitude: 25.01, publicLongitude: 121.47 } }, 42, api);
    expect(parsed.location).toEqual({ county: '新北市', district: '板橋區', latitude: 25.01, longitude: 121.47 });
    expect(parseManagedListing(row, 42, api).location).toEqual({ county: '新北市', district: '板橋區', latitude: null, longitude: null });
    const now = Date.parse('2026-10-01T00:00:00Z');
    const live = { status: 'ACTIVE' as const, expiresAt: row.expiresAt };
    const untilEnd = { ...live, mapVisibleUntil: row.expiresAt, mapUntilListingEnd: true };
    expect(mapShownUntilEnd(untilEnd, now)).toBe(true);
    expect(mapStatusText(untilEnd, now)).toBe('地圖顯示到刊登結束（10/25）');
    // A legacy one-hour check-in that happens to end with the listing is still not "until the end".
    expect(mapShownUntilEnd({ ...untilEnd, mapUntilListingEnd: false }, now)).toBe(false);
    expect(mapStatusText({ ...live, mapVisibleUntil: '2026-10-01T01:00:00.000Z', mapUntilListingEnd: false }, now)).toMatch(/^地圖顯示至 /);
    expect(mapStatusText({ ...live, mapVisibleUntil: null, mapUntilListingEnd: false }, now)).toBe('目前不在地圖顯示');
    expect(mapStatusText({ ...live, mapVisibleUntil: '2026-09-30T00:00:00.000Z', mapUntilListingEnd: false }, now)).toBe('目前不在地圖顯示');
    expect(mapStatusText({ ...untilEnd, status: 'SOLD' }, now)).toBe('目前不在地圖顯示');
    expect(parseManagedListing({ ...row, mapUntilListingEnd: true }, 42, api).mapUntilListingEnd).toBe(true);
    expect(parseManagedListing(row, 42, api).mapUntilListingEnd).toBe(false);
  });
});
