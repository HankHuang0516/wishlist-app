import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-location', () => ({ geocodeAsync: vi.fn(async () => []), reverseGeocodeAsync: vi.fn(async () => []) }));
import { areaAt, findPlaces, matchArea, publicArea, roadLevel } from '../listingPlace';
import { approximateListingPoint } from '../listingLocation';

const api = (impl: (path: string, init?: RequestInit) => unknown) => vi.fn(async (path: string, init?: RequestInit) => impl(path, init)) as never;

describe('listing place lookup on the phone', () => {
  it('matches geocoder parts to this app\'s county and district names', () => {
    expect(matchArea(['大安區', '台北市', null])).toEqual({ county: '臺北市', district: '大安區' });
    expect(matchArea(['Taipei'])).toEqual({ county: '', district: '' });
  });

  it('uses the phone geocoder first and the server only when it finds nothing in Taiwan', async () => {
    const server = api(() => ({ results: [{ label: '大安森林公園', county: '台北市', district: '大安區', latitude: 25.03, longitude: 121.536 }, { label: 'Tokyo', county: 'Tokyo', district: '', latitude: 35.6, longitude: 139.7 }] }));
    const own = await findPlaces(server, '新生南路二段1號', async () => [{ latitude: 25.03, longitude: 121.53, accuracy: 1 }] as never);
    expect(own).toEqual([{ latitude: 25.03, longitude: 121.53, county: '', district: '', label: '新生南路二段' }]);
    expect(server).not.toHaveBeenCalled();
    const fallback = await findPlaces(server, '大安森林公園', async () => [{ latitude: 35.6, longitude: 139.7, accuracy: 1 }] as never);
    expect(fallback).toEqual([{ label: '大安森林公園', county: '臺北市', district: '大安區', latitude: 25.03, longitude: 121.536 }]);
    expect(server).toHaveBeenCalledWith('/places/search', { method: 'POST', body: JSON.stringify({ query: '大安森林公園' }) });
    expect(await findPlaces(server, ' 大 '.trim().slice(0, 1))).toEqual([]);
  });

  it('keeps house numbers and the exact pin on the phone', async () => {
    expect(roadLevel('新生南路二段1號3樓')).toBe('新生南路二段');
    expect(roadLevel('合成測試路12-3號')).toBe('合成測試路');
    const server = api(() => ({ results: [] }));
    await findPlaces(server, '信義路五段7號12樓', async () => []);
    expect(server).toHaveBeenCalledWith('/places/search', { method: 'POST', body: JSON.stringify({ query: '信義路五段' }) });
    const reverse = api(() => ({ county: '臺北市', district: '大安區' }));
    await areaAt(reverse, 25.026381, 121.543219);
    expect(reverse).toHaveBeenCalledWith('/places/reverse', { method: 'POST', body: JSON.stringify({ latitude: 25.026, longitude: 121.543 }) });
  });

  it('asks the server for the district at a point, then the phone, and admits when neither knows', async () => {
    expect(await areaAt(api(() => ({ county: '臺北市', district: '大安區' })), 25.03, 121.54)).toEqual({ county: '臺北市', district: '大安區' });
    const down = api(() => { throw new Error('503'); });
    expect(await areaAt(down, 25.03, 121.54, async () => [{ region: '台北市', district: '大安區' }] as never)).toEqual({ county: '臺北市', district: '大安區' });
    expect(await areaAt(down, 25.03, 121.54, async () => [{ region: 'Taipei City', district: "Da'an District" }] as never)).toBeNull();
  });

  it('draws the buyer-visible area around the public grid point, not the exact pin', () => {
    const area = publicArea(121.5431, 25.0263);
    const grid = approximateListingPoint(121.5431, 25.0263);
    const ring = area.features[0].geometry.coordinates[0];
    expect(ring).toHaveLength(49);
    const lng = ring.reduce((sum, point) => sum + point[0], 0) / ring.length, lat = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
    expect(Math.abs(lng - Number(grid.longitude))).toBeLessThan(0.001);
    expect(Math.abs(lat - Number(grid.latitude))).toBeLessThan(0.001);
    // Every corner of the grid cell lies inside the drawn area, even in the far south.
    const south = publicArea(120.8099, 21.9101), cellLat = 21.91, cellLng = 120.81;
    const radiusM = (south.features[0].geometry.coordinates[0][12][1] - cellLat) * 111_320;
    const corner = Math.hypot(0.01 * 111_320 * Math.cos(cellLat * Math.PI / 180), 0.01 * 111_320);
    expect(radiusM).toBeGreaterThan(corner);
    expect(Math.abs(south.features[0].geometry.coordinates[0][0][0] - cellLng)).toBeGreaterThan(0);
  });
});
