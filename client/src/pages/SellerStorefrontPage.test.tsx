import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { AuthContext } from '../context/AuthContext';
import SellerStorefrontPage from './SellerStorefrontPage';
vi.mock('../lib/marketplaceApi', async original => ({ ...await original<typeof import('../lib/marketplaceApi')>(), api: vi.fn(() => new Promise(() => {})) }));
vi.mock('../lib/webPendingStore', async original => ({ ...await original<object>(), privatePendingStore: { get: vi.fn(async () => null), save: vi.fn(), clear: vi.fn() } }));
const auth = { user: { id: 19, phoneNumber: 'synthetic' }, token: 'synthetic', login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(), isAuthenticated: true };
const signedOut = { ...auth, user: null, token: null, isAuthenticated: false };
function Where() { const location = useLocation(); return <output aria-label="where">{location.pathname + location.search}</output>; }
const routed = (entries: (string | { pathname: string; state: unknown })[], as: typeof auth | typeof signedOut = auth) => <MemoryRouter initialEntries={entries}><AuthContext.Provider value={as}><Where /><Routes>
  <Route path="/users/:id/storefront" element={<SellerStorefrontPage />} />
  <Route path="/listings/:id" element={<p>原商品頁</p>} />
  <Route path="/chat" element={<p>原聊天室</p>} />
  <Route path="/explore" element={<p>探索頁</p>} />
</Routes></AuthContext.Provider></MemoryRouter>;
beforeEach(() => { vi.stubGlobal('crypto', webcrypto); localStorage.setItem('user-locale', 'zh-TW'); });
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

// Owner rule (Hank, 2026-12-03): 「返回是回到上一動 不是跳轉到其他地方」. A storefront is opened from a listing's page and
// from a chat room, so its Back says just 返回 and returns to whichever it was.
describe('storefront Back returns to the previous step', () => {
  it.each([['/listings/abc', '原商品頁'], ['/chat?room=11111111-1111-4111-8111-111111111111', '原聊天室']])('returns to %s that opened it', (from, page) => {
    render(routed([from, '/users/43/storefront']));
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByLabelText('where').textContent).toBe(from);
    expect(screen.getByText(page)).toBeInTheDocument();
  });
  it('opened directly from a link, goes to Explore', () => {
    render(routed(['/users/43/storefront']));
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByLabelText('where').textContent).toBe('/explore');
    expect(screen.getByText('探索頁')).toBeInTheDocument();
  });
  it('never names a fixed destination it might not go to', () => {
    localStorage.setItem('user-locale', 'en-US');
    render(routed(['/users/43/storefront']));
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByText(/返回探索|Back to explore/)).toBeNull();
  });
});

describe('storefront without signing in', () => {
  it('says what signing in shows, and goes back to the listing that opened it', () => {
    render(routed(['/listings/abc', { pathname: '/users/43/storefront', state: { fromListing: true } }], signedOut));
    expect(screen.getByText('登入後可以看這位賣家的其他商品')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '登入查看賣場' })).toHaveAttribute('href', '/login?next=%2Fusers%2F43%2Fstorefront');
    fireEvent.click(screen.getByRole('button', { name: '返回商品' }));
    expect(screen.getByLabelText('where').textContent).toBe('/listings/abc');
  });
  it('opened directly, offers just 返回, and says the same in English', () => {
    const view = render(routed(['/users/43/storefront'], signedOut));
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByLabelText('where').textContent).toBe('/explore');
    view.unmount(); localStorage.setItem('user-locale', 'en-US');
    render(routed(['/users/43/storefront'], signedOut));
    expect(screen.getByText('Sign in to see this seller’s other items')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });
});
