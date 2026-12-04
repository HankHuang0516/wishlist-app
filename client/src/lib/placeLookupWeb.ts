import { api, ApiFailure } from './marketplaceApi';
import { normalizeTaiwanCounty, TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';

// Address ⇄ map point for the listing location picker, through our server
// (POST keeps typed addresses and points out of URLs). Search runs only when the
// seller presses 搜尋 or Enter, never while typing.
export type Place = { label: string; county: string; district: string; latitude: number; longitude: number };
export type PlaceArea = { county: string; district: string };
export type PlaceLookupProblem = 'unavailable' | 'busy' | 'invalid';
export class PlaceLookupError extends Error {
  readonly problem: PlaceLookupProblem;
  constructor(problem: PlaceLookupProblem) { super(problem); this.problem = problem; }
}

const inTaiwan = (latitude: unknown, longitude: unknown): boolean =>
  typeof latitude === 'number' && Number.isFinite(latitude) && latitude >= 20 && latitude <= 26.6 &&
  typeof longitude === 'number' && Number.isFinite(longitude) && longitude >= 117 && longitude <= 123.8;

/** Only names from the app's own county/district list reach the form. */
export function placeArea(county: unknown, district: unknown): PlaceArea {
  const name = typeof county === 'string' ? normalizeTaiwanCounty(county.trim()) : '';
  const districts = TAIWAN_DISTRICTS[name];
  if (!districts) return { county: '', district: '' };
  const part = typeof district === 'string' ? district.trim() : '';
  return { county: name, district: districts.has(part) ? part : '' };
}

async function post(token: string, path: string, body: Record<string, unknown>): Promise<unknown> {
  try { return await api<unknown>(token, path, { method: 'POST', body: JSON.stringify(body) }); }
  catch (error) {
    throw new PlaceLookupError(error instanceof ApiFailure && error.status === 429 ? 'busy' : error instanceof ApiFailure && error.status === 400 ? 'invalid' : 'unavailable');
  }
}

export function roadLevel(query: string) {
  return query.replace(/[0-9０-９]+(?:\s*[-－~～之]\s*[0-9０-９]+)*\s*(?:號|号|樓|楼|F|f|室)(?:\s*之\s*[0-9０-９]+)?/g, ' ').replace(/之\s*[0-9０-９]+/g, ' ').replace(/[0-9０-９]+\s*[-－]\s*(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
}
export async function searchPlaces(token: string, query: string): Promise<Place[]> {
  // House numbers, floors and rooms are not needed for a ~2 km area and never leave the browser.
  const text = roadLevel(query);
  if (text.length < 2) return [];
  const value = await post(token, '/places/search', { query: text });
  const rows = value && typeof value === 'object' ? (value as { results?: unknown }).results : undefined;
  if (!Array.isArray(rows)) throw new PlaceLookupError('unavailable');
  return rows.slice(0, 5).flatMap(row => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>, area = placeArea(item.county, item.district);
    if (!area.county || !inTaiwan(item.latitude, item.longitude)) return [];
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 120) : area.county + area.district;
    return [{ label, ...area, latitude: item.latitude as number, longitude: item.longitude as number }];
  });
}

/** ~110 m is enough to name a district, so the exact pin never leaves the page. */
export async function placeAt(token: string, latitude: number, longitude: number): Promise<PlaceArea> {
  const value = await post(token, '/places/reverse', { latitude: Number(latitude.toFixed(3)), longitude: Number(longitude.toFixed(3)) });
  if (!value || typeof value !== 'object') throw new PlaceLookupError('unavailable');
  const row = value as Record<string, unknown>;
  return placeArea(row.county, row.district);
}
