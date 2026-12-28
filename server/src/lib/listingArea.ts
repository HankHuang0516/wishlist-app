import { normalizeTaiwanCounty, TAIWAN_DISTRICTS } from './taiwanAdministrativeDistricts';

type Area = { county: string; district: string };

/** The area as it is shown: 縣市, then 區, then 里. Before the place picker (2026-12-04) sellers typed the two boxes by hand, and
 *  some wrote 「成功里」 and 「板橋區」. Only the order is put right, and the 縣市 added when just one has that 區; anything not
 *  understood is shown as written. The stored text stays as it is. */
export function listingArea({ county, district }: Area): Area {
  const districtsOf = (name: string) => TAIWAN_DISTRICTS[normalizeTaiwanCounty(name)];
  if (districtsOf(county)) return { county, district };
  const cities = districtsOf(district) ? [district] : Object.keys(TAIWAN_DISTRICTS);
  const area = [county, district].find(part => cities.some(name => districtsOf(name).has(part)));
  const village = [county, district].filter(part => part !== area && part !== cities[0]).join('');
  if (!area || village && !/[里村]$/.test(village)) return { county, district };
  // An App in the stores refuses a whole answer when an area is longer than this.
  if ((area + village).length > 30) return { county, district };
  const within = cities.filter(name => districtsOf(name).has(area));
  return within.length === 1 ? { county: within[0], district: area + village } : village ? { county: area, district: village } : { county, district };
}

/** A listing as it is sent, with its area put right. The database keeps what the seller wrote. */
export function withListingArea<T extends { location?: Area | null }>(listing: T): T {
  return listing.location ? { ...listing, location: { ...listing.location, ...listingArea(listing.location) } } : listing;
}
