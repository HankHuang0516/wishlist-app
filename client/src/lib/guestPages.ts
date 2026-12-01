/* Which pages read the same whether or not somebody is signed in.
 *
 * A browser keeps a sign-in for longer than the server honours it (seven days). The person who then opens a link
 * has, without knowing it, become a visitor. On a page a visitor can read they stay where they are and see what a
 * visitor sees; only a page that is about the account sends them to sign in and brings them back afterwards.
 *
 * The paths are written the way App.tsx writes its routes. Every route is in exactly one of the two lists
 * (guestPages.test.ts), so a new page has to say which kind it is.
 */
import { catalogDetailRedirect, isLegacyExplore } from '../firstScreen/boot';

/** Pages a visitor reads without an account: what a shared link opens, the public catalogue, the pages for getting
 *  an account back, and the pages of the source managers, who sign in separately. */
export const GUEST_PAGES = [
  'listings/:id', 'products/:kind/:id', 'shared-wishes/:token',
  'explore', 'source-leads',
  'register', 'forgot-password', 'resend-verification', 'verify-email', 'reset-password', 'account-deletion',
  'terms', 'privacy', 'support', 'partners', 'partners/inquiry', 'changelog', 'api-docs', 'api-showcase',
  'manage/source-evidence', 'manage/login', 'manage/source-items', 'manage/source-items/new', 'manage/source-items/:id',
  '*',
] as const;

/** Pages that are about the account itself, or that the server reads only for somebody signed in. The index route
 *  is one of them: to somebody who was signed in, the home page is their own wishes. Another member's wishlists
 *  are one too: the lists are public to members, and the server refuses that read to a visitor. */
export const ACCOUNT_PAGES = [
  '', 'login', 'dashboard', 'wishes', 'wishlists/:id', 'social', 'chat',
  'sell', 'sell/manual', 'my-listings', 'reports',
  'settings', 'settings/notifications', 'change-password', 'purchase-history',
  'users/:userId/wishlists', 'users/:id/storefront', 'users/:id/profile',
] as const;

// The router's own matching: case does not matter and neither does a trailing slash.
const account = ACCOUNT_PAGES.map(path => new RegExp('^/' + path.replace(/:[A-Za-z]+/g, '[^/]+') + '/?$', 'i'));

/** True when the page at this address shows a visitor who is not signed in what it is there to show. An address no
 *  route answers is one: it shows the not-found page. A legacy explore link is not: that page asks a visitor to
 *  sign in before it shows the product the link is for. */
export function readableSignedOut(pathname: string, search = ''): boolean {
  if (account.some(route => route.test(pathname))) return false;
  // An old gift email's catalogue link opens the product's own page, which a visitor can read.
  return !(/^\/explore\/?$/i.test(pathname) && isLegacyExplore(search) && !catalogDetailRedirect(search));
}
