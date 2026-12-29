import { validateApiUrl } from './api';

// Up to 2.0.27 the App called Railway's name for the service. Everything it keeps on the phone (sign-in, unsent
// messages and photos, notice registration, an unfinished account deletion) is filed under that name. The service
// moved to our own domain; the App calls it there and keeps the old name as the label of the drawer, so an update
// finds all of it and nothing has to be moved. Only this one pair is the same service; any other address is not.
const ADDRESS = 'https://wishlist.eclawbot.com';
const LABEL = 'https://wishlist-app-production.up.railway.app';

/** The label under which this phone keeps what belongs to a service. Never an address to call. */
export function serviceLabel(apiUrl: string, local = false): string {
  const base = validateApiUrl(apiUrl, local);
  return base === ADDRESS ? LABEL : base;
}
/** Where a service is called, also when what was saved still names it by its label. */
export const serviceAddress = (address: string) => address === LABEL ? ADDRESS : address;
