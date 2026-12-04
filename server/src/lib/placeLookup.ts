// Address ⇄ map point for the listing location picker. Uses OpenStreetMap
// Nominatim under its usage policy: one request per second (the API runs as a
// single Railway replica, so this process is the whole server), a named
// User-Agent, results cached, and no search-as-you-type (the clients search
// only when the seller presses 搜尋). House numbers and floors are removed and
// points rounded to ~110 m before anything leaves; typed text and points are
// never stored or logged, and the in-memory cache forgets them after a week.
import { TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';
import { getClientUrl } from '../config/constants';

export type Place = { label: string; county: string; district: string; latitude: number; longitude: number };
export class PlaceLookupUnavailable extends Error {}

const BASE = (process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
const MIN_GAP_MS = 1_100;
const CACHE_MS = 7 * 86_400_000;
const CACHE_MAX = 2_000;
const QUEUE_MAX = 20;
const DEADLINE_MS = 8_000;
const cache = new Map<string, { at: number; value: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();
let queue: Promise<unknown> = Promise.resolve();
let lastCallAt = 0, waiting = 0;

export function resetPlaceLookup() { cache.clear(); inFlight.clear(); queue = Promise.resolve(); lastCallAt = 0; waiting = 0; }

/** Road-level text: house numbers, floors and room numbers are not needed for a ~2 km area. */
export function roadLevel(query: string) {
    return query.replace(/[0-9０-９]+(?:\s*[-－~～之]\s*[0-9０-９]+)*\s*(?:號|号|樓|楼|F|f|室)(?:\s*之\s*[0-9０-９]+)?/g, ' ').replace(/之\s*[0-9０-９]+/g, ' ').replace(/[0-9０-９]+\s*[-－]\s*(?=\s|$)/g, ' ')
        .replace(/\s+/g, ' ').trim();
}
function cached(url: string) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit;
    if (hit) cache.delete(url);
    return undefined;
}
function remember(url: string, value: unknown) {
    const now = Date.now();
    for (const [key, entry] of cache) { if (now - entry.at < CACHE_MS && cache.size < CACHE_MAX) break; cache.delete(key); }
    cache.set(url, { at: now, value });
}

const county = (raw: string) => raw.replace(/^台/, '臺').trim();
// Picks the county and district names this app uses out of a geocoder address.
export function taiwanArea(values: unknown[]): { county: string; district: string } {
    const texts = values.filter((value): value is string => typeof value === 'string').map(value => value.trim());
    const found = texts.map(county).find(name => TAIWAN_DISTRICTS[name]);
    if (!found) return { county: '', district: '' };
    const districts = TAIWAN_DISTRICTS[found];
    const district = texts.find(name => districts.has(name)) ?? texts.map(county).find(name => districts.has(name)) ?? '';
    return { county: found, district };
}

async function nominatim(path: string, params: Record<string, string>, fetcher: typeof fetch) {
    const url = `${BASE}/${path}?${new URLSearchParams({ format: 'jsonv2', addressdetails: '1', 'accept-language': 'zh-TW', ...params })}`;
    const hit = cached(url);
    if (hit) return hit.value;
    const same = inFlight.get(url);
    if (same) return same;
    // A full queue answers at once instead of piling up; a lookup that waited too long is dropped unsent.
    if (waiting >= QUEUE_MAX) throw new PlaceLookupUnavailable();
    const queuedAt = Date.now();
    waiting++;
    const run = queue.then(async () => {
        waiting--;
        const again = cached(url);
        if (again) return again.value;
        const wait = lastCallAt + MIN_GAP_MS - Date.now();
        if (Date.now() + Math.max(0, wait) - queuedAt > DEADLINE_MS / 2) throw new PlaceLookupUnavailable();
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
        lastCallAt = Date.now();
        const response = await fetcher(url, { headers: { 'User-Agent': `WishlistAI-listing-location/1.0 (+${getClientUrl()})`, Accept: 'application/json' },
            redirect: 'error', signal: AbortSignal.timeout(Math.max(1_000, DEADLINE_MS - (Date.now() - queuedAt))) });
        if (!response.ok) throw new PlaceLookupUnavailable();
        const value = await response.json() as unknown;
        remember(url, value);
        return value;
    });
    queue = run.catch(() => undefined);
    const shared = run.catch(() => { throw new PlaceLookupUnavailable(); }).finally(() => inFlight.delete(url));
    inFlight.set(url, shared);
    return shared;
}

function place(row: unknown): Place | null {
    if (!row || typeof row !== 'object') return null;
    const item = row as Record<string, unknown>;
    const latitude = Number(item.lat), longitude = Number(item.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < 20 || latitude > 26.6 || longitude < 117 || longitude > 123.8) return null;
    const address = item.address && typeof item.address === 'object' ? Object.values(item.address as Record<string, unknown>) : [];
    const area = taiwanArea(address);
    if (!area.county) return null;
    const label = typeof item.display_name === 'string' ? item.display_name.split(',').map(part => part.trim()).filter(part => part && part !== '臺灣' && part !== '台灣' && !/^\d{3,6}$/.test(part)).slice(0, 4).join('，') : '';
    return { label: label.slice(0, 120) || `${area.county}${area.district}`, ...area, latitude, longitude };
}

export async function searchPlaces(query: string, fetcher: typeof fetch = fetch): Promise<Place[]> {
    const text = roadLevel(query);
    if (text.length < 2) return [];
    const rows = await nominatim('search', { q: text, countrycodes: 'tw', limit: '5' }, fetcher);
    return Array.isArray(rows) ? rows.map(place).filter((value): value is Place => !!value) : [];
}

export async function placeAt(latitude: number, longitude: number, fetcher: typeof fetch = fetch): Promise<{ county: string; district: string }> {
    // ~110 m buckets keep the cache useful and avoid sending more precision than a district needs.
    const row = await nominatim('reverse', { lat: latitude.toFixed(3), lon: longitude.toFixed(3), zoom: '14' }, fetcher);
    const address = row && typeof row === 'object' && (row as Record<string, unknown>).address;
    return address && typeof address === 'object' ? taiwanArea(Object.values(address as Record<string, unknown>)) : { county: '', district: '' };
}
