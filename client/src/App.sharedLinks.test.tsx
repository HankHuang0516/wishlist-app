import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { getFullApiUrl } from './config';
import { persistSession, readSession } from './lib/authSession';
import { visitorId, visitorRead, visitorWish } from './__tests__/fixtures/visitorServer';

/* The whole application, opened the way a shared link opens it: straight at the product, by somebody who is not
 * signed in. That comes in two kinds. One browser has never held a sign-in. The other still holds one the server
 * stopped honouring days ago; the browser inside a chat application, where such a link is tapped, is often that.
 * Its owner is a visitor too, and has to be shown the product, not the sign-in page.
 */
const id = visitorId, wish = visitorWish;

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
let requests: { path: string; signedIn: boolean }[];
// The server as a visitor meets it. It stopped honouring the stored sign-in, so whatever carries one is refused.
function server(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), window.location.origin), path = url.pathname.replace(/^\/api(?=\/)/, '');
  const signedIn = new Headers(init?.headers).has('Authorization');
  requests.push({ path, signedIn });
  if (signedIn) return json({ error: 'Invalid token', errorCode: 'INVALID_TOKEN' }, 401);
  const answer = visitorRead(path + url.search);
  return answer ? json(answer.body) : json({ errorCode: 'NOT_FOUND' }, 404);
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

// Gift emails of Web 2.0.862–2.0.866 linked the catalogue's internal explore query, and the explore page answered
// 「探索連結參數不正確」 (Hank 2026-12-01). Those links are in inboxes; they open the product's own page.
describe.each([
  { link: 'public-source', old: '/explore?view=source-leads&source=' + id + '&presentation=1&photos=2&approximate=1&unlocated=1', page: '/products/source/' + id },
  { link: 'partner', old: '/explore?view=external&external=' + id, page: '/products/external/' + id },
])('an old gift email link to a $link product', ({ old, page }) => {
  it('opens the product page for a visitor, never the explore parameter error', async () => {
    window.history.replaceState(null, '', old);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'BenQ 合成螢幕' })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe(page);
    expect(screen.queryByText(/參數不正確/)).not.toBeInTheDocument();
  });
});
