import { managementBody, managementHash } from '../lib/listingManagementOperation';
import { mapPresenceBody, mapPresenceUntil } from '../lib/mapPresence';
import { parseListingCreate } from '../lib/listingRules';

const listingId = '6f1c2d3e-4b5a-4c7d-8e9f-a0b1c2d3e4f5';
const base = { clientListingId: '1f1c2d3e-4b5a-4c7d-8e9f-a0b1c2d3e4f5', title: '測試商品', description: '合成測試商品說明', category: 'books', price: 100,
  deliveryMethods: ['MEETUP'], mediaIds: ['2f1c2d3e-4b5a-4c7d-8e9f-a0b1c2d3e4f5'], location: { county: '臺北市', district: '大安區', latitude: 25.026, longitude: 121.543 },
  publish: true, consentToMap: true, mapCheckIn: true };

describe('map display until the listing ends', () => {
  it('keeps the exact request hashes older App versions computed (values taken from the code before this change)', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    expect(parseListingCreate(base, now).requestHash).toBe('c951bfa37d1c2c633278f3f9e73a38442432b857c301f4b738c718196764a2ed');
    expect(parseListingCreate({ ...base, consentToMap: false, mapCheckIn: false }, now).requestHash).toBe('55fe56712467616d5657d310d6a17f3db7997940b1314f4539522276175efa5a');
    const { mapCheckIn: _omit, ...draft } = base;
    expect(parseListingCreate({ ...draft, publish: false }, now).requestHash).toBe('ba0d759b23f3d6aef9064a8df8211d00eaf52dd459d44c757abdcfa5fcfb9d9c');
    expect(managementHash(managementBody({ kind: 'MAP', listingId, expectedVersion: 2, changes: { display: true, consentToMap: true } }))).toBe('70e9030000536e813587e2946af78880889ed2b5629cab259c3b3ab6c8f33da4');
    expect(managementHash(managementBody({ kind: 'MAP', listingId, expectedVersion: 2, changes: { display: false, consentToMap: false } }))).toBe('bf8f96ce4f0b045ef802d3c906301121970ceca6f85164544f38426ca8a753c0');
    expect(managementHash(managementBody({ kind: 'EDIT', listingId, expectedVersion: 2, changes: { title: ' 書 ', price: 10 } }))).toBe('4557d6fb6a3229035f5c9a177a88a0ba930300fc1450b3d93e9ab9cb44489a89');
  });

  it('lasts until the listing ends only when asked; legacy requests keep one hour and their old hash', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    const legacy = parseListingCreate(base, now);
    expect(legacy.data.mapVisibleUntil!.getTime() - now.getTime()).toBe(3_600_000);
    expect(legacy.data.mapUntilListingEnd).toBe(false);
    const untilEnd = parseListingCreate({ ...base, mapUntilListingEnd: true }, now);
    expect(untilEnd.data.mapVisibleUntil).toEqual(untilEnd.data.expiresAt);
    expect(untilEnd.data.mapUntilListingEnd).toBe(true);
    expect(untilEnd.requestHash).not.toBe(legacy.requestHash);
    expect(parseListingCreate({ ...base, mapUntilListingEnd: false }, now).data.mapUntilListingEnd).toBe(false);
    expect(() => parseListingCreate({ ...base, mapCheckIn: false, mapUntilListingEnd: true }, now)).toThrow();
  });

  it('accepts untilListingEnd only together with an explicit display consent', () => {
    expect(mapPresenceBody({ expectedVersion: 1, display: true, consentToMap: true, untilListingEnd: true }).untilListingEnd).toBe(true);
    expect(() => mapPresenceBody({ expectedVersion: 1, display: false, untilListingEnd: true })).toThrow();
    expect(() => mapPresenceBody({ expectedVersion: 1, display: true, untilListingEnd: true })).toThrow();
    const now = new Date('2026-12-04T12:00:00Z'), end = new Date('2026-12-20T12:00:00Z');
    expect(mapPresenceUntil(true, now, end, true)).toEqual(end);
    expect(mapPresenceUntil(true, now, end)!.getTime() - now.getTime()).toBe(3_600_000);
  });

  it('normalizes a location edit with the explicit map choice; old MAP and EDIT hashes are unchanged', () => {
    const oldMap = managementBody({ kind: 'MAP', listingId, expectedVersion: 2, changes: { display: true, consentToMap: true } });
    expect(oldMap.changes).toEqual({ display: true, consentToMap: true });
    const newMap = managementBody({ kind: 'MAP', listingId, expectedVersion: 2, changes: { display: true, consentToMap: true, untilListingEnd: true } });
    expect(newMap.changes).toEqual({ display: true, consentToMap: true, untilListingEnd: true });
    expect(managementHash(newMap)).not.toBe(managementHash(oldMap));
    const oldEdit = managementBody({ kind: 'EDIT', listingId, expectedVersion: 2, changes: { title: ' 書 ' } });
    expect(oldEdit.changes).toEqual({ title: '書' });
    const moved = managementBody({ kind: 'EDIT', listingId, expectedVersion: 2,
      changes: { title: '書', location: { longitude: 121.543, latitude: 25.026, district: '大安區', county: '臺北市' } } });
    expect(JSON.stringify(moved.changes)).toBe(JSON.stringify({ title: '書', location: { county: '臺北市', district: '大安區', latitude: 25.026, longitude: 121.543 }, mapDisplay: false }));
    expect(() => managementBody({ kind: 'EDIT', listingId, expectedVersion: 2, changes: { title: '書', mapDisplay: true } })).toThrow();
    expect(() => managementBody({ kind: 'EDIT', listingId, expectedVersion: 2, changes: { title: '書', location: { county: '臺北市', district: '大安區', latitude: 40, longitude: 121.5 } } })).toThrow();
  });
});
