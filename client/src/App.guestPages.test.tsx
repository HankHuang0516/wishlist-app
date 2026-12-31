import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { GUEST_PAGES } from './lib/guestPages';
import { visitorId, visitorRead, visitorView, visitorWish } from './__tests__/fixtures/visitorServer';

/* Every page listed as readable without an account (lib/guestPages.ts) is opened here, in the whole application, by
 * somebody who is not signed in, against the server as that visitor meets it. The list decides who is sent to sign
 * in when a stored sign-in has ended, and a page wrongly on it would keep such a visitor on a page that has nothing
 * to show them. So for each page: the visitor stays at the address, and the page asks the server for nothing the
 * server keeps for somebody signed in.
 *
 * Not seen here: a page that asks the server for nothing and only tells a visitor to sign in.
 */
const ADDRESS: Record<typeof GUEST_PAGES[number], string> = {
  'listings/:id': '/listings/' + visitorId, 'products/:kind/:id': '/products/source/' + visitorId, 'shared-wishes/:token': '/shared-wishes/' + visitorWish,
  explore: '/explore', 'source-leads': '/source-leads',
  register: '/register', 'forgot-password': '/forgot-password', 'resend-verification': '/resend-verification',
  'verify-email': '/verify-email?token=synthetic', 'reset-password': '/reset-password?token=synthetic', 'account-deletion': '/account-deletion',
  terms: '/terms', privacy: '/privacy', support: '/support', partners: '/partners', 'partners/inquiry': '/partners/inquiry',
  changelog: '/changelog', 'api-docs': '/api-docs', 'api-showcase': '/api-showcase',
  'manage/source-evidence': '/manage/source-evidence', 'manage/login': '/manage/login', 'manage/source-items': '/manage/source-items',
  'manage/source-items/new': '/manage/source-items/new', 'manage/source-items/:id': '/manage/source-items/' + visitorId,
  '*': '/no-such-page',
};

type Sent = { method: string; path: string; signedIn: boolean };
let sent: Sent[];
// The source managers' pages ask after the manager's own session: a separate sign-in with its own cookie, which a
// member's sign-in has no part in. Without it the server says so, and the page offers the manager's sign-in.
const managers = (row: Sent) => row.path.startsWith('/source-manager/');
const open = (row: Sent) => !row.signedIn && (row.method === 'GET' ? !!visitorRead(row.path) : visitorView(row));
/** What the page asked for that the server does not give a visitor. */
const refused = () => sent.filter(row => !managers(row) && !open(row));

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); localStorage.setItem('user-locale', 'zh-TW'); sent = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), window.location.origin);
    const row = { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname.replace(/^\/api(?=\/)/, '') + url.search, signedIn: new Headers(init?.headers).has('Authorization') };
    sent.push(row);
    const body = open(row) ? visitorRead(row.path)!.body : { errorCode: managers(row) ? 'MANAGER_SESSION_REQUIRED' : 'AUTH_REQUIRED' };
    return new Response(JSON.stringify(body), { status: open(row) ? 200 : 401, headers: { 'Content-Type': 'application/json' } });
  });
});
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** Opens the application at an address and waits until the page's code is there and it has stopped asking. */
async function visit(address: string) {
  window.history.replaceState(null, '', address);
  render(<App />);
  const waiting = () => !!document.querySelector('p.late-reveal'); // LazyPage, while the page's code is on its way.
  for (let quiet = 0, before = -1, round = 0; quiet < 8 && round < 400; round++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); });
    quiet = !waiting() && sent.length === before ? quiet + 1 : 0; before = sent.length;
  }
  expect(waiting()).toBe(false);
}

describe('a page listed as readable without an account, opened by a visitor who is not signed in', () => {
  it('has an address to be opened at here, whichever page it is', () => { expect(Object.keys(ADDRESS).sort()).toEqual([...GUEST_PAGES].sort()); });

  it.each(Object.entries(ADDRESS))('%s keeps the visitor, and asks the server only for what it gives a visitor', async (_page, address) => {
    await visit(address);
    expect(window.location.pathname + window.location.search).toBe(address);
    expect(refused()).toEqual([]);
  });

  // The same two checks, on pages that are about an account, to show that they tell the two kinds apart.
  it('is not another member’s wishlists, which the server reads only for somebody signed in', async () => {
    await visit('/users/42/wishlists');
    expect(refused().map(row => row.path)).toContain('/users/42/wishlists');
  });

  it('is not the dashboard, which sends a visitor to sign in', async () => {
    await visit('/dashboard');
    expect(window.location.pathname).toBe('/login');
  });
});
