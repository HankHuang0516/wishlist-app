import * as Location from 'expo-location';
import type { createApi } from './api';
import { TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';
import { approximateListingPoint } from './listingLocation';

// Address ⇄ pin ⇄ county/district for the listing location picker. Search runs
// only when the seller presses 搜尋 (the server side uses OpenStreetMap, which
// forbids search-as-you-type). Typed text and the exact pin never leave the
// phone except for these lookups; the listing only stores the ~2 km grid point.
type Api = ReturnType<typeof createApi>;
export type Area = { county: string; district: string };
export type PlaceHit = Area & { latitude: number; longitude: number; label: string };

const inTaiwan = (latitude: number, longitude: number) =>
  Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= 20 && latitude <= 26.6 && longitude >= 117 && longitude <= 123.8;
const county = (raw: string) => raw.trim().replace(/^台/, '臺');
/** Road-level text: house numbers, floors and rooms are not needed for a ~2 km area and never leave the phone. */
export function roadLevel(query: string) {
  return query.replace(/[0-9０-９]+(?:\s*[-－~～之]\s*[0-9０-９]+)*\s*(?:號|号|樓|楼|F|f|室)(?:\s*之\s*[0-9０-９]+)?/g, ' ').replace(/之\s*[0-9０-９]+/g, ' ').replace(/[0-9０-９]+\s*[-－]\s*(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
}
// ~110 m: enough to tell districts apart, without sending the exact pin.
const coarse = (value: number) => Math.round(value * 1000) / 1000;

/** Picks this app's county and district names out of geocoder address parts. */
export function matchArea(values: Array<string | null | undefined>): Area {
  const texts = values.filter((value): value is string => typeof value === 'string' && !!value.trim()).map(value => value.trim());
  const found = texts.map(county).find(name => TAIWAN_DISTRICTS[name]);
  if (!found) return { county: '', district: '' };
  const district = texts.find(name => TAIWAN_DISTRICTS[found].has(name)) ?? texts.map(county).find(name => TAIWAN_DISTRICTS[found].has(name)) ?? '';
  return { county: found, district };
}

function validHits(value: unknown): PlaceHit[] {
  const rows = value && typeof value === 'object' && Array.isArray((value as { results?: unknown }).results) ? (value as { results: unknown[] }).results : [];
  return rows.flatMap(row => {
    if (!row || typeof row !== 'object') return [];
    const hit = row as Record<string, unknown>;
    const latitude = Number(hit.latitude), longitude = Number(hit.longitude);
    const area = matchArea([hit.county as string, hit.district as string]);
    return inTaiwan(latitude, longitude) && area.county ? [{ ...area, latitude, longitude, label: typeof hit.label === 'string' ? hit.label.slice(0, 120) : `${area.county}${area.district}` }] : [];
  }).slice(0, 5);
}

/** The phone's own geocoder first (best Taiwan address coverage), then the server. `serverOnly` is for
 * district centres, whose results must carry a county and district to be checked against the menu. */
export async function findPlaces(api: Api, query: string, geocode = Location.geocodeAsync, serverOnly = false): Promise<PlaceHit[]> {
  const text = roadLevel(query);
  if (text.length < 2) return [];
  if (!serverOnly) try {
    const own = (await geocode(text)).find(hit => inTaiwan(hit.latitude, hit.longitude));
    if (own) return [{ latitude: own.latitude, longitude: own.longitude, county: '', district: '', label: text }];
  } catch { /* fall through to the server */ }
  return validHits(await api<unknown>('/places/search', { method: 'POST', body: JSON.stringify({ query: text }) }));
}

/** County and district at a point: the server (Traditional Chinese names) first, then the phone. */
export async function areaAt(api: Api, exactLatitude: number, exactLongitude: number, reverse = Location.reverseGeocodeAsync): Promise<Area | null> {
  const latitude = coarse(exactLatitude), longitude = coarse(exactLongitude);
  try {
    const row = await api<Record<string, unknown>>('/places/reverse', { method: 'POST', body: JSON.stringify({ latitude, longitude }) });
    const area = matchArea([row?.county as string, row?.district as string]);
    if (area.county && area.district) return area;
  } catch { /* fall back to the phone's geocoder */ }
  try {
    const place = (await reverse({ latitude, longitude })).at(0);
    const area = place ? matchArea([place.region, place.city, place.subregion, place.district, place.name]) : null;
    if (area?.county && area.district) return area;
  } catch { /* unknown */ }
  return null;
}

/** The ~2 km area buyers see, drawn around the public grid point of a pin. */
export function publicArea(longitude: number, latitude: number) {
  const grid = approximateListingPoint(longitude, latitude), lat = Number(grid.latitude), lng = Number(grid.longitude);
  // 1.6 km reaches every corner of the ~2.2 × 2.0 km grid cell anywhere in Taiwan, so the seller's pin is always inside.
  const radius = 1600, points = 48, ring: [number, number][] = [];
  for (let i = 0; i <= points; i++) {
    const angle = (i / points) * 2 * Math.PI;
    ring.push([lng + (radius * Math.cos(angle)) / (111_320 * Math.cos(lat * Math.PI / 180)), lat + (radius * Math.sin(angle)) / 111_320]);
  }
  return { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [ring] } }] };
}
