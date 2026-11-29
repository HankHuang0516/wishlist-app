import { describe, expect, it } from 'vitest';
import appSource from '../App.tsx?raw';
import { parseRoutes } from '../firstScreen/plan';
import { ACCOUNT_PAGES, GUEST_PAGES, readableSignedOut } from './guestPages';

const id = 'b13f50fb-f86c-4239-8606-6ce7c422519b';

describe('which pages a visitor who is not signed in can read', () => {
  it('says so for every route of App.tsx, once', () => {
    const routes = parseRoutes(appSource).map(route => route.path).sort();
    const listed = [...GUEST_PAGES, ...ACCOUNT_PAGES];
    expect(new Set(listed).size).toBe(listed.length);
    // A route missing here is a new page nobody has classified; a path only here is a page that no longer exists.
    expect([...listed].sort()).toEqual(routes);
  });

  // Whether each page is on the right list is not settled here: App.guestPages.test.tsx opens every page of
  // GUEST_PAGES as a visitor. These are about finding an address on the lists the way the router would.
  it.each([
    '/products/source/' + id, '/products/external/' + id, '/products/SOURCE/' + id.toUpperCase() + '/', '/listings/' + id, '/shared-wishes/AbCdEfGhIjKlMnOpQrSt_-',
    '/explore', '/source-leads', '/verify-email', '/reset-password', '/terms', '/manage/source-items/' + id, '/no-such-page', '/users/42', '/users/42/wishlists/7',
  ])('finds %s among the pages a visitor can read, or on no route at all', path => { expect(readableSignedOut(path)).toBe(true); });

  it.each([
    '/', '/login', '/dashboard', '/wishes', '/chat', '/settings', '/settings/notifications/', '/wishlists/7', '/MY-LISTINGS',
    '/users/42/wishlists', '/users/42/wishlists/', '/Users/42/Wishlists', '/users/42/storefront', '/users/42/profile',
  ])('finds %s among the pages about the account', path => { expect(readableSignedOut(path)).toBe(false); });

  it('keeps the catalogue open whatever it is searching for, but not a legacy explore link, which asks a visitor to sign in', () => {
    expect(readableSignedOut('/explore', '?q=lamp&feed=cp')).toBe(true);
    expect(readableSignedOut('/explore', '?source=all')).toBe(true);
    expect(readableSignedOut('/explore', '?source=' + id)).toBe(false);
    expect(readableSignedOut('/explore/', '?view=map')).toBe(false);
  });
});
