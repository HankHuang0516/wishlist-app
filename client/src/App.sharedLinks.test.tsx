import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { getFullApiUrl } from './config';
import { persistSession, readSession } from './lib/authSession';
import { makeListing } from './__tests__/fixtures/marketplace';

/* The whole application, opened the way a shared link opens it: straight at the product, by somebody who is not
 * signed in. That comes in two kinds. One browser has never held a sign-in. The other still holds one the server
 * stopped honouring days ago; the browser inside a chat application, where such a link is tapped, is often that.
 * Its owner is a visitor too, and has to be shown the product, not the sign-in page.
 */
const id = 'ab427730-60af-40c4-b568-37170d93e605', wish = 'AbCdEfGhIjKlMnOpQrSt_-';
const product = (kind: 'source' | 'external') => ({ kind, id, key: kind + ':' + id, title: 'BenQ 合成螢幕', description: '公開來源參考', mainId: 'electronics', subId: 'monitors',
  price: 1200, priceText: '1200', currency: 'TWD', priceUnitVerified: true, photos: [{ id: 'a', url: 'https://example.invalid/a', thumbnailUrl: 'https://example.invalid/a' }], thumbnailUrl: 'https://example.invalid/a',
  county: '臺北市', district: null, condition: 'USED', stockStatus: 'UNKNOWN', canonicalUrl: 'https://example.invalid/original', detailPath: '/explore', sourceLabel: '公開來源',
  date: '2026-11-10T00:00:00Z', dateBasis: 'SOURCE_POST_RANGE', dateEarliest: null });
const discovery = (kind: 'source' | 'external') => ({ items: [product(kind)], categories: [], nextCursor: null, snapshot: 'fixed', total: 1,
  counts: { listing: 0, source: kind === 'source' ? 1 : 0, external: kind === 'external' ? 1 : 0 }, counties: ['臺北市'], complete: true, generatedAt: '2026-11-10T00:00:00Z', unknownPriceExcluded: false });
const listing = { ...makeListing('二手檯燈'), id, version: 3, description: '九成新', price: '590', owner: { id: 3, name: '賣家' }, location: { ...makeListing().location, district: '中山區' } };

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
let requests: { path: string; signedIn: boolean }[];
// The server as a visitor meets it. It stopped honouring the stored sign-in, so whatever carries one is refused.
function server(input: RequestInfo | URL, init?: RequestInit) {
  const path = new URL(String(input), window.location.origin).pathname.replace(/^\/api(?=\/)/, '');
  const signedIn = new Headers(init?.headers).has('Authorization');
  requests.push({ path, signedIn });
  if (signedIn) return json({ error: 'Invalid token', errorCode: 'INVALID_TOKEN' }, 401);
  if (path === '/discovery/products/source/' + id) return json(discovery('source'));
  if (path === '/discovery/products/external/' + id) return json(discovery('external'));
  if (path === '/listings/' + id) return json(listing);
  if (path === '/shared-wishes/' + wish) return json({ name: '橘色桌燈', maxPrice: 1500, priceCurrency: 'TWD' });
  return json({ errorCode: 'NOT_FOUND' }, 404);
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('user-locale', 'zh-TW'); requests = []; vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => server(input, init)); });
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe.each([
  { link: 'a public-source product', path: '/products/source/' + id, heading: 'BenQ 合成螢幕' },
  { link: 'a partner product', path: '/products/external/' + id, heading: 'BenQ 合成螢幕' },
  { link: 'a listing', path: '/listings/' + id, heading: '二手檯燈' },
  { link: 'a wish', path: '/shared-wishes/' + wish, heading: '橘色桌燈' },
])('the shared link to $link', ({ path, heading }) => {
  it('shows it to a visitor who has never signed in', async () => {
    window.history.replaceState(null, '', path);
    render(<App />);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(window.location.pathname).toBe(path);
    expect(requests.some(request => request.signedIn)).toBe(false);
    expect(screen.queryByText(/登入已失效/)).not.toBeInTheDocument();
  });

  it('shows it to a visitor whose browser still holds a sign-in that has ended, and does not send them to sign in', async () => {
    persistSession(localStorage, { token: 'ended-fixture', user: { id: 42, phoneNumber: 'synthetic' } }, getFullApiUrl());
    window.history.replaceState(null, '', path);
    render(<App />);
    // The sign-in is found to have ended and is let go ...
    await waitFor(() => expect(readSession(localStorage, getFullApiUrl())).toBeNull());
    expect(requests).toContainEqual({ path: '/users/me', signedIn: true });
    // ... and the page is still the one the link was for, showing what the link was for.
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(window.location.pathname).toBe(path);
    expect(screen.queryByRole('heading', { name: '歡迎回來' })).not.toBeInTheDocument();
    expect(screen.queryByText('暫時無法載入商品')).not.toBeInTheDocument();
    // Signing in again is offered, not demanded.
    expect(screen.getByText(/登入已失效，這一頁仍可繼續瀏覽/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '重新登入' })).toHaveAttribute('href', expect.stringMatching(/^\/login\?next=/));
  });
});
